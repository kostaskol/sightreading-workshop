import FFT from 'fft.js';
import {PitchDetector} from 'pitchy';

/** Lowest and highest MIDI pitch to listen for. */
export const LOWEST = 35;
const HIGHEST = 93;
/** Sounds below this level are room noise. */
const SILENCE = 0.0002;
/** A pluck makes at least this share of the spectrum grow. */
const ATTACK = 0.22;
/** Seconds between the two spectra that show the growth. */
const LOOK_BACK = 0.09;
/** Seconds in which the memory of a loud sound fades to a third. */
const FADE = 1.5;
/** Seconds in which the measure of the room noise rises to a sound that stays, and falls after it stops */
const NOISE_RISE = 3;
const NOISE_FALL = 0.2;
/** How far above its usual strength room noise can jump */
const NOISE_JUMP = 2;
/** Seconds in which notes that start one after another are still one chord */
const TOGETHER = 0.12;
/** Shortest time between two plucks. */
const GAP = 0.07;
/** How much brighter than the sound just before it a snap is. */
const SNAP = 3;
/** Clarity from which the sound counts as one note. */
const CLEAR = 0.93;
/** Highest frequency in use, in Hz. */
const TOP = 5000;
/** Partials that can belong to a note, and the ones that should all be there. */
const PARTIALS = 15;
const EXPECTED = 8;
/** A note needs a partial of its own among this many of its lowest ones to show beside a lower note */
const OWN = 4;
/** How far a partial may be out of tune. */
const CENTS = 40;

export interface Pluck {
  id: number;
  /** Seconds since the pluck began. */
  age: number;
  /** Largest share of the spectrum that grew. It stays small when a string that still rings is played again. */
  growth: number;
  /** The pick made a short, bright snap. */
  snapped: boolean;
  /** How well each MIDI pitch explains the new sound, from 0 to 1. */
  scores: number[];
  best: number;
  /** Pitch of the whole sound when it is one clear note. Fractions are out of tune. */
  clear: number | null;
  /** The partials that grew since just before the pluck, as the latest sound shows them */
  peaks: Peak[];
}

export interface Heard {
  /** Loudness from 0 to 1. */
  level: number;
  pluck: Pluck | null;
}

export interface Peak {
  hz: number;
  /** Growth since just before the pluck. */
  grown: number;
}

interface Growth {
  peaks: Peak[];
  /** Share of the spectrum that grew. */
  growth: number;
  grown: number;
  total: number;
}

interface Spectrum {
  time: number;
  mags: Float32Array;
}

/**
 * Finds the note of each pluck, also while other strings still ring.
 * It compares the spectrum with the one from just before the pluck, so only the new note is left.
 */
export class Ear {
  /** Samples that `hear` needs each time. */
  readonly size: number;
  private readonly rate: number;
  private readonly fft: FFT;
  private readonly shape: Float32Array;
  private readonly shaped: Float32Array;
  private readonly out: number[];
  private readonly detector: PitchDetector<Float32Array>;
  private readonly past: Spectrum[] = [];
  private before: Float32Array | null = null;
  /** Usual strength of each frequency bin in the room noise. Noise that jumps would look like a pluck */
  private noise: Float32Array | null = null;
  private pluck: Pluck | null = null;
  private began = -Infinity;
  private loudest = 0;
  private lastTime = 0;
  private heardUntil = 0;
  private readonly brightness: number[] = [];
  private frames = 0;
  private isArmed = true;
  private count = 0;

  constructor(rate: number) {
    this.rate = rate;
    this.size = 2 ** Math.round(Math.log2(rate * 0.085));
    this.fft = new FFT(this.size);
    this.out = this.fft.createComplexArray();
    this.shaped = new Float32Array(this.size);
    this.shape = Float32Array.from({length: this.size}, (_, i) => {
      return 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / this.size);
    });
    this.detector = PitchDetector.forFloat32Array(this.size / 2);
  }

  /** Takes the latest samples. Call it about 60 times a second, with the time in seconds of the last sample. */
  hear(sound: Float32Array, time: number): Heard {
    const recent = sound.subarray(this.size / 2);
    let sum = 0;
    for (const v of recent) sum += v * v;
    const level = Math.sqrt(sum / recent.length);
    const mags = this.spectrum(sound);
    this.noise ??= mags.slice();
    for (let k = 0; k < mags.length; k++) {
      const seconds = mags[k] > this.noise[k] ? NOISE_RISE : NOISE_FALL;
      this.noise[k] += (mags[k] - this.noise[k]) * (1 - Math.exp(-(time - this.lastTime) / seconds));
    }
    while (this.past.length > 1 && this.past[1].time <= time - LOOK_BACK) this.past.shift();
    const old = this.past[0]?.mags ?? null;
    this.past.push({time, mags});
    const {growth, grown, total} = this.peaks(mags, old);
    this.loudest = Math.max(total, this.loudest * Math.exp(-(time - this.lastTime) / FADE));
    this.lastTime = time;
    // A long note that fades can wobble, but what grows then is small next to what was there before.
    const isNew = grown > this.loudest * 0.1;
    const isSnap = this.hasSnap(sound, time);
    if (level < SILENCE) {
      this.pluck = null;
      this.isArmed = true;
      return {level, pluck: null};
    }
    if (time - this.began > GAP) {
      if (growth < ATTACK * 0.6) this.isArmed = true;
      if (isSnap || (this.isArmed && growth > ATTACK && isNew)) {
        this.isArmed = false;
        // The first notes of a chord must still count as new when its last note starts
        if (time - this.began > TOGETHER) this.before = old;
        this.began = time;
        this.frames = 0;
        const scores = Array<number>(HIGHEST + 1).fill(0);
        this.pluck = {id: ++this.count, age: 0, growth, snapped: isSnap, scores, best: 0, clear: null, peaks: []};
      }
    }
    const {pluck} = this;
    if (!pluck) return {level, pluck: null};
    pluck.age = time - this.began;
    pluck.growth = Math.max(pluck.growth, growth);
    const [hz, clarity] = this.detector.findPitch(recent, this.rate);
    const pitch = 69 + 12 * Math.log2(hz / 440);
    pluck.clear = clarity > CLEAR && pitch > LOWEST - 0.5 && pitch < HIGHEST + 0.5 ? pitch : null;
    if (pluck.age > 0.025 && pluck.age < 0.5) {
      this.frames++;
      const {peaks} = this.peaks(mags, this.before);
      const floor = Math.max(...peaks.map(p => p.grown)) * 0.03;
      pluck.peaks = peaks.filter(p => p.grown > floor);
      for (let m = LOWEST; m <= HIGHEST; m++) {
        const {share, complete} = explain(pluck.peaks, [m]);
        pluck.scores[m] += (share * complete[0] ** 0.3 - pluck.scores[m]) / Math.min(this.frames, 6);
        if (pluck.scores[m] > pluck.scores[pluck.best]) pluck.best = m;
      }
    }
    return {level, pluck};
  }

  /**
   * A string that rings already grows little when it is played again.
   * The pick or nail still makes a short, bright snap.
   */
  private hasSnap(sound: Float32Array, time: number): boolean {
    const slice = Math.round(this.rate * 0.005);
    const fresh = Math.min(Math.round((time - this.heardUntil) * this.rate), this.size / 2);
    this.heardUntil = time;
    let isSnap = false;
    for (let start = this.size - fresh; start + slice <= this.size; start += slice) {
      let energy = 1e-12;
      for (let i = start; i < start + slice; i++) energy += (sound[i] - sound[i - 1]) ** 2;
      const usual = this.brightness.slice(0, 8).reduce((a, b) => a + b, 0) / 8;
      if (this.brightness.length > 8 && energy > usual * SNAP) isSnap = true;
      this.brightness.push(energy);
      if (this.brightness.length > 9) this.brightness.shift();
    }
    return isSnap;
  }

  /** Strength of each frequency bin. */
  private spectrum(sound: Float32Array): Float32Array {
    for (let i = 0; i < this.size; i++) this.shaped[i] = sound[i] * this.shape[i];
    this.fft.realTransform(this.out, this.shaped);
    return Float32Array.from({length: Math.floor((TOP / this.rate) * this.size) + 2}, (_, k) => {
      return (Math.hypot(this.out[2 * k], this.out[2 * k + 1]) * 4) / this.size;
    });
  }

  /** The partials in a spectrum, and the share of it that grew since an older one. */
  private peaks(mags: Float32Array, old: Float32Array | null): Growth {
    const peaks: Peak[] = [];
    let total = 1e-9;
    let sum = 0;
    for (let k = 2; k < mags.length - 1; k++) {
      if (mags[k] <= mags[k - 1] || mags[k] < mags[k + 1]) continue;
      const was = old ? Math.max(old[k - 1], old[k], old[k + 1]) : 0;
      const [a, b, c] = [mags[k - 1], mags[k], mags[k + 1]].map(m => Math.log(m + 1e-9));
      const grown = Math.max(0, mags[k] - Math.max(was * 1.1, this.noise![k] * NOISE_JUMP));
      total += mags[k];
      sum += grown;
      peaks.push({hz: ((k + (a - c) / (2 * (a - 2 * b + c) || 1e-9)) * this.rate) / this.size, grown});
    }
    return {peaks, growth: sum / total, grown: sum, total};
  }
}

/**
 * Measures how well pitches that sound together account for the new sound
 * @param peaks the partials that grew
 * @param pitches MIDI pitches
 * @returns the share of the new sound that the pitches explain, how complete the series of partials of each pitch
 *   is, from 0 to 1, and the partials that belong to none of the pitches
 */
export function explain(peaks: Peak[], pitches: number[]): {share: number; complete: number[]; rest: Peak[]} {
  const bases = pitches.map(midi => 440 * 2 ** ((midi - 69) / 12));
  const partials = bases.map(() => new Float64Array(PARTIALS + 1));
  const rest: Peak[] = [];
  let total = 0;
  let explained = 0;
  for (const peak of peaks) {
    const size = Math.sqrt(peak.grown);
    total += size;
    let isExplained = false;
    bases.forEach((base, i) => {
      const n = partialOf(peak.hz, base);
      if (!n) return;
      isExplained = true;
      partials[i][n] = Math.max(partials[i][n], size);
    });
    if (isExplained) explained += size;
    else rest.push(peak);
  }
  const largest = Math.max(...partials.flatMap(sizes => [...sizes]));
  const complete: number[] = [];
  bases.forEach((base, i) => {
    let present = 0;
    let all = 0;
    let lowest = Infinity;
    for (let n = 1; n <= EXPECTED; n++) {
      // A partial that another pitch has too proves nothing about this pitch
      if (n * base > TOP || bases.some((other, j) => j !== i && partialOf(n * base, other))) continue;
      lowest = Math.min(lowest, n);
      all += 1 / Math.sqrt(n);
      present += Math.min(1, (10 * partials[i][n]) / largest) / Math.sqrt(n);
    }
    // shortcut: a note whose strong partials all belong to a lower note, such as its octave, is as complete as
    // that lower note, upgrade when players get such steps right without the upper note
    const lower = bases.findIndex(other => other < base && partialOf(base, other));
    complete.push(lowest > OWN && lower >= 0 ? complete[lower] : largest ? present / all : 0);
  });
  return {share: explained / (total || 1), complete, rest};
}

/** The number of the partial of a note that a frequency is, or 0 when it is none of them */
function partialOf(hz: number, base: number): number {
  const n = Math.round(hz / base);
  return n >= 1 && n <= PARTIALS && Math.abs(1200 * Math.log2(hz / (n * base))) <= CENTS ? n : 0;
}
