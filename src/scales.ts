import type {Bar, Event, Piece, Position} from './generate.ts';
import type {Instrument} from './grades.ts';
import {fretFingers, STRINGS} from './guitar.ts';
import {barLength, KEYS, METERS, semitone, type Key, type Note} from './theory.ts';

/** A scale degree from 0, and its alteration when the key signature does not give it */
type Degree = number | readonly [degree: number, alt: number];

interface Scale {
  name: string;
  minor: boolean;
  up: Degree[];
  /** Only when the way down differs */
  down?: Degree[];
}

const DIATONIC: Degree[] = [0, 1, 2, 3, 4, 5, 6];

export const SCALES = {
  major: {name: 'Major', minor: false, up: DIATONIC},
  natural: {name: 'Natural minor', minor: true, up: DIATONIC},
  harmonic: {name: 'Harmonic minor', minor: true, up: [0, 1, 2, 3, 4, 5, [6, 1]]},
  melodic: {name: 'Melodic minor', minor: true, up: [0, 1, 2, 3, 4, [5, 1], [6, 1]], down: DIATONIC},
  majorPentatonic: {name: 'Major pentatonic', minor: false, up: [0, 1, 2, 4, 5]},
  minorPentatonic: {name: 'Minor pentatonic', minor: true, up: [0, 2, 3, 4, 6]},
  blues: {name: 'Blues', minor: true, up: [0, 2, 3, [4, -1], 4, 6]},
} satisfies Record<string, Scale>;

export type ScaleName = keyof typeof SCALES;

export const HANDS = {right: 'Right hand', left: 'Left hand', both: 'Both hands'};
export type Hands = keyof typeof HANDS;
export const SHAPES = [1, 2, 3, 4, 5];
export const METER = '4/4';

/** A scale can start on either name of a key */
const SCALE_KEYS: Record<string, Key> = {
  ...KEYS,
  'C#': {name: 'C♯ major', letter: 0, fifths: 7, minor: false},
  Gb: {name: 'G♭ major', letter: 4, fifths: -6, minor: false},
  Cb: {name: 'C♭ major', letter: 0, fifths: -7, minor: false},
  'D#m': {name: 'D♯ minor', letter: 1, fifths: 6, minor: true},
  'A#m': {name: 'A♯ minor', letter: 5, fifths: 7, minor: true},
  Abm: {name: 'A♭ minor', letter: 5, fifths: -7, minor: true},
};

export const TONICS = {
  C: 'C', 'C#': 'C♯', Db: 'D♭', D: 'D', 'D#': 'D♯', Eb: 'E♭', E: 'E', F: 'F', 'F#': 'F♯', Gb: 'G♭', G: 'G',
  'G#': 'G♯', Ab: 'A♭', A: 'A', 'A#': 'A♯', Bb: 'B♭', B: 'B', Cb: 'C♭',
};
export type Tonic = keyof typeof TONICS;

/** One scale to play */
export interface Drill {
  scale: ScaleName;
  tonic: Tonic;
  /** Guitar only, 1 to 5 */
  shape: number;
}

type ScaleKey = Pick<Drill, 'scale' | 'tonic'>;

const isMinor = (scale: ScaleName) => SCALES[scale].minor;
export const keyOf = ({scale, tonic}: ScaleKey) => tonic + (isMinor(scale) ? 'm' : '');

/** Some names, such as G♯ major, would need more than seven sharps or flats */
export const hasKey = (scaleKey: ScaleKey) => Object.hasOwn(SCALE_KEYS, keyOf(scaleKey));

const tonicOf = (k: Key) => semitone(k, {step: 28 + k.letter, alt: 0}) % 12;
/** The start note as a pitch class, where C is 0 */
export const pitchOf = (scaleKey: ScaleKey) => tonicOf(SCALE_KEYS[keyOf(scaleKey)]);

export function titleOf(drill: Drill, instrument: Instrument): string {
  const name = `${TONICS[drill.tonic]} ${SCALES[drill.scale].name.toLowerCase()}`;
  return instrument === 'guitar' ? `${name}, shape ${drill.shape}` : name;
}

interface Played {
  note: Note;
  pitch: number;
  finger: number;
}

/** Every note of a scale between two pitches, lowest first. Guitar music is written as it sounds, without the octave */
function notesBetween(key: Key, degrees: Degree[], low: number, high: number) {
  const notes: {note: Note; pitch: number; index: number}[] = [];
  for (let octave = 1; octave < 8; octave++) {
    degrees.forEach((entry, index) => {
      const [degree, alt] = typeof entry === 'number' ? [entry, 0] : entry;
      const note = {step: octave * 7 + key.letter + degree, alt};
      const pitch = semitone(key, note);
      if (pitch >= low && pitch <= high) notes.push({note, pitch, index});
    });
  }
  return notes;
}

const FRETS = 5;
/** First fret of each shape, and the fret under the index finger, from the minor root on the lowest string. */
const WINDOWS = [[-1, 0], [2, 2], [4, 5], [7, 7], [9, 9]];

/** Where a shape sits on the neck. Major shares its shapes with the relative minor */
export function windowOf(drill: Drill): {first: number; index: number} {
  const root = pitchOf(drill) + (isMinor(drill.scale) ? 0 : 9) - STRINGS[0];
  const [from, index] = WINDOWS[drill.shape - 1];
  const first = (root + from - 1 + 120) % 12 + 1;
  return {first, index: first + index - from};
}

/** The notes of a shape on each string. Five frets reach every pitch, and only one of them on two strings */
export function shapeOf(drill: Drill, degrees: Degree[]): (Played & {string: number; fret: number})[] {
  const {first, index} = windowOf(drill);
  const key = SCALE_KEYS[keyOf(drill)];
  let highest = 0;
  return STRINGS.flatMap((open, string) => {
    const notes = notesBetween(key, degrees, Math.max(open + first, highest + 1), open + first + FRETS - 1);
    highest = notes.at(-1)?.pitch ?? highest;
    const fingers = fretFingers(notes.map(n => ({string, fret: n.pitch - open})), index);
    return notes.map(({note, pitch}, i) => ({note, pitch, finger: fingers[i], string, fret: pitch - open}));
  });
}

/** Scale degrees that the thumb plays in each octave. */
type Thumbs = readonly [number, number];
type HandThumbs = {right?: Thumbs; left?: Thumbs};

/**
 * Standard fingerings. Scales that start on a black key follow robertkelleyphd.com/home/scalfing.htm.
 * Keys that are not here use the C major fingering.
 */
const THUMBS: Record<string, HandThumbs> = {
  F: {right: [0, 4]},
  B: {left: [0, 3]},
  'F#': {right: [3, 6], left: [3, 6]},
  Db: {right: [2, 6], left: [2, 6]},
  Ab: {right: [2, 5], left: [2, 6]},
  Eb: {right: [1, 5], left: [2, 6]},
  Bb: {right: [1, 4], left: [2, 6]},
  Fm: {right: [0, 4]},
  Bm: {left: [0, 3]},
  'F#m': {right: [2, 5], left: [3, 6]},
  'C#m': {right: [2, 5], left: [2, 6]},
  'G#m': {right: [2, 5], left: [2, 6]},
  Ebm: {right: [1, 5], left: [1, 5]},
  Bbm: {right: [1, 4], left: [1, 4]},
};

/** The raised or natural notes move some thumbs off black keys. */
const THUMB_CHANGES: Partial<Record<'natural' | 'raised', Record<string, HandThumbs>>> = {
  natural: {'G#m': {left: [2, 5]}},
  raised: {'F#m': {right: [2, 6]}, 'C#m': {right: [2, 6]}},
};

export const isBlack = (pitch: number) => [1, 3, 6, 8, 10].includes(pitch % 12);

/** Pentatonic and blues scales have no standard fingering. Ours keeps thumbs on white keys and fingers in turn */
function ownThumbs(blacks: boolean[]): Thumbs {
  const count = blacks.length;
  const pairs = blacks.flatMap((_, a) => blacks.map((_, b): Thumbs => [a, b]))
    .filter(([a, b]) => b - a >= 2 && count - b + a >= 2);
  const cost = ([a, b]: Thumbs) => {
    const longest = Math.max(b - a, count - b + a);
    return Number(blacks[a]) * 10 + Number(blacks[b]) * 10 + longest * 2 - Number(a === 0) - b / 10;
  };
  return pairs.reduce((best, pair) => (cost(pair) < cost(best) ? pair : best));
}

function thumbsOf(drill: Drill, degrees: Degree[], hand: 'right' | 'left'): Thumbs {
  const {scale} = drill;
  const key = SCALE_KEYS[keyOf(drill)];
  const tonic = pitchOf(drill);
  if (degrees.length < 7) {
    const low = 48 + tonic;
    return ownThumbs(notesBetween(key, degrees, low, low + 11).map(n => isBlack(n.pitch)));
  }
  // Both names of a note are the same keys under the hand.
  const id = Object.keys(KEYS).find(k => KEYS[k].minor === key.minor && tonicOf(KEYS[k]) === tonic)!;
  const form = scale === 'melodic' && degrees !== DIATONIC ? 'raised' : degrees === DIATONIC ? 'natural' : undefined;
  return (form && THUMB_CHANGES[form]?.[id]?.[hand]) ?? THUMBS[id]?.[hand] ?? (hand === 'right' ? [0, 3] : [0, 4]);
}

/** Lowest first note of the right hand, F3. It keeps both staves clear of most ledger lines. */
const LOWEST_START = 53;
const OCTAVES = 2;

function handOf(drill: Drill, degrees: Degree[], hand: 'right' | 'left'): Played[] {
  const right = LOWEST_START + ((pitchOf(drill) - LOWEST_START + 120) % 12);
  const start = hand === 'right' ? right : right - 12;
  const count = degrees.length;
  const thumbs = thumbsOf(drill, degrees, hand);
  // The piano sounds an octave above the pitch that the staff position gives.
  const low = start - 12;
  const notes = notesBetween(SCALE_KEYS[keyOf(drill)], degrees, low, low + OCTAVES * 12);
  const last = notes.length - 1;
  const isThumb = (i: number) => thumbs.includes(i % count);
  return notes.map(({note, pitch}, i) => {
    // The hand turns at its far end, so the thumb does not pass under there.
    let far = hand === 'right' ? (i === last ? 1 : 0) : i === 0 ? 1 : 0;
    while (!isThumb(hand === 'right' ? i - far + count : i + far)) far++;
    return {note, pitch: pitch + 12, finger: far + 1};
  });
}

/** Up, then down. The top note belongs to the way down, so that the next finger is free */
function upAndDown<T extends Played>(play: (degrees: Degree[]) => T[], scale: Scale): T[] {
  const up = play(scale.up);
  const down = play(scale.down ?? scale.up);
  const top = up.at(-1)!;
  const turn = down.find(n => n.pitch === top.pitch) ?? top;
  return [...up.slice(0, -1), turn, ...down.filter(n => n.pitch < top.pitch).reverse()];
}

const EIGHTH = 6;

/** Even eighth notes. The last note fills its bar */
function toEvents(played: Played[], index?: number): Event[][] {
  const length = barLength(METERS[METER]);
  const perBar = length / EIGHTH;
  const steps = played.map(p => p.note.step);
  const position: Position = [Math.min(...steps), Math.max(...steps), index];
  const bars: Event[][] = [];
  played.forEach(({note, finger}, i) => {
    const t = (i % perBar) * EIGHTH;
    if (!t) bars.push([]);
    const dur = i === played.length - 1 ? length - t : EIGHTH;
    bars.at(-1)!.push({t, dur, notes: [note], position, fingers: [finger]});
  });
  return bars;
}

/** Writes a scale up and down as a piece */
export function writeScale(drill: Drill, instrument: Instrument, hands: Hands): Piece {
  const scale: Scale = SCALES[drill.scale];
  const write = (hand: 'right' | 'left') => {
    if (instrument === 'guitar') {
      if (hand === 'left') return [];
      return toEvents(upAndDown(degrees => shapeOf(drill, degrees), scale), windowOf(drill).index);
    }
    if (hands !== 'both' && hands !== hand) return [];
    return toEvents(upAndDown(degrees => handOf(drill, degrees, hand), scale));
  };
  const [right, left] = [write('right'), write('left')];
  const bars = Array.from({length: Math.max(right.length, left.length)}, (_, i): Bar => {
    return {chords: [], right: right[i] ?? [], left: left[i] ?? []};
  });
  return {missing: [], instrument, key: SCALE_KEYS[keyOf(drill)], meter: METERS[METER], bars};
}

export interface Choices {
  instrument: Instrument;
  scales: ScaleName[];
  tonics: Tonic[];
  shapes: number[];
  hands: Hands;
}

/** Every scale that the choices ask for, in the order of practice. Leaves out those without a key signature */
export function drillsOf({instrument, scales, tonics, shapes}: Choices): Drill[] {
  const places = instrument === 'guitar' ? shapes : [1];
  return tonics.flatMap(tonic => {
    const written = scales.filter(scale => hasKey({scale, tonic}));
    return written.flatMap(scale => places.map(shape => ({scale, tonic, shape})));
  });
}
