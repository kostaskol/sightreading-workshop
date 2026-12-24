import {PitchDetector} from 'pitchy';
import type {Heard, Pluck} from './ear.ts';

/** Lowest and highest MIDI pitch that people sing in tune */
const LOWEST = 36;
const HIGHEST = 88;
/** Sounds below this level are room noise. */
const SILENCE = 0.002;
/** Clarity from which the sound counts as sung and not as breath or a consonant */
const CLEAR = 0.85;
/** Seconds of sound that the loudness of the moment covers. A low voice needs this much for one wave */
const MOMENT = 0.025;
/** A consonant drops the loudness below this share, for at least this many seconds */
const DIP = 0.5;
const BREAK = 0.03;
/** Seconds in which the memory of a loud sound fades to a third */
const FADE = 0.4;
/**
 * Semitones and seconds that the pitch must leave a note for, and how near it counts as back.
 * Vibrato leaves it too, but comes back sooner
 */
const AWAY = 0.6;
const BACK = 0.4;
const STAYS_AWAY = 0.07;
/** Seconds whose middle pitch is the pitch of a note, about one wave of vibrato */
const WAVE = 0.18;
/** Seconds before a note can be right, so that a slide through it does not count, and before it can be wrong */
const SETTLED = 0.08;
const SLIDE = 0.25;
/** Scores for the follower. The first is enough for a right note, but not for a wrong one. */
const UNSURE = 0.42;
const SURE = 1;

const loudness = (sound: Float32Array) => Math.sqrt(sound.reduce((sum, v) => sum + v * v, 0) / sound.length);

/**
 * Finds the notes of a voice, which slides, wavers and starts softly, where a string has a clear start.
 * A note fits its pitch in every octave, so that every voice can sing the same music
 */
export class VoiceEar {
  /** Samples that `hear` needs each time. */
  readonly size: number;
  private readonly rate: number;
  private readonly detector: PitchDetector<Float32Array>;
  private note: {id: number; began: number; pitch: number; recent: {time: number; pitch: number}[]} | null = null;
  private count = 0;
  private loudest = 0;
  private lastTime = 0;
  /** When the sound broke off, and when the pitch left the note */
  private brokeAt: number | null = null;
  private leftAt: number | null = null;

  constructor(rate: number) {
    this.rate = rate;
    this.size = 2 ** Math.round(Math.log2(rate * 0.043));
    this.detector = PitchDetector.forFloat32Array(this.size);
  }

  /** Takes the latest samples. Call it about 60 times a second, with the time in seconds of the last sample. */
  hear(sound: Float32Array, time: number): Heard {
    const passed = time - this.lastTime;
    this.lastTime = time;
    const level = loudness(sound);
    const moment = loudness(sound.subarray(-Math.round(this.rate * MOMENT)));
    this.loudest = Math.max(moment, this.loudest * Math.exp(-passed / FADE));
    const [hz, clarity] = this.detector.findPitch(sound, this.rate);
    const pitch = 69 + 12 * Math.log2(hz / 440);
    const isSung = clarity > CLEAR && pitch > LOWEST && pitch < HIGHEST;
    if (level < SILENCE || !isSung || moment < this.loudest * DIP) {
      this.brokeAt ??= time;
      if (time - this.brokeAt >= BREAK) this.note = null;
      return {level, pluck: this.note && this.pluck(time)};
    }
    this.brokeAt = null;
    if (!this.note) {
      this.begin(time, pitch);
    } else if (Math.abs(pitch - this.note.pitch) > (this.leftAt === null ? AWAY : BACK)) {
      this.leftAt ??= time;
      // The pitch is on its way to another note, so it says nothing about this one.
      if (time - this.leftAt < STAYS_AWAY) return {level, pluck: null};
      this.begin(this.leftAt, pitch);
    } else {
      this.leftAt = null;
      this.settle(time, pitch);
    }
    return {level, pluck: this.pluck(time)};
  }

  private begin(began: number, pitch: number) {
    this.note = {id: ++this.count, began, pitch, recent: []};
    this.leftAt = null;
  }

  private settle(time: number, pitch: number) {
    const note = this.note!;
    note.recent = [...note.recent.filter(r => time - r.time < WAVE), {time, pitch}];
    note.pitch = note.recent.map(r => r.pitch).sort((a, b) => a - b)[note.recent.length >> 1];
  }

  private pluck(time: number): Pluck {
    const {id, began, pitch} = this.note!;
    const best = Math.round(pitch);
    const age = time - began;
    const score = age < SETTLED ? 0 : age < SLIDE ? UNSURE : SURE;
    const scores = Array.from({length: 128}, (_, midi) => ((midi - best) % 12 ? 0 : score));
    return {id, age, growth: 1, snapped: false, scores, best, clear: null, peaks: []};
  }
}
