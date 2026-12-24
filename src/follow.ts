import {explain, LOWEST, type Peak, type Pluck} from './ear.ts';
import type {Piece} from './generate.ts';
import {barLength, semitone} from './theory.ts';

/** The notes that start at one moment of a piece */
export interface Step {
  /** Sounding MIDI pitches, lowest first */
  pitches: number[];
  /** The hands that start a note */
  hands: ('right' | 'left')[];
  /** Ticks from the start of the piece */
  t: number;
}

/**
 * Lists the moments of a piece where notes start, in the order of play
 * @param piece the piece on the page
 * @returns one step for each moment where a note that is not tied to the note before it starts
 */
export function stepsOf({instrument, key, meter, bars}: Piece): Step[] {
  // Guitar music sounds an octave lower than written
  const octave = instrument === 'guitar' ? 0 : 12;
  const steps = new Map<number, Step>();
  for (const hand of ['right', 'left'] as const) {
    let isTied = false;
    bars.forEach((bar, i) => {
      for (const event of bar[hand]) {
        if (event.notes.length && !isTied) {
          const time = i * barLength(meter) + event.t;
          const step = steps.get(time) ?? {pitches: [], hands: [], t: time};
          step.pitches.push(...event.notes.map(n => semitone(key, n) + octave));
          step.hands.push(hand);
          steps.set(time, step);
        }
        isTied = !!event.tie;
      }
    });
  }
  return [...steps.keys()].sort((a, b) => a - b).map(time => {
    const {pitches, hands} = steps.get(time)!;
    return {pitches: [...new Set(pitches)].sort((a, b) => a - b), hands, t: time};
  });
}

export interface Verdict {
  isRight: boolean;
  /** MIDI pitch it heard. */
  pitch: number;
  /** The right keys of a chord went down too far apart. */
  isApart?: boolean;
}

/** Seconds within which the keys of a chord must go down */
const KEYS_TOGETHER = 0.08;
/** Frames that must agree before a note counts. */
const AGREE = 3;
/** A new note makes at least this share of the spectrum grow. */
const NEW = 0.3;
/** Seconds that a note may still ring after its pluck. */
const RINGS = 3;
/** Score from which a pitch stands out from the noise. */
const STANDS_OUT = 0.4;
/** Largest share of the new sound that the notes of a step leave over when nothing else was played */
const LEFT_OVER = 0.15;
/** Share of its own partials that a note of a step shows when it was played */
const SHOWS = 0.3;

/** The pitch of a key that a MIDI message presses, or null for any other message */
export function keyOf([status, pitch, velocity]: Uint8Array): number | null {
  // A note-on with no velocity is a note-off.
  return (status & 0xf0) === 0x90 && velocity > 0 ? pitch : null;
}

/** Waits for each step of a piece in turn */
export class Follower {
  /** MIDI pitches to play together, in order */
  readonly notes: readonly number[][];
  /** Steps that needed more than one try */
  readonly missed = new Set<number>();
  /** The step it waits for. Equal to the number of steps at the end */
  at = 0;
  /** Frames that showed each pitch of the step it waits for */
  private readonly shown = new Map<number, number>();
  /** The last pluck that has its verdict. */
  private judged = 0;
  private heard = 0;
  private matches = 0;
  private misses = 0;
  /** When each pitch was last played. */
  private readonly played = new Map<number, number>();
  private last = {pitch: 0, time: -Infinity};
  /** When each key of the step it waits for went down */
  private readonly pressed = new Map<number, number>();

  /** Plucks from before this time belong to an earlier attempt. */
  private readonly since: number;

  constructor(notes: readonly number[][], since = -Infinity) {
    this.notes = notes;
    this.since = since;
  }

  /**
   * Judges a pluck as soon as it is sure. A right note needs less proof than a wrong one
   * @param pluck the pluck that sounds
   * @param time seconds, on the clock of the sound
   * @returns the verdict, or null while the pluck is not sure or the step is not complete
   */
  judge(pluck: Pluck, time: number): Verdict | null {
    if (pluck.id <= this.judged || this.at >= this.notes.length || time - pluck.age < this.since) return null;
    if (pluck.id !== this.heard) {
      this.heard = pluck.id;
      this.matches = this.misses = 0;
    }
    if (pluck.age < 0.04) return null;
    if (this.notes[this.at].length > 1) return this.judgeChord(pluck, time);
    const {scores, best, clear} = pluck;
    const [wanted] = this.notes[this.at];
    // A ringing string can hide that the new note is an octave higher.
    const isOther = scores[best] > STANDS_OUT && scores[wanted] < scores[best] * 0.75;
    const isClearly = clear !== null && Math.abs(clear - wanted) < 0.5 && !isOther;
    const isHeard = scores[best] > STANDS_OUT && scores[wanted] > scores[best] * 0.95;
    // Little of a string that rings already shows when it is played again.
    const showsLittle = pluck.growth < NEW || scores[best] < STANDS_OUT;
    const isRinging = time - (this.played.get(wanted) ?? -Infinity) < RINGS;
    const isReplay = pluck.snapped && pluck.age > 0.1 && showsLittle && isRinging;
    if (isClearly || isHeard || isReplay) {
      this.misses = 0;
      if (++this.matches < AGREE) return null;
      this.judged = pluck.id;
      // A voice can be right in another octave, and the note that rings on is the one it sang.
      this.last = {pitch: scores[best] === scores[wanted] ? best : wanted, time: time - pluck.age};
      this.played.set(wanted, time);
      this.at++;
      return {isRight: true, pitch: wanted};
    }
    this.matches = 0;
    const pitch = clear === null || scores[best] > STANDS_OUT ? best : Math.round(clear);
    // Two methods that agree are sure sooner.
    const isSure = clear !== null && Math.round(clear) === best
      ? pluck.age > 0.1
      : pluck.age > 0.18 && scores[best] > STANDS_OUT + 0.05;
    if (!isSure) return null;
    if (++this.misses < AGREE) return null;
    this.judged = pluck.id;
    // The note before rings on. Without the snap of a pick, or right after it, it is not played again.
    const isEcho = !pluck.snapped || time - pluck.age - this.last.time < 0.3;
    if (pitch === this.last.pitch && isEcho) return null;
    this.missed.add(this.at);
    return {isRight: false, pitch};
  }

  /** Gives up on the step it waits for, which counts as missed, and waits for the next one */
  skip() {
    if (this.at >= this.notes.length) return;
    this.missed.add(this.at);
    this.at++;
    this.matches = this.misses = 0;
    this.shown.clear();
    this.pressed.clear();
  }

  /** Leaves a pluck without a verdict, for example one that came too late for its step */
  ignore(id: number) {
    this.judged = Math.max(this.judged, id);
  }

  /**
   * Judges a key of a MIDI keyboard, which gives the exact pitch
   * @param time seconds, on the clock of the keyboard
   * @returns the verdict, or null while keys of the step are still to come
   */
  press(pitch: number, time: number): Verdict | null {
    const step = this.notes[this.at];
    if (!step) return null;
    if (!step.includes(pitch)) {
      this.pressed.clear();
      this.missed.add(this.at);
      return {isRight: false, pitch};
    }
    const isApart = [...this.pressed.values()].some(at => time - at > KEYS_TOGETHER);
    if (isApart) this.pressed.clear();
    this.pressed.set(pitch, time);
    if (step.some(p => !this.pressed.has(p))) return isApart ? {isRight: false, pitch, isApart} : null;
    this.pressed.clear();
    this.at++;
    return {isRight: true, pitch: step[0]};
  }

  /** Counts the frames that show each note of the step. Notes of one step can come in several plucks */
  private judgeChord(pluck: Pluck, time: number): Verdict | null {
    const step = this.notes[this.at];
    const {complete, rest} = explain(pluck.peaks, step);
    const grown = (peaks: Peak[]) => peaks.reduce((sum, peak) => sum + peak.grown, 0);
    const isAll = grown(rest) < grown(pluck.peaks) * LEFT_OVER;
    // Little of a chord that rings already shows when it is played again
    const isRinging = (pitch: number) => time - (this.played.get(pitch) ?? -Infinity) < RINGS;
    const isReplay = pluck.snapped && pluck.age > 0.1 && pluck.growth < NEW && step.every(isRinging);
    if (isAll || isReplay) {
      this.misses = 0;
      // shortcut: a note that still rings counts beside notes that show, also when it was not played again,
      // upgrade when the ear can tell that the note still sounds
      const isHeld = (pitch: number) => pluck.snapped && isRinging(pitch) && complete.some(c => c > SHOWS);
      step.forEach((pitch, i) => {
        if (complete[i] > SHOWS || isReplay || isHeld(pitch)) this.shown.set(pitch, (this.shown.get(pitch) ?? 0) + 1);
      });
      if (step.some(pitch => (this.shown.get(pitch) ?? 0) < AGREE)) return null;
      this.judged = pluck.id;
      this.shown.clear();
      for (const pitch of step) this.played.set(pitch, time);
      this.last = {pitch: step[0], time: time - pluck.age};
      this.at++;
      return {isRight: true, pitch: step[0]};
    }
    if (pluck.age < 0.18 || pluck.growth < NEW || ++this.misses < AGREE) return null;
    this.judged = pluck.id;
    let pitch = 0;
    let best = 0;
    for (let m = LOWEST; m < pluck.scores.length; m++) {
      const other = explain(rest, [m]);
      const score = other.share * other.complete[0] ** 0.3;
      if (score > best) [pitch, best] = [m, score];
    }
    if (best < STANDS_OUT) return null;
    this.shown.clear();
    this.missed.add(this.at);
    return {isRight: false, pitch};
  }
}
