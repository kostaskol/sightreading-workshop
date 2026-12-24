import {stepsOf} from './follow.ts';
import type {Backing} from './grades.ts';
import type {Piece} from './generate.ts';
import {clicksOf} from './metronome.ts';
import {
  barLength, degreeOf, dominantOf, noteIn, semitone, sum, triad, type Chord, type Key, type Meter,
} from './theory.ts';

/** A piano chord under a sung tune, or its first note */
export interface Chime {
  /** Ticks from the first beat of the piece. The cadence and the first note come before it */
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

/** Bars before a sung tune, enough for three chords and the first note with a click each */
export const leadBars = (meter: Meter) => (clicksOf(meter).length < 4 ? 2 : 1);

/** The chords IV, V and I set the key. Then the first note comes alone, since it is hard to pick out of a chord. */
function leadIn(piece: Piece): Chime[] {
  const {key, meter} = piece;
  const bars = leadBars(meter);
  const clicks = Array<number[]>(bars).fill(clicksOf(meter)).flat();
  const cadence = [triad(3), dominantOf(key, 0, false), triad(0)].map(chord => voicing(key, chord));
  return [...cadence, stepsOf(piece)[0].pitches].map((pitches, i) => {
    const t = sum(clicks.slice(0, i)) - bars * barLength(meter);
    return {t, dur: i < 3 ? clicks[i] : -t, pitches};
  });
}

/** The chords that keep a singer in tune, after the lead-in that every piece has */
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
  return [
    ...leadIn(piece),
    ...chimes.map((chime, i) => ({...chime, dur: ends[i] - chime.t})),
  ];
}
