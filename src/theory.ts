/** Time is counted in ticks. A quarter note is 12, so eighths, sixteenths and triplets are all whole numbers. */
export const QUARTER = 12;

export interface Key {
  name: string;
  /** 0 = C ... 6 = B */
  letter: number;
  /** Sharps if positive, flats if negative. */
  fifths: number;
  minor: boolean;
}

const key = (name: string, letter: number, fifths: number, minor = false): Key => ({name, letter, fifths, minor});

export const KEYS: Record<string, Key> = {
  C: key('C major', 0, 0),
  G: key('G major', 4, 1),
  D: key('D major', 1, 2),
  A: key('A major', 5, 3),
  E: key('E major', 2, 4),
  B: key('B major', 6, 5),
  'F#': key('F♯ major', 3, 6),
  F: key('F major', 3, -1),
  Bb: key('B♭ major', 6, -2),
  Eb: key('E♭ major', 2, -3),
  Ab: key('A♭ major', 5, -4),
  Db: key('D♭ major', 1, -5),
  Am: key('A minor', 5, 0, true),
  Em: key('E minor', 2, 1, true),
  Bm: key('B minor', 6, 2, true),
  'F#m': key('F♯ minor', 3, 3, true),
  'C#m': key('C♯ minor', 0, 4, true),
  'G#m': key('G♯ minor', 4, 5, true),
  Dm: key('D minor', 1, -1, true),
  Gm: key('G minor', 4, -2, true),
  Cm: key('C minor', 0, -3, true),
  Fm: key('F minor', 3, -4, true),
  Bbm: key('B♭ minor', 6, -5, true),
  Ebm: key('E♭ minor', 2, -6, true),
};

export interface Meter {
  /** Beat lengths in ticks. */
  beats: number[];
  /** Beat index where a second chord or a tied note may start. */
  split: number;
  /** Beat indexes where a two-beat rhythm may start. */
  pairs: number[];
}

const q = (n: number) => Array<number>(n).fill(QUARTER);
const dq = (n: number) => Array<number>(n).fill(18);

export const METERS: Record<string, Meter> = {
  '2/4': {beats: q(2), split: 1, pairs: [0]},
  '3/4': {beats: q(3), split: 2, pairs: [0, 1]},
  '4/4': {beats: q(4), split: 2, pairs: [0, 2]},
  '5/4': {beats: q(5), split: 3, pairs: [0, 3]},
  '7/4': {beats: q(7), split: 4, pairs: [0, 2, 4]},
  '3/8': {beats: dq(1), split: 0, pairs: []},
  '5/8': {beats: [18, 12], split: 1, pairs: []},
  '6/8': {beats: dq(2), split: 1, pairs: []},
  '7/8': {beats: [12, 12, 18], split: 2, pairs: [0]},
  '9/8': {beats: dq(3), split: 2, pairs: []},
  '12/8': {beats: dq(4), split: 2, pairs: []},
};

export const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
export const barLength = (m: Meter) => sum(m.beats);

const NATURAL = [0, 2, 4, 5, 7, 9, 11];
const SHARP_ORDER = [3, 0, 4, 1, 5, 2, 6];

/** Accidental the key signature gives to a letter. */
export function signature(k: Key, letter: number): number {
  const i = SHARP_ORDER.indexOf(letter);
  if (k.fifths > 0) return i < k.fifths ? 1 : 0;
  return 6 - i < -k.fifths ? -1 : 0;
}

/** A written note. step 28 is middle C and each step is one staff position. alt is relative to the key signature. */
export interface Note {
  step: number;
  alt: number;
}

export const degreeOf = (k: Key, step: number) => (step - k.letter + 70) % 7;

export function semitone(k: Key, n: Note): number {
  const letter = n.step % 7;
  return Math.floor(n.step / 7) * 12 + NATURAL[letter] + signature(k, letter) + n.alt;
}

export interface Chord {
  /** Scale degrees from 0, root first. */
  tones: number[];
  /** Alterations by scale degree, relative to the key signature. */
  alt: Partial<Record<number, number>>;
  dominant: boolean;
}

export const triad = (root: number): Chord => ({
  tones: [root, (root + 2) % 7, (root + 4) % 7],
  alt: {},
  dominant: false,
});

/** The major or seventh chord a fifth above `target`, with the accidentals it needs. */
export function dominantOf(k: Key, target: number, seventh: boolean): Chord {
  const semi = (degree: number) => semitone(k, {step: 28 + k.letter + degree, alt: 0});
  const chord: Chord = {tones: [], alt: {}, dominant: true};
  const shape = seventh ? [7, 11, 14, 17] : [7, 11, 14];
  shape.forEach((semis, i) => {
    const degree = target + 4 + i * 2;
    const alt = semi(target) + semis - semi(degree);
    chord.tones.push(degree % 7);
    if (alt) chord.alt[degree % 7] = alt;
  });
  return chord;
}

export const noteIn = (k: Key, c: Chord, step: number): Note => ({step, alt: c.alt[degreeOf(k, step)] ?? 0});
export const isTone = (k: Key, c: Chord, step: number) => c.tones.includes(degreeOf(k, step));
