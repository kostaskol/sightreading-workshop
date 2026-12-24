export const INSTRUMENTS = {
  piano: 'Piano',
  guitar: 'Guitar',
  voice: 'Voice',
};

export type Instrument = keyof typeof INSTRUMENTS;

/** Left-hand patterns. Each section of a piece uses one. */
export const ACCOMPANIMENTS = {
  held: 'Long single notes',
  two: 'Two notes per bar',
  dyad: 'Long two-note chords',
  oompah: 'Bass note, then chord',
  alberti: 'Alberti bass',
  broken: 'Broken chords',
  octaves: 'Octaves',
  triads: 'Three-note chords',
};

export const RHYTHMS = {
  dottedQuarters: 'Dotted quarter notes',
  ties: 'Ties across bars',
  rests: 'Rests inside phrases',
  sixteenths: 'Sixteenth notes',
  dottedEighths: 'Dotted eighth notes',
  syncopation: 'Syncopation',
  triplets: 'Triplets',
};

export const CHORDS = {
  pairs: 'Right-hand two-note chords',
  threes: 'Three-note chords',
};

export const NOTES = {
  chromatic: 'Notes outside the key',
};

/** Only for guitar. */
export const THUMB = {
  bass: 'Bass notes under the melody',
};

/** What the left hand does through the whole piece. */
export const TEXTURES = {
  patterns: {name: 'Simple accompaniment', note: 'Patterns such as broken chords. Change them under Techniques.'},
  line: {name: 'Bach-style melody', note: 'A second tune that rarely echoes the right hand.'},
  chords: {name: 'Full chords', note: 'Whole chords with rests between them.'},
};

/** Techniques that players look for most. */
export const COMMON: Technique[] = ['dottedQuarters', 'sixteenths', 'syncopation', 'pairs', 'bass'];

export const TECHNIQUES = {...RHYTHMS, ...CHORDS, ...THUMB, ...ACCOMPANIMENTS, ...NOTES};

export type Accompaniment = keyof typeof ACCOMPANIMENTS;
export type Rhythm = keyof typeof RHYTHMS;
export type Technique = keyof typeof TECHNIQUES;
export type Texture = keyof typeof TEXTURES;

/** How often a piano chord helps a singer to stay in tune. */
export const BACKINGS = {
  beat: 'A piano chord sounds on every beat.',
  bar: 'A piano chord sounds at the start of each bar, and when the chord changes.',
  start: 'The key chord and your first note sound once, before you start.',
};

export type Backing = keyof typeof BACKINGS;

/** What the player can change on top of a level. */
export interface Focus {
  /** Without a left-hand pattern, the hands take turns. */
  techniques: Technique[];
  /** How often the hands move to a new position. 0 keeps them in place. */
  moves: number;
  /** Keys under one hand at one time. 5 is one finger per key. */
  reach: number;
  texture: Texture;
  /** Highest neck position on guitar. */
  neck?: number;
}

export interface Grade extends Omit<Focus, 'texture'> {
  name: string;
  experience: string;
  summary: string;
  /** Keys this level adds. */
  newKeys: string[];
  /** Time signatures this level adds. Guitar and piano add the same ones. */
  newMeters: string[];
  /** Furthest move of the right hand, in staff steps. */
  jump: number;
  /** Chord roots in use, as scale degrees from 0. */
  roots: number[];
  twoChordBars: number;
  seventh: number;
  /** Chance of a borrowed dominant, which brings in accidentals. */
  chromatic: number;
  /** Chance of extra notes under a right-hand beat. */
  chords: number;
  /** Chance that the resting hand holds a note while the other hand has the tune. */
  joins?: number;
  /** Starting metronome speed, in quarter notes per minute. */
  tempo: number;
  /** Only for voice. */
  backing?: Backing;
  /** Widest jump of a sung tune, in staff steps. A voice has no key or fret to find a far note. */
  leap?: number;
}

// Follows the ABRSM piano sight-reading parameters, 2025-2026 syllabus.
// Experience and tempo are estimates, not from ABRSM.
// ABRSM keeps the hands apart until Grade 2. Grade 1 lets them meet, so that the next step is smaller.
export const GRADES: Grade[] = [
  {
    name: 'Initial',
    experience: 'first months',
    tempo: 60,
    summary: 'Hands take turns. Each hand stays on the first five notes of the key.',
    newKeys: ['C', 'Dm'],
    newMeters: ['4/4', '2/4'],
    techniques: [],
    moves: 0, reach: 5, jump: 3, roots: [0, 3, 4],
    twoChordBars: 0, seventh: 0, chromatic: 0, chords: 0,
  },
  {
    name: 'Grade 1',
    experience: 'about 1 year',
    tempo: 63,
    summary: 'Hands take turns, and sometimes one holds a note under or over the tune. Each hand stays in one '
      + 'five-finger position, anywhere in the key.',
    newKeys: ['G', 'F', 'Am'],
    newMeters: ['3/4'],
    techniques: [],
    moves: 0, reach: 5, jump: 3, roots: [0, 3, 4],
    twoChordBars: 0, seventh: 0, chromatic: 0, chords: 0, joins: 0.4,
  },
  {
    name: 'Grade 2',
    experience: 'about 2 years',
    tempo: 66,
    summary: 'Hands play together. Each hand stays in one five-finger position. Dotted rhythms and ties.',
    newKeys: ['D', 'Em', 'Gm'],
    newMeters: [],
    techniques: [
      'dottedQuarters', 'ties', 'held', 'two',
    ],
    moves: 0, reach: 5, jump: 3, roots: [0, 1, 3, 4, 5],
    twoChordBars: 0, seventh: 0, chromatic: 0, chords: 0,
  },
  {
    name: 'Grade 3',
    experience: 'about 3 years',
    tempo: 69,
    summary: 'The hands move a little every four bars, one at a time. Two-note chords and simple sixteenth notes.',
    newKeys: ['A', 'Bb', 'Eb', 'Bm'],
    newMeters: ['3/8'],
    techniques: [
      'dottedQuarters', 'ties', 'rests', 'sixteenths', 'pairs', 'held', 'two', 'dyad',
    ],
    moves: 4, reach: 5, jump: 2, roots: [0, 1, 2, 3, 4, 5],
    twoChordBars: 0.15, seventh: 0, chromatic: 0, chords: 0.15,
  },
  {
    name: 'Grade 4',
    experience: '3 to 4 years',
    tempo: 72,
    summary: 'The hands move every four bars, one at a time. Notes from outside the key appear.',
    newKeys: [],
    newMeters: ['6/8'],
    techniques: [
      'dottedQuarters', 'ties', 'rests', 'sixteenths', 'dottedEighths', 'pairs', 'dyad', 'oompah',
      'chromatic',
    ],
    moves: 4, reach: 5, jump: 3, roots: [0, 1, 2, 3, 4, 5],
    twoChordBars: 0.25, seventh: 0.2, chromatic: 0.2, chords: 0.2,
  },
  {
    name: 'Grade 5',
    experience: '4 to 5 years',
    tempo: 76,
    summary: 'Each hand covers six keys and moves every two bars. Syncopation and two-note chords.',
    newKeys: ['E', 'Ab', 'F#m', 'Cm'],
    newMeters: [],
    techniques: [
      'dottedQuarters', 'ties', 'rests', 'sixteenths', 'dottedEighths', 'syncopation', 'pairs', 'two', 'dyad',
      'oompah', 'alberti', 'chromatic',
    ],
    moves: 2, reach: 6, jump: 4, roots: [0, 1, 2, 3, 4, 5],
    twoChordBars: 0.35, seventh: 0.4, chromatic: 0.25, chords: 0.3,
  },
  {
    name: 'Grade 6',
    experience: '5 to 7 years',
    tempo: 80,
    summary: 'Each hand moves every two bars. Triplets and broken chords.',
    newKeys: ['C#m', 'Fm'],
    newMeters: ['9/8', '5/8', '5/4'],
    techniques: [
      'dottedQuarters', 'ties', 'rests', 'sixteenths', 'dottedEighths', 'syncopation', 'triplets', 'pairs',
      'dyad', 'oompah', 'alberti', 'broken', 'chromatic',
    ],
    moves: 2, reach: 6, jump: 4, roots: [0, 1, 2, 3, 4, 5],
    twoChordBars: 0.4, seventh: 0.6, chromatic: 0.3, chords: 0.35,
  },
  {
    name: 'Grade 7',
    experience: '7 to 8 years',
    tempo: 84,
    summary: 'Each hand covers an octave and moves almost every bar.',
    newKeys: [],
    newMeters: ['7/8', '7/4'],
    techniques: [
      'dottedQuarters', 'ties', 'rests', 'sixteenths', 'dottedEighths', 'syncopation', 'triplets', 'pairs',
      'alberti', 'broken', 'octaves', 'chromatic',
    ],
    moves: 1, reach: 8, jump: 5, roots: [0, 1, 2, 3, 4, 5],
    twoChordBars: 0.5, seventh: 0.7, chromatic: 0.35, chords: 0.4,
  },
  {
    name: 'Grade 8',
    experience: '8 years or more',
    tempo: 88,
    summary: 'Three-note chords in either hand, busy rhythms and wide jumps.',
    newKeys: ['B', 'Db'],
    newMeters: ['12/8'],
    techniques: [
      'dottedQuarters', 'ties', 'rests', 'sixteenths', 'dottedEighths', 'syncopation', 'triplets', 'pairs',
      'threes', 'broken', 'octaves', 'triads', 'chromatic',
    ],
    moves: 1, reach: 8, jump: 7, roots: [0, 1, 2, 3, 4, 5],
    twoChordBars: 0.6, seventh: 0.8, chromatic: 0.4, chords: 0.5,
  },
];

interface GuitarLevel extends Pick<Grade, 'summary' | 'newKeys' | 'techniques' | 'moves' | 'reach'> {
  neck: number;
}

// Grade 1 and up follow the sight-reading table in the ABRSM Guitar syllabus from 2019.
// reach is the melody range in staff steps.
const GUITAR_LEVELS: GuitarLevel[] = [
  {
    summary: 'One note at a time, on the three thinnest strings. Five notes in 1st position.',
    newKeys: ['C', 'G', 'Am'],
    techniques: [],
    moves: 0, reach: 5, neck: 1,
  },
  {
    summary: 'One note at a time, in 1st position.',
    newKeys: ['F', 'Em'],
    techniques: [],
    moves: 0, reach: 8, neck: 1,
  },
  {
    summary: 'One note at a time, in 1st position. Dotted quarter notes.',
    newKeys: ['Dm'],
    techniques: ['dottedQuarters'],
    moves: 0, reach: 8, neck: 1,
  },
  {
    summary: 'The hand changes between 1st and 2nd position. Rests inside phrases.',
    newKeys: ['D'],
    techniques: ['dottedQuarters', 'rests'],
    moves: 4, reach: 9, neck: 2,
  },
  {
    summary: 'Bass notes under the melody, simple sixteenth notes and ties. Notes from outside the key appear.',
    newKeys: ['A'],
    techniques: ['dottedQuarters', 'rests', 'ties', 'sixteenths', 'bass', 'chromatic'],
    moves: 4, reach: 9, neck: 2,
  },
  {
    summary: 'Positions up to the 5th, syncopation and two-note chords.',
    newKeys: ['Bm'],
    techniques: [
      'dottedQuarters', 'rests', 'ties', 'sixteenths', 'dottedEighths', 'syncopation', 'pairs', 'bass', 'chromatic',
    ],
    moves: 2, reach: 11, neck: 5,
  },
  {
    summary: 'Positions up to the 9th, triplets and three-note chords.',
    newKeys: ['Bb', 'F#m'],
    techniques: [
      'dottedQuarters', 'rests', 'ties', 'sixteenths', 'dottedEighths', 'syncopation', 'triplets', 'pairs', 'threes',
      'bass', 'chromatic',
    ],
    moves: 2, reach: 12, neck: 9,
  },
  {
    summary: 'The hand changes position almost every bar. The melody has a wider range.',
    newKeys: ['E', 'Gm'],
    techniques: [
      'dottedQuarters', 'rests', 'ties', 'sixteenths', 'dottedEighths', 'syncopation', 'triplets', 'pairs', 'threes',
      'bass', 'chromatic',
    ],
    moves: 1, reach: 14, neck: 9,
  },
  {
    summary: 'Busy rhythms, more chords and wide jumps along the neck.',
    newKeys: ['Cm'],
    techniques: [
      'dottedQuarters', 'rests', 'ties', 'sixteenths', 'dottedEighths', 'syncopation', 'triplets', 'pairs', 'threes',
      'bass', 'chromatic',
    ],
    moves: 1, reach: 15, neck: 9,
  },
];

// These levels are our own. reach is the range of the tune in staff steps, between C4 and F5.
const VOICE_LEVELS: (Pick<Grade, 'summary' | 'techniques' | 'reach'> & {backing: Backing; leap: number})[] = [
  {
    summary: 'Five notes, up from the key note. Steps only.',
    techniques: [],
    reach: 5, backing: 'beat', leap: 1,
  },
  {
    summary: 'Five notes, with the key note anywhere among them. Jumps of a third.',
    techniques: [],
    reach: 5, backing: 'beat', leap: 2,
  },
  {
    summary: 'Six notes. Dotted quarter notes. Jumps up to a fourth.',
    techniques: ['dottedQuarters'],
    reach: 6, backing: 'beat', leap: 3,
  },
  {
    summary: 'An octave. Rests inside phrases and ties. Jumps up to a fourth.',
    techniques: ['dottedQuarters', 'rests', 'ties'],
    reach: 8, backing: 'beat', leap: 3,
  },
  {
    summary: 'An octave. Simple sixteenth notes. Jumps up to a fifth.',
    techniques: ['dottedQuarters', 'rests', 'ties', 'sixteenths'],
    reach: 8, backing: 'bar', leap: 4,
  },
  {
    summary: 'Nine notes. Syncopation, notes from outside the key, and jumps up to a fifth.',
    techniques: ['dottedQuarters', 'rests', 'ties', 'sixteenths', 'dottedEighths', 'syncopation', 'chromatic'],
    reach: 9, backing: 'bar', leap: 4,
  },
  {
    summary: 'Ten notes. Triplets, and jumps up to an octave.',
    techniques: [
      'dottedQuarters', 'rests', 'ties', 'sixteenths', 'dottedEighths', 'syncopation', 'triplets', 'chromatic',
    ],
    reach: 10, backing: 'bar', leap: 7,
  },
  {
    summary: 'Eleven notes, with jumps up to an octave.',
    techniques: [
      'dottedQuarters', 'rests', 'ties', 'sixteenths', 'dottedEighths', 'syncopation', 'triplets', 'chromatic',
    ],
    reach: 11, backing: 'bar', leap: 7,
  },
  {
    summary: 'Eleven notes, with busy rhythms and jumps up to an octave.',
    techniques: [
      'dottedQuarters', 'rests', 'ties', 'sixteenths', 'dottedEighths', 'syncopation', 'triplets', 'chromatic',
    ],
    reach: 11, backing: 'bar', leap: 7,
  },
];

export const LEVELS: Record<Instrument, Grade[]> = {
  piano: GRADES,
  guitar: GRADES.map((grade, i) => ({...grade, ...GUITAR_LEVELS[i]})),
  voice: GRADES.map((grade, i) => ({...grade, ...VOICE_LEVELS[i], moves: 0})),
};

export const nameOf = (technique: Technique, instrument: Instrument) =>
  instrument === 'guitar' && technique === 'pairs' ? 'Two-note chords' : TECHNIQUES[technique];

/** The techniques an instrument can play. */
export function playable(techniques: Technique[], instrument: Instrument): Technique[] {
  const others = {piano: THUMB, guitar: ACCOMPANIMENTS, voice: {...ACCOMPANIMENTS, ...THUMB, ...CHORDS}}[instrument];
  return techniques.filter(t => !(t in others));
}

/** Keys that no level up to this one has added. */
export function harderKeys(keys: string[], grade: number, instrument: Instrument): string[] {
  const known = LEVELS[instrument].slice(0, grade + 1).flatMap(g => g.newKeys);
  return keys.filter(k => !known.includes(k));
}

/** Time signatures that no level up to this one has added. */
export function harderMeters(meters: string[], grade: number): string[] {
  const known = GRADES.slice(0, grade + 1).flatMap(g => g.newMeters);
  return meters.filter(m => !known.includes(m));
}
