export type Accompaniment = 'held' | 'two' | 'dyad' | 'oompah' | 'alberti' | 'broken' | 'octaves' | 'triads';

export interface Grade {
  name: string;
  experience: string;
  summary: string;
  /** Keys ABRSM adds at this level. Empty when there are none. */
  newKeys: string;
  /** Keys under the right hand at one time. 5 is one finger per key. */
  span: number;
  /** How often the right hand may move, and how far in staff steps. Null keeps it in place. */
  shift: {everyBars: number; max: number} | null;
  /** Left-hand patterns. Empty means the hands take turns. */
  left: Accompaniment[];
  /** Chord roots in use, as scale degrees from 0. */
  roots: number[];
  twoChordBars: number;
  seventh: number;
  /** Chance of a borrowed dominant, which brings in accidentals. */
  chromatic: number;
  /** Chance of extra notes under a right-hand beat. */
  chords: number;
}

// Follows the ABRSM piano sight-reading parameters, 2025-2026 syllabus. Experience is an estimate, not from ABRSM.
export const GRADES: Grade[] = [
  {
    name: 'Initial',
    experience: 'first months',
    summary: 'Hands take turns. Each hand stays on the first five notes of the key.',
    newKeys: 'C major, D minor',
    span: 5, shift: null, left: [], roots: [0, 3, 4],
    twoChordBars: 0, seventh: 0, chromatic: 0, chords: 0,
  },
  {
    name: 'Grade 1',
    experience: 'about 1 year',
    summary: 'Hands take turns. Each hand stays in one five-finger position, anywhere in the key.',
    newKeys: 'G and F major, A minor',
    span: 5, shift: null, left: [], roots: [0, 3, 4],
    twoChordBars: 0, seventh: 0, chromatic: 0, chords: 0,
  },
  {
    name: 'Grade 2',
    experience: 'about 2 years',
    summary: 'Hands play together. Each hand stays in one five-finger position. Dotted rhythms and ties.',
    newKeys: 'D major, E and G minor',
    span: 5, shift: null, left: ['held', 'two'], roots: [0, 1, 3, 4, 5],
    twoChordBars: 0, seventh: 0, chromatic: 0, chords: 0,
  },
  {
    name: 'Grade 3',
    experience: 'about 3 years',
    summary: 'Each hand moves to a new position every four bars. Two-note chords and simple sixteenths.',
    newKeys: 'A, B♭ and E♭ major, B minor',
    span: 5, shift: {everyBars: 4, max: 3}, left: ['held', 'two', 'dyad'], roots: [0, 1, 2, 3, 4, 5],
    twoChordBars: 0.15, seventh: 0.4, chromatic: 0, chords: 0.15,
  },
  {
    name: 'Grade 4',
    experience: '3 to 4 years',
    summary: 'Each hand moves every two bars. Notes from outside the key appear.',
    newKeys: '',
    span: 5, shift: {everyBars: 2, max: 3}, left: ['two', 'dyad', 'oompah'], roots: [0, 1, 2, 3, 4, 5],
    twoChordBars: 0.25, seventh: 0.5, chromatic: 0.2, chords: 0.2,
  },
  {
    name: 'Grade 5',
    experience: '4 to 5 years',
    summary: 'Wider hand shapes and syncopation. Both hands can play two notes at once.',
    newKeys: 'E and A♭ major, F♯ and C minor',
    span: 6, shift: {everyBars: 2, max: 4}, left: ['dyad', 'oompah', 'alberti'], roots: [0, 1, 2, 3, 4, 5],
    twoChordBars: 0.35, seventh: 0.6, chromatic: 0.25, chords: 0.3,
  },
  {
    name: 'Grade 6',
    experience: '5 to 7 years',
    summary: 'The right hand moves almost every bar. Triplets and broken chords.',
    newKeys: 'C♯ and F minor',
    span: 6, shift: {everyBars: 1, max: 4}, left: ['oompah', 'alberti', 'broken'], roots: [0, 1, 2, 3, 4, 5],
    twoChordBars: 0.4, seventh: 0.7, chromatic: 0.3, chords: 0.35,
  },
  {
    name: 'Grade 7',
    experience: '7 to 8 years',
    summary: 'Octave hand shapes in both hands, with larger jumps.',
    newKeys: '',
    span: 8, shift: {everyBars: 1, max: 5}, left: ['alberti', 'broken', 'octaves'], roots: [0, 1, 2, 3, 4, 5],
    twoChordBars: 0.5, seventh: 0.8, chromatic: 0.35, chords: 0.4,
  },
  {
    name: 'Grade 8',
    experience: '8 years or more',
    summary: 'Three-note chords in either hand, dense rhythms and wide jumps.',
    newKeys: 'B and D♭ major',
    span: 8, shift: {everyBars: 1, max: 7}, left: ['broken', 'octaves', 'triads'], roots: [0, 1, 2, 3, 4, 5],
    twoChordBars: 0.6, seventh: 0.9, chromatic: 0.4, chords: 0.5,
  },
];
