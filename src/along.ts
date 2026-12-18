import type {Pluck} from './ear.ts';
import {Follower, type Verdict} from './follow.ts';
import {QUARTER} from './theory.ts';

/** Seconds from the start of a note to the moment the ear notices it. Measured on recorded guitar and piano */
export const EAR_DELAY = 0.02;
/** Seconds that a verdict on a pluck can take */
const SURE = 0.35;
/** Smallest leeway around the time of a note, in seconds */
const TIGHTEST = 0.04;
/** Share of the gap to a neighbouring note that the leeway may take, so that neighbours never share a moment */
const NEIGHBOUR = 0.35;

/**
 * Seconds before or after its time that a note still counts as on time, by level from Initial (0) to Grade 8.
 * Beginners get more room
 */
export function leewayOf(grade: number): number {
  if (grade <= 2) return 0.12;
  if (grade <= 5) return 0.09;
  return 0.07;
}

/** Seconds from the first beat of the piece to the start of each step, for start ticks and quarter notes a minute */
export const secondsOf = (ticks: readonly number[], tempo: number) => ticks.map(t => (t * 60) / (tempo * QUARTER));

export type Timing = 'on-time' | 'early' | 'late';

/** Right notes needed before a gap can count as steady */
const ENOUGH = 6;
/** Share of the notes that must be off on the same side */
const SAME_SIDE = 0.8;

const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

/**
 * The gap, in seconds, when most notes miss their time by about the same amount on the same side.
 * A steady gap points to the delay of the input more than to the player. Null when there is none
 */
export function steadyGap(offsets: number[], leeway: number): number | null {
  if (offsets.length < ENOUGH) return null;
  const gap = median(offsets);
  if (Math.abs(gap) <= leeway) return null;
  const sameSide = offsets.filter(o => Math.sign(o) === Math.sign(gap)).length;
  if (sameSide < offsets.length * SAME_SIDE) return null;
  const spread = median(offsets.map(o => Math.abs(o - gap)));
  return spread <= Math.max(0.04, Math.abs(gap) / 4) ? gap : null;
}

export interface Hit extends Verdict {
  /** The step that the verdict is about */
  step: number;
  /** Seconds from the time of the step to the start of the note. Negative is early. Only for right notes */
  offset?: number;
  timing?: Timing;
}

/**
 * Judges notes against the clock: every step has its moment, and the music moves on whether it was played or not.
 * The pitch is judged as in `Follower`; this adds when.
 */
export class PlayAlong {
  readonly follower: Follower;
  /** Seconds on the clock of the sound when each step should start, with the delay of the sound already added */
  readonly times: readonly number[];
  /** How far from its time each right step started. Negative is early */
  readonly offsets = new Map<number, number>();
  /** Steps that nobody played at all, as opposed to played wrong */
  readonly unplayed = new Set<number>();
  /** Steps that had a note that was not sure to be right, and no verdict before the music moved on */
  readonly unclear = new Set<number>();
  private readonly leeways: number[];
  /** The pluck that is being judged, the step it belongs to, and when it started */
  private pluck = {id: 0, step: -1, onset: -Infinity, isIgnored: false};

  /**
   * @param notes MIDI pitches to play together, in order
   * @param times seconds on the clock of the sound for each step
   * @param leeway seconds around the time of a step within which it is on time
   */
  constructor(notes: readonly number[][], times: readonly number[], leeway: number) {
    this.follower = new Follower(notes, times[0] - 1);
    this.times = times;
    this.leeways = times.map((time, i) => {
      const gaps = [time - (times[i - 1] ?? -Infinity), (times[i + 1] ?? Infinity) - time];
      return Math.max(TIGHTEST, Math.min(leeway, NEIGHBOUR * Math.min(...gaps)));
    });
  }

  get at(): number {
    return this.follower.at;
  }

  get isDone(): boolean {
    return this.follower.at >= this.times.length;
  }

  /** Leeway around the time of a step, in seconds */
  leewayAt(step: number): number {
    return this.leeways[step];
  }

  /** How the right note of a step was timed, or undefined while it has none */
  timingAt(step: number): Timing | undefined {
    const offset = this.offsets.get(step);
    if (offset === undefined) return undefined;
    return Math.abs(offset) <= this.leeways[step] ? 'on-time' : offset < 0 ? 'early' : 'late';
  }

  /** The step whose time is nearest to a moment */
  nearest(time: number): number {
    let best = 0;
    for (let i = 1; i < this.times.length && Math.abs(this.times[i] - time) < Math.abs(this.times[best] - time); i++) {
      best = i;
    }
    return best;
  }

  /**
   * Judges a pluck. A note belongs to the step whose time is nearest to its start, so steps that were left out
   * count as missed, and a note that comes too late for its step counts for nothing
   * @returns the verdict, or null while it is not sure
   */
  judge(pluck: Pluck, time: number): Hit | null {
    if (pluck.id !== this.pluck.id) {
      const onset = time - pluck.age - EAR_DELAY;
      const step = this.claim(onset);
      this.pluck = {id: pluck.id, step, onset, isIgnored: step < 0};
      if (step < 0) this.follower.ignore(pluck.id);
    }
    if (this.pluck.isIgnored) return null;
    return this.timed(this.follower.judge(pluck, time), this.pluck.onset);
  }

  /** Judges a key of a MIDI keyboard. Keys of a chord count from the first of them */
  press(pitch: number, time: number): Hit | null {
    const step = this.claim(time);
    if (step < 0) return null;
    const isFirst = this.pluck.step !== step || time - this.pluck.onset > 0.2;
    if (isFirst) this.pluck = {id: 0, step, onset: time, isIgnored: false};
    return this.timed(this.follower.press(pitch, time), this.pluck.onset);
  }

  /**
   * Gives up on steps whose moment has passed without a right note
   * @returns the steps that it gave up on
   */
  close(time: number): number[] {
    const closed: number[] = [];
    while (!this.isDone) {
      const at = this.follower.at;
      const isJudging = this.pluck.step === at && time - this.pluck.onset < SURE;
      if (isJudging || time < this.times[at] + this.leeways[at] + SURE) break;
      this.giveUp();
      closed.push(at);
    }
    return closed;
  }

  /** The step that a note which starts at `onset` is for, after skipping the ones before it. -1 for none */
  private claim(onset: number): number {
    if (this.isDone) return -1;
    const step = this.nearest(onset);
    // Its step is over, so it is a late note or one that still rings.
    if (step < this.follower.at) return -1;
    while (this.follower.at < step) this.giveUp();
    return step;
  }

  /** Moves on from the step it waits for. A note was heard for it when the last pluck was for it */
  private giveUp() {
    const at = this.follower.at;
    if (this.follower.missed.has(at)) {
      // It had a verdict already.
    } else if (this.pluck.step === at) {
      this.unclear.add(at);
    } else {
      this.unplayed.add(at);
    }
    this.follower.skip();
  }

  private timed(verdict: Verdict | null, onset: number): Hit | null {
    if (!verdict) return null;
    if (!verdict.isRight) return {...verdict, step: this.follower.at};
    const step = this.follower.at - 1;
    const offset = onset - this.times[step];
    this.offsets.set(step, offset);
    return {...verdict, step, offset, timing: this.timingAt(step)};
  }
}
