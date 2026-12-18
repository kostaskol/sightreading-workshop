import type {Pluck} from './ear.ts';
import type {Piece} from './generate.ts';
import {semitone} from './theory.ts';

/** Sounding pitches of a guitar melody. null when notes sound together, which is too hard to check for now. */
export function melodyOf({key, bars}: Piece): number[] | null {
  if (bars.some(b => b.left.some(e => e.notes.length) || b.right.some(e => e.notes.length > 1))) return null;
  const events = bars.flatMap(b => b.right);
  // A tied note is not played again.
  return events.filter((e, i) => e.notes.length && !events[i - 1]?.tie).map(e => semitone(key, e.notes[0]));
}

export interface Verdict {
  isRight: boolean;
  /** MIDI pitch it heard. */
  pitch: number;
}

/** Frames that must agree before a note counts. */
const AGREE = 3;
/** A new note makes at least this share of the spectrum grow. */
const NEW = 0.3;
/** Seconds that a note may still ring after its pluck. */
const RINGS = 3;
/** Score from which a pitch stands out from the noise. */
const STANDS_OUT = 0.4;

/** Waits for each note of a melody in turn. */
export class Follower {
  /** MIDI pitches to play, in order. */
  readonly notes: readonly number[];
  /** Notes that needed more than one try. */
  readonly missed = new Set<number>();
  /** The note it waits for. Equal to the number of notes at the end. */
  at = 0;
  /** The last pluck that has its verdict. */
  private judged = 0;
  private heard = 0;
  private matches = 0;
  private misses = 0;
  /** When each pitch was last played. */
  private readonly played = new Map<number, number>();
  private last = {pitch: 0, time: -Infinity};

  /** Plucks from before this time belong to an earlier attempt. */
  private readonly since: number;

  constructor(notes: readonly number[], since = -Infinity) {
    this.notes = notes;
    this.since = since;
  }

  /** Judges a pluck as soon as it is sure. A right note needs less proof than a wrong one. */
  judge(pluck: Pluck, time: number): Verdict | null {
    if (pluck.id <= this.judged || this.at >= this.notes.length || time - pluck.age < this.since) return null;
    if (pluck.id !== this.heard) {
      this.heard = pluck.id;
      this.matches = this.misses = 0;
    }
    if (pluck.age < 0.04) return null;
    const {scores, best, clear} = pluck;
    const wanted = this.notes[this.at];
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
      this.last = {pitch: wanted, time: time - pluck.age};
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
}
