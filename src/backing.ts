import {stepsOf} from './follow.ts';
import type {Backing} from './grades.ts';
import type {Piece} from './generate.ts';
import {barLength, degreeOf, noteIn, semitone, sum, triad, type Chord, type Key} from './theory.ts';

/** A piano chord under a sung tune, or its first note */
export interface Chime {
  /** Ticks from the first beat of the piece. The key chord and the first note come before it */
  t: number;
  dur: number;
  /** Sounding MIDI pitches */
  pitches: number[];
}

/** Root in the bass, and the whole chord between F3 and E4, which keeps it close to the chord before. */
function voicing(key: Key, chord: Chord): number[] {
  const above = (lowest: number) => (degree: number) => lowest + ((degree - degreeOf(key, lowest) + 7) % 7);
  const steps = [above(17)(chord.tones[0]), ...chord.tones.map(above(24))];
  // The piano sounds an octave above the pitch that the staff position gives.
  return steps.map(step => semitone(key, noteIn(key, chord, step)) + 12);
}

/**
 * The chords that keep a singer in tune. The bar before the tune always gives the key chord and then the first note
 * alone, since a note is hard to pick out of a chord
 */
export function backingOf(piece: Piece, backing: Backing): Chime[] {
  const {key, meter, bars} = piece;
  const length = barLength(meter);
  const starts = meter.beats.map((_, i) => sum(meter.beats.slice(0, i)));
  const chimes = bars.flatMap(({chords}, bar) => {
    const beats = {beat: starts, bar: chords.length > 1 ? [0, starts[meter.split]] : [0], start: []}[backing];
    return beats.map(t => {
      return {t: bar * length + t, pitches: voicing(key, t < starts[meter.split] ? chords[0] : chords.at(-1)!)};
    });
  });
  const ends = [...chimes.slice(1).map(c => c.t), bars.length * length];
  const half = starts[meter.split] || length / 2;
  return [
    {t: -length, dur: half, pitches: voicing(key, triad(0))},
    {t: half - length, dur: length - half, pitches: stepsOf(piece)[0].pitches},
    ...chimes.map((chime, i) => ({...chime, dur: ends[i] - chime.t})),
  ];
}
