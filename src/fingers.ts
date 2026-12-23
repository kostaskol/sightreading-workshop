import type {Event} from './generate.ts';
import {isBlack} from './scales.ts';
import {semitone, sum, type Key, type Note} from './theory.ts';

type Hand = 'right' | 'left';

/** A key on the piano, counted from the thumb side to the little finger side of the hand. */
interface Place {
  step: number;
  pitch: number;
  isBlack: boolean;
}

interface Timed {
  event: Event;
  /** Ticks from the start of the piece. */
  start: number;
}

const LIFT = 5;
/** Widest comfortable span in semitones for two fingers, by the lower and the higher finger. */
const SPANS: Record<string, number> = {
  12: 8, 13: 10, 14: 12, 15: 13, 23: 4, 24: 6, 25: 9, 34: 3, 35: 6, 45: 4,
};
const subsets = (size: number, from = 1): number[][] => {
  if (!size) return [[]];
  return [1, 2, 3, 4, 5].filter(f => f >= from).flatMap(f => subsets(size - 1, f + 1).map(rest => [f, ...rest]));
};
const GRIPS = [1, 2, 3, 4, 5].map(size => subsets(size));

const placesOf = (notes: Note[], key: Key, side: number): Place[] => notes.map(n => {
  const pitch = semitone(key, n);
  return {step: n.step * side, pitch: pitch * side, isBlack: isBlack(pitch)};
}).sort((a, b) => a.pitch - b.pitch);

/** How far two fingers leave the shape of a relaxed hand, with one finger on each white key. */
function strain(a: Place, from: number, b: Place, to: number): number {
  const spread = SPANS[`${Math.min(from, to)}${Math.max(from, to)}`];
  if (Math.abs(b.pitch - a.pitch) > spread) return LIFT;
  const extra = Math.abs(b.step - a.step) - Math.abs(to - from);
  return extra > 0 ? extra * (from === 1 || to === 1 ? 0.5 : 0.8) : -extra;
}

function move(a: Place, from: number, b: Place, to: number): number {
  const rise = b.pitch - a.pitch;
  if (!rise) return from === to ? 0 : 2 * LIFT;
  if (from === to) return LIFT;
  if (rise > 0 === to > from) return strain(a, from, b, to);
  const [thumb, other, finger] = to === 1 ? [b, a, from] : [a, b, to];
  const passes = (from === 1 || to === 1) && finger < 5 && Math.abs(b.step - a.step) < 4;
  // Passing the thumb. It is easiest from a black key to a white one.
  if (!passes || (thumb.isBlack && !other.isBlack)) return LIFT + 1;
  return [0, 2.6, 3.8, 4.4][Math.abs(b.step - a.step)] + (finger === 3 ? 0 : 0.3) - (other.isBlack ? 0.5 : 0);
}

function hold(places: Place[], grip: number[]): number {
  const fingers = sum(places.map((p, i) => (p.isBlack ? (grip[i] === 1 ? 1.5 : grip[i] === 5 ? 0.6 : 0) : 0)));
  return fingers + sum(places.slice(1).map((p, i) => strain(places[i], grip[i], p, grip[i + 1])));
}

/** Fingers for one hand, lowest note first, in the order of the events that have notes. */
export function fingersFor(line: Timed[], key: Key, hand: Hand): number[][] {
  const side = hand === 'right' ? 1 : -1;
  const all = line.map(({event}) => placesOf(event.notes, key, side));
  const grips = all.map(places => GRIPS[places.length - 1]);
  const returns = (i: number, from: number[], to: number[]) => {
    return all[i].some((p, n) => all[i - 2].some((q, m) => p.pitch === q.pitch && from[m] !== to[n]));
  };
  // Least cost so far for each pair of grips on the last two events, and the grip before them.
  let costs = [grips[0].map(g => hold(all[0], g))];
  const back: number[][][] = [];
  for (let i = 1; i < all.length; i++) {
    const before = line[i - 1];
    const gap = line[i].start - before.start;
    // A rest or a long note gives the hand time to move.
    const hurry = gap > before.event.dur ? 0.35 : gap >= 24 ? 0.6 : gap >= 12 ? 0.8 : 1;
    const pick: number[][] = [];
    const next = grips[i - 1].map((from, f) => {
      pick.push([]);
      return grips[i].map((to, t) => {
        const totals = costs.map((row, e) => row[f] + (i > 1 && returns(i, grips[i - 2][e], to) ? 2 * hurry : 0));
        const least = Math.min(...totals);
        pick[f][t] = totals.indexOf(least);
        const pairs = all[i - 1].flatMap((a, m) => all[i].map((b, n) => move(a, from[m], b, to[n])));
        return least + hurry * sum(pairs) / pairs.length + hold(all[i], to);
      });
    });
    costs = next;
    back.push(pick);
  }
  const least = Math.min(...costs.flat());
  let from = costs.findIndex(row => row.includes(least));
  let to = costs[from].indexOf(least);
  const best = all.map(() => [] as number[]);
  for (let i = all.length - 1; i >= 0; i--) {
    best[i] = side > 0 ? grips[i][to] : [...grips[i][to]].reverse();
    if (i) [from, to] = [back[i - 1][from][to], from];
  }
  return best;
}

/** The grip that a player takes for these notes without help. */
function isUsual(notes: Note[], fingers: number[], key: Key, side: number): boolean {
  const places = placesOf(notes, key, side);
  const costs = GRIPS[notes.length - 1].map(g => hold(places, g));
  const usual = GRIPS[notes.length - 1][costs.indexOf(Math.min(...costs))];
  return [...usual].sort().join() === [...fingers].sort().join();
}

/** A player still remembers how the same notes were played this many ticks ago. */
const MEMORY = 96;

/** The fingers worth printing: where the hand starts, where the thumb passes and where the hand lands after a jump. */
export function fingerMarks(line: Timed[], key: Key, hand: Hand): Map<Event, number[]> {
  const side = hand === 'right' ? 1 : -1;
  const fingers = fingersFor(line, key, hand);
  const known = new Map<number, number>();
  const seen = new Map<string, {start: number; grip: string}>();
  const marks = new Map<Event, number[]>();
  line.forEach(({event, start}, i) => {
    const steps = event.notes.map(n => n.step);
    const isExpected = steps.every((step, n) => {
      const finger = known.get(step);
      if (finger !== undefined) return finger === fingers[i][n];
      const [near] = [...known.keys()].sort((a, b) => Math.abs(a - step) - Math.abs(b - step));
      return near !== undefined && known.get(near)! + (step - near) * side === fingers[i][n];
    });
    const isPlain = i > 0 && steps.length > 1 && isUsual(event.notes, fingers[i], key, side);
    const [name, grip] = [steps.join(), fingers[i].join()];
    const last = seen.get(name);
    const isRecent = last?.grip === grip && start - last.start <= MEMORY;
    if (!isExpected) known.clear();
    if (!isExpected && !isPlain && !isRecent) marks.set(event, fingers[i]);
    steps.forEach((step, n) => known.set(step, fingers[i][n]));
    seen.set(name, {start, grip});
  });
  return marks;
}
