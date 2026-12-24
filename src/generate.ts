import {
  ACCOMPANIMENTS, LEVELS, playable, RHYTHMS, THUMB,
  type Accompaniment, type Focus, type Grade, type Instrument, type Rhythm, type Technique, type Texture,
} from './grades.ts';
import {NECK, place, spots, STRINGS} from './guitar.ts';
import {Random} from './random.ts';
import {
  barLength, degreeOf, dominantOf, isTone, KEYS, METERS, noteIn, semitone, sum, triad,
  type Chord, type Key, type Meter, type Note,
} from './theory.ts';

/** Lowest and highest staff step under the hand. On guitar, also the fret under the first finger. */
export type Position = readonly [number, number, number?];

export interface Event {
  /** Ticks from the start of the bar. */
  t: number;
  dur: number;
  /** Lowest first. Empty for a rest. */
  notes: Note[];
  position: Position;
  /** One for each note. Without them, the position decides */
  fingers?: number[];
  triplet?: boolean;
  tie?: boolean;
}

export interface Bar {
  chords: Chord[];
  /** An empty hand rests for the whole bar. On guitar, right is the melody and left is the bass under it. */
  right: Event[];
  left: Event[];
}

export interface Piece {
  /** Chosen techniques that this piece had no room for. */
  missing: Technique[];
  instrument: Instrument;
  key: Key;
  meter: Meter;
  bars: Bar[];
}

/** The level fills in any part of the focus that is left out. */
export interface Settings extends Partial<Focus> {
  instrument?: Instrument;
  grade: number;
  key: string;
  meter: string;
  bars: number;
  seed: number;
}

export const BAR_COUNTS = [8, 12, 16, 20, 24, 28, 32];
const OCTAVE = 7;
/** Bars in a phrase, and how often each length comes up. */
const PHRASES: Record<number, number> = {2: 0.5, 3: 1.5, 4: 3, 5: 1.5, 6: 1};

/** How a phrase ends: on the tonic, on the dominant, on the sixth after a dominant, or with no stop at all. */
type Ending = 'full' | 'half' | 'deceptive' | 'open';
const ENDINGS: Record<Ending, number> = {full: 1.5, half: 3, deceptive: 1.5, open: 3};

/** Common-practice chord movement: weights by scale-degree root. */
const NEXT: Record<number, Record<number, number>> = {
  0: {0: 0.3, 1: 2, 2: 0.7, 3: 3, 4: 3, 5: 2},
  1: {1: 0.2, 4: 5},
  2: {3: 1, 4: 0.5, 5: 2},
  3: {0: 1.5, 1: 1.5, 3: 0.2, 4: 4},
  4: {0: 5, 4: 0.3, 5: 1.5},
  5: {1: 2.5, 3: 2, 4: 0.7},
};

interface Cell {
  /** Ticks. Negative is a rest. */
  d: number[];
  weight: number;
  needs?: Rhythm[];
  /** Long runs wait for this level. */
  from?: number;
  triplet?: boolean;
}

const CELLS: Record<number, Cell[]> = {
  12: [
    {d: [12], weight: 5},
    {d: [6, 6], weight: 3},
    {d: [-12], weight: 0.4, needs: ['rests']},
    {d: [6, 3, 3], weight: 1, needs: ['sixteenths']},
    {d: [3, 3, 6], weight: 0.7, needs: ['sixteenths'], from: 4},
    {d: [9, 3], weight: 0.8, needs: ['dottedEighths']},
    {d: [3, 3, 3, 3], weight: 0.8, needs: ['sixteenths'], from: 5},
    {d: [-6, 6], weight: 0.6, needs: ['rests', 'syncopation']},
    {d: [3, 6, 3], weight: 0.4, needs: ['sixteenths', 'syncopation']},
    {d: [4, 4, 4], weight: 0.8, needs: ['triplets'], triplet: true},
  ],
  18: [
    {d: [18], weight: 3},
    {d: [12, 6], weight: 3},
    {d: [6, 6, 6], weight: 3},
    {d: [12, -6], weight: 0.4, needs: ['rests']},
    {d: [6, 6, 3, 3], weight: 0.6, needs: ['sixteenths']},
    {d: [9, 3, 6], weight: 0.6, needs: ['dottedEighths']},
    {d: [6, 12], weight: 0.4, needs: ['syncopation']},
    {d: [6, 3, 3, 6], weight: 0.6, needs: ['sixteenths'], from: 5},
    {d: [3, 3, 3, 3, 3, 3], weight: 0.4, needs: ['sixteenths'], from: 6},
  ],
  24: [
    {d: [24], weight: 2},
    {d: [18, 6], weight: 2.5, needs: ['dottedQuarters']},
    {d: [6, 12, 6], weight: 1, needs: ['syncopation']},
  ],
};

/** Rhythms for left-hand chords. Rests belong to the style, so they need no tick. */
const CHORD_CELLS: Record<number, Cell[]> = {
  12: [
    {d: [12], weight: 3},
    {d: [-12], weight: 1.5},
    {d: [6, -6], weight: 1.5, from: 3},
    {d: [6, 6], weight: 1, from: 4},
    {d: [-6, 6], weight: 1.2, from: 5, needs: ['syncopation']},
    {d: [9, 3], weight: 0.8, from: 5, needs: ['dottedEighths']},
    {d: [6, 3, 3], weight: 0.5, from: 7, needs: ['sixteenths']},
  ],
  18: [
    {d: [18], weight: 3},
    {d: [12, -6], weight: 1.5},
    {d: [-18], weight: 0.7},
    {d: [12, 6], weight: 1.5, from: 3},
    {d: [-6, 6, 6], weight: 1.2, from: 4},
    {d: [6, -6, 6], weight: 1.2, from: 5},
    {d: [6, 12], weight: 0.8, from: 5, needs: ['syncopation']},
  ],
  24: [
    {d: [24], weight: 2},
    {d: [12, -12], weight: 1.5},
    {d: [-12, 12], weight: 1},
    {d: [18, 6], weight: 1.5, from: 3, needs: ['dottedQuarters']},
    {d: [6, 12, 6], weight: 1.5, from: 5, needs: ['syncopation']},
  ],
};

interface Beat {
  t: number;
  dur: number;
  rest: boolean;
  triplet?: boolean;
  needs?: Rhythm[];
}

interface Duration extends Pick<Beat, 'triplet' | 'needs'> {
  /** Ticks. Negative is a rest. */
  d: number;
}

interface Onset {
  bar: number;
  t: number;
  dur: number;
  triplet?: boolean;
  chord: Chord;
  position: Position;
  hand: 'left' | 'right';
  beforeRest: boolean;
  /** Steps the note may use when something is already decided. */
  only?: (step: number) => boolean;
  favourTonic: boolean;
  /** Holds the note before it over the bar line. */
  isTied?: boolean;
  /** Has no other notes under it, so that a tie can join it. */
  isSingle?: boolean;
  /** A bass note that opens the piece or leads into its last chord. */
  needsRoot?: boolean;
  /** Where an echo of the other hand would put this note. */
  echo?: number;
  /** Where the phrase wants the line to be at this moment. */
  centre?: number;
}

const steps = ([lo, hi]: Position) => Array.from({length: hi - lo + 1}, (_, i) => lo + i);
const subsets = (items: number[], size: number): number[][] => {
  if (!size) return [[]];
  return items.flatMap((item, i) => subsets(items.slice(i + 1), size - 1).map(rest => [item, ...rest]));
};
const isQuick = ({d}: Cell) => d.some(ticks => Math.abs(ticks) < 6);
const inCell = ({d, triplet, needs}: Cell): Duration[] => d.map(ticks => ({d: ticks, triplet, needs}));
const beatStarts = (m: Meter) => m.beats.map((_, i) => sum(m.beats.slice(0, i)));
const inTurn = (beats: Beat[]) => beats.map(b => `${b.dur}${b.rest ? 'r' : ''}`).join();
const soundingAt = (events: Event[], t: number) => events.find(e => e.t <= t && t < e.t + e.dur)?.notes ?? [];

/** Chosen rhythms that cannot be written in this time signature, such as triplets in 6/8. */
export function misfits(techniques: Technique[], meterName: string): Rhythm[] {
  const {beats, pairs} = METERS[meterName];
  const cells = [...beats, ...(pairs.length ? [24] : [])].flatMap(size => CELLS[size]);
  const isPossible = (rhythm: Rhythm) => {
    if (rhythm === 'ties' || (rhythm === 'dottedQuarters' && beats.includes(18))) return true;
    return cells.some(c => c.needs?.every(n => n === rhythm));
  };
  return (Object.keys(RHYTHMS) as Rhythm[]).filter(r => techniques.includes(r) && !isPossible(r));
}

type Style = Accompaniment | 'line' | 'block';

/** Left-hand styles that need no chord tones above the bass. */
const PLAIN: Style[] = ['held', 'two', 'line'];

const ATTEMPTS = 40;
/** Tries that make room for each technique. They come last, so a seed that never needed them keeps its piece. */
const INSISTENT = 20;

/** Keeps the first piece that uses every chosen technique, or else the one that uses the most. */
export function generate(settings: Settings): Piece {
  const random = new Random(settings.seed);
  const key = KEYS[settings.key];
  const meter = METERS[settings.meter];
  const {instrument = 'piano'} = settings;
  const isPiano = instrument === 'piano';
  const base = LEVELS[instrument][settings.grade];
  const {neck = base.neck} = settings;
  const moves = instrument === 'voice' ? 0 : settings.moves ?? base.moves;
  const chosen = playable(settings.techniques ?? base.techniques, instrument);
  const impossible = misfits(chosen, settings.meter);
  const inMelody = (t: Technique) => !(t in ACCOMPANIMENTS) && !(t in THUMB) && !impossible.includes(t as Rhythm);
  const isStandard = chosen.length === base.techniques.length && chosen.every(t => base.techniques.includes(t));
  const wanted = chosen.filter(inMelody);
  // All of a level's techniques at once make a piece much harder than the level. A player's own mix keeps them all.
  while (isStandard && wanted.length > Math.max(settings.grade - 1, 1)) {
    wanted.splice(wanted.indexOf(random.pick(wanted)), 1);
  }
  const techniques = chosen.filter(t => !inMelody(t) || wanted.includes(t));
  const reach = isPiano ? settings.reach ?? base.reach : base.reach;
  const texture = isPiano ? settings.texture ?? 'patterns' : 'patterns';
  const twoChordBars = texture === 'chords' ? Math.max(base.twoChordBars + 0.2, 0.5) : base.twoChordBars;
  const quickBeats = isStandard ? Math.max(settings.grade - 2, 1) * (settings.bars / 8) : Infinity;
  const grade = {...base, techniques, moves, reach, neck, texture, twoChordBars, quickBeats};

  let best: Composer | undefined;
  for (let i = 0; i < ATTEMPTS + INSISTENT; i++) {
    const composer = new Composer(random, key, meter, settings.grade, grade, instrument, i >= ATTEMPTS);
    composer.compose(settings.bars);
    const gain = best ? best.flaws() - composer.flaws() || composer.used.size - best.used.size : 1;
    if (gain > 0) best = composer;
    if (!best!.flaws() && wanted.every(t => best!.used.has(t))) break;
  }
  const {bars, used} = best!;
  const missing: Technique[] = wanted.filter(t => !used.has(t));
  if (techniques.includes('bass')) {
    best!.addBass();
    if (!bars.some(b => b.left.some(e => e.notes.length))) missing.push('bass');
  }
  return {instrument, key, meter, bars, missing};
}

/** Seconds, sevenths and ninths. Between the hands they sound like a wrong note. */
const isHarsh = (a: number, b: number) => [1, 2, 10, 11].includes(Math.abs(a - b) % 12);

type Voice = 'main' | 'bass';
interface Composition extends Grade {
  texture: Texture;
  /** Most beats in the tune that may hold notes shorter than an eighth. */
  quickBeats: number;
}

class Composer {
  private readonly starts: number[];
  private readonly length: number;
  readonly bars: Bar[] = [];
  /** Techniques that made it into the piece. */
  readonly used = new Set<Technique>();
  /** Last bar of each phrase. */
  private readonly endings = new Map<number, Ending>();
  /** The hand with the tune in each bar, when the hands take turns. */
  private readonly turns: ('left' | 'right')[] = [];
  private readonly tunes = new Set<string>();
  /** Bach-style bars where the left hand echoes the bar before. */
  private readonly answers = new Set<number>();
  private readonly answerRate: number;
  private readonly rhythms: Record<Voice, string[]> = {main: [], bass: []};
  private root: number | undefined;
  /** Beats so far with notes shorter than an eighth. */
  private quick = 0;
  private readonly rightHome: Position;
  private leftHome: Position;
  private readonly left: Style[];
  private readonly leftReach: number;
  /** The left hand plays whole chords, so it needs positions that hold them. */
  private readonly isFull: boolean;
  /** A wide hand that moves every bar goes wherever the bass line leads. Otherwise it keeps to set positions. */
  private readonly leftRoams: boolean;
  /** Where each melody stopped, so the next phrase can carry on from there. */
  private readonly last: Partial<Record<Voice, {step: number; onset: Onset}>> = {};
  private voicing: number[] = [];
  private chordBeats: {beats: Beat[]; chordCount: number} | null = null;
  private bass = 0;
  private readonly random: Random;
  private readonly key: Key;
  private readonly meter: Meter;
  private readonly level: number;
  private readonly grade: Composition;
  private readonly isPiano: boolean;
  private readonly isGuitar: boolean;
  /** Puts in a chosen technique that is still missing wherever it fits. */
  private readonly insists: boolean;

  constructor(
    random: Random, key: Key, meter: Meter, level: number, grade: Composition, instrument: Instrument,
    insists: boolean,
  ) {
    this.random = random;
    this.key = key;
    this.meter = meter;
    this.level = level;
    this.grade = grade;
    this.isPiano = instrument === 'piano';
    this.isGuitar = instrument === 'guitar';
    this.insists = insists;
    this.starts = beatStarts(meter);
    // In 6/8 and its relatives, the beat itself is a dotted quarter.
    if (meter.beats.includes(18)) this.used.add('dottedQuarters');
    this.length = barLength(meter);
    const ticked = grade.techniques.filter(t => t in ACCOMPANIMENTS) as Accompaniment[];
    const styles: Record<Texture, Style[]> = {patterns: ticked, line: ['line'], chords: ['block']};
    this.left = styles[grade.texture];
    this.isFull = this.left.some(s => !PLAIN.includes(s));
    const needsOctave = this.left.includes('octaves') || this.left.includes('block');
    this.leftReach = needsOctave ? OCTAVE + 1 : grade.reach;
    this.leftRoams = grade.texture === 'patterns' && ticked.length > 0 && this.leftReach > 5 && grade.moves === 1;
    const lowest = grade.moves ? 29 : 28;
    this.rightHome = this.isGuitar ? this.neckPosition(random.pick(this.neck()))
      : instrument === 'voice' ? this.home(this.sungBases(), grade.reach)
      : this.home(this.has('threes') ? this.fullBases(lowest) : this.tonicBases(lowest), grade.reach);
    const startsOnTonic = this.isFull && grade.texture === 'patterns';
    const leftStart = startsOnTonic ? this.fullBases(22 - this.leftReach, [0]) : this.leftBases();
    this.leftHome = this.home(leftStart, this.leftReach);
    this.bass = this.leftHome[0];
    this.answerRate = random.chance(0.3) ? 0.25 : 0;
  }

  compose(count: number) {
    const {random} = this;
    this.plan(count);
    let first = 0;
    let style: Style | undefined;
    for (const [last] of this.endings) {
      if (!style || random.chance(0.6)) {
        const fresh = this.left.filter(s => s !== style);
        style = fresh.length ? random.pick(fresh) : style;
      }
      this.phrase(first, last, style, last === count - 1);
      first = last + 1;
    }
    if (this.key.minor) this.smoothMinorSixths();
    if (this.has('ties')) this.tieAcrossBars();
    if (this.leftRoams) this.trackLeftPositions();
    if (this.hasChromaticNote()) this.used.add('chromatic');
  }

  /** Decides where phrases end and when the hands swap. */
  private plan(count: number) {
    const {random, endings, turns} = this;
    const kinds = (Object.keys(ENDINGS) as Ending[]).filter(e => e !== 'deceptive' || this.grade.roots.includes(5));
    for (let left = count; left;) {
      const lengths = Object.keys(PHRASES).map(Number).filter(n => n === left || n <= left - 2);
      left -= random.pick(lengths, n => PHRASES[n]);
      endings.set(count - left - 1, left ? random.pick(kinds, e => ENDINGS[e]) : 'full');
    }
    let hand = random.pick(['left', 'right'] as const);
    while (turns.length < count) {
      const run = random.pick(this.level ? [1, 2, 2, 3, 4] : [2, 2, 3, 4]);
      turns.push(...Array<'left' | 'right'>(run).fill(hand));
      hand = hand === 'left' ? 'right' : 'left';
    }
  }

  /** The music comes to rest in this bar. */
  private isStop(bar: number): boolean {
    return (this.endings.get(bar) ?? 'open') !== 'open';
  }

  private has(technique: Technique): boolean {
    return this.grade.techniques.includes(technique);
  }

  /** Minor keys raise their sixth and seventh notes at every level, so those do not count. */
  private hasChromaticNote(): boolean {
    const notes = this.bars.flatMap(b => [...b.right, ...b.left]).flatMap(e => e.notes);
    return notes.some(n => n.alt && !(this.key.minor && n.alt === 1 && degreeOf(this.key, n.step) >= 5));
  }

  /** Beginners start exactly on the key note. */
  private home(bases: number[], reach: number): Position {
    const base = this.level === 0 ? bases.find(b => degreeOf(this.key, b) === 0) ?? bases[0] : this.random.pick(bases);
    return [base, base + reach - 1];
  }

  /** Lowest notes of the five-finger positions that reach the key note. */
  private tonicBases(lowest: number): number[] {
    return steps([lowest, lowest + 6]).filter(base => (this.key.letter - base + 70) % 7 < 5);
  }

  /** Lowest notes of the ranges that hold the key note and that most voices reach, in one octave or another. */
  private sungBases(): number[] {
    const {key, grade: {reach}} = this;
    return steps([28, 39 - reach]).filter(low => steps([low, low + reach - 1]).some(s => degreeOf(key, s) === 0));
  }

  /** Positions with a main chord root under the lowest finger, so whole chords fit under the hand. */
  private fullBases(lowest: number, roots = this.grade.moves ? [0, 3, 4] : [0]): number[] {
    return this.tonicBases(lowest).filter(b => roots.includes(degreeOf(this.key, b)));
  }

  private leftBases(): number[] {
    // Full chords turn muddy below these notes.
    if (this.grade.texture === 'chords') return steps([17, 20]);
    return this.isFull ? this.fullBases(22 - this.leftReach) : this.tonicBases(22 - this.leftReach);
  }

  /** Positions on the neck that the player wants to use. */
  private neck(): number[] {
    return NECK.filter(fret => fret <= (this.grade.neck ?? 1));
  }

  /** A melody range under the hand at a fret. It holds the key note and stays near the range before it. */
  private neckPosition(fret: number, from?: Position): Position {
    const {key, level, grade} = this;
    const pitch = (step: number) => semitone(key, {step, alt: 0});
    // Beginners stay on the top three strings. A bass part needs the lower strings free.
    const floor = level === 0 || this.has('bass') ? 32 : 23;
    const range = steps([floor, 48]).filter(s => {
      return pitch(s) >= STRINGS[0] + fret - 1 && pitch(s) <= STRINGS.at(-1)! + fret + 3;
    });
    const reach = Math.min(grade.reach, range.length);
    const bases = range.slice(0, range.length - reach + 1).filter(base => {
      return steps([base, base + reach - 1]).some(s => degreeOf(key, s) === 0);
    });
    const base = this.random.pick(bases, b => (from ? Math.exp(-Math.abs(b - from[0]) / 2) : 1));
    return [base, base + reach - 1, fret];
  }

  private phrase(first: number, last: number, style: Style | undefined, isLast: boolean) {
    const {random} = this;
    const length = last - first + 1;
    const chords = this.realise(this.harmony(first, last), this.endings.get(last)!);
    const onsets: Onset[] = [];
    const isLine = this.grade.texture === 'line';
    const leftHomes: Position[] = [];
    const peak = 0.15 + random.next() * 0.7;
    const direction = random.chance(0.7) ? 1 : -1;
    /** The bar that starts with a tied note */
    const tied = this.insists && this.has('ties') ? random.pick(steps([first + 1, last])) : -1;
    for (let bar = first; bar <= last; bar++) {
      const inPhrase = bar - first;
      const isEnd = isLast && bar === last;
      const alternating = this.isPiano && !this.left.length;
      const hand = alternating ? this.turns[bar] : 'right';
      const position = hand === 'left' ? this.leftHome : this.rightPosition(bar, bar === tied);
      const answers = isLine && this.canAnswer(bar);
      if (answers) this.answers.add(bar);
      const rhythm = this.fresh('main', bar === first, () => {
        if (answers) return this.calmRhythm(chords[inPhrase]);
        return this.isStop(bar) ? this.cadenceRhythm(isEnd) : this.rhythm(chords[inPhrase].length > 1);
      });
      for (const beat of rhythm) beat.needs?.forEach(n => this.used.add(n));
      this.quick += this.quickIn(rhythm);

      this.moveLeft(bar, chords[inPhrase][0]);
      const pattern = isEnd ? this.closing() : style;
      leftHomes.push(this.leftHome);
      const left = alternating || isLine || !pattern || !this.isPiano ? []
        : pattern === 'block' ? this.block(chords[inPhrase], bar === 0, isEnd)
        : this.accompany(chords[inPhrase], pattern, bar === 0 || isEnd);
      this.bars.push({chords: chords[inPhrase], right: [], left});
      if (alternating && random.chance(this.grade.joins ?? 0)) this.join(bar, hand === 'left' ? 'right' : 'left');

      rhythm.forEach((beat, n) => {
        if (beat.rest) return;
        const isFinalNote = isEnd && !rhythm.slice(n + 1).some(b => !b.rest);
        const x = (inPhrase + beat.t / this.length) / length;
        const height = 1 - 2 * Math.abs(x - peak) / Math.max(peak, 1 - peak);
        onsets.push({
          bar,
          t: beat.t,
          dur: beat.dur,
          triplet: beat.triplet,
          chord: this.chordAt(chords[inPhrase], beat.t),
          position,
          hand,
          beforeRest: rhythm[n + 1]?.rest ?? false,
          only: isFinalNote ? step => degreeOf(this.key, step) === 0 : undefined,
          favourTonic: bar === last && this.endings.get(bar) === 'full',
          isTied: bar === tied && n === 0,
          isSingle: (bar === tied && n === 0) || (bar === tied - 1 && n === rhythm.length - 1),
          centre: (position[0] + position[1]) / 2 + direction * height * (position[1] - position[0]) / 3,
        });
      });
      this.bars[bar][hand] = rhythm.map(b => ({
        t: b.t, dur: b.dur, notes: [], position, ...(b.triplet && {triplet: true}),
      }));
    }
    this.melody(onsets, 'main');
    if (isLine) this.counterpoint(first, last, leftHomes, isLast);
  }

  private quickIn(notes: {t: number; dur: number}[]): number {
    return new Set(notes.filter(n => n.dur < 6).map(n => this.starts.findLast(s => s <= n.t))).size;
  }

  /** The hand without the tune holds one note of the chord. */
  private join(bar: number, hand: 'left' | 'right') {
    const position = hand === 'left' ? this.leftHome : this.rightHome;
    const [chord] = this.bars[bar].chords;
    const step = this.random.pick(steps(position), s => [3, 1, 1, 0][chord.tones.indexOf(degreeOf(this.key, s))] ?? 0);
    this.bars[bar][hand] = [{t: 0, dur: this.length, notes: [noteIn(this.key, chord, step)], position}];
  }

  /** Places an echo so that most of it is under the hand and its chord notes stay on chord notes. */
  private fitEcho(events: Event[], from: Chord[], to: Chord[], [lo, hi]: Position) {
    const {key} = this;
    const tune = events.filter(e => e.notes.length);
    const heard = tune.map(e => e.notes.at(-1)!.step);
    const shifts = steps([lo - Math.max(...heard), hi - Math.min(...heard)]);
    const scores = shifts.map(shift => tune.filter(({t, notes}, i) => {
      const step = heard[i] + shift;
      const isSafe = !isTone(key, this.chordAt(from, t), notes.at(-1)!.step) || isTone(key, this.chordAt(to, t), step);
      return isSafe && step >= lo && step <= hi;
    }).length);
    const shift = this.random.pick(shifts.filter((_, i) => scores[i] === Math.max(...scores)));
    return events.map(e => (e.notes.length ? e.notes.at(-1)!.step + shift : undefined));
  }

  /** The bar before has enough notes to echo. Echoes stay rare, so that a player cannot expect one. */
  private canAnswer(bar: number): boolean {
    if (!bar || this.isStop(bar) || this.isStop(bar - 1) || this.bars[bar - 1].right.length < 3) return false;
    return this.answers.size < (bar + 1) / 16 && this.random.chance(this.answerRate);
  }

  /** A second melody for the left hand. It moves while the right hand holds, and now and then echoes it. */
  private counterpoint(first: number, last: number, homes: Position[], isLast: boolean) {
    const onsets: Onset[] = [];
    for (let bar = first; bar <= last; bar++) {
      const {right, chords} = this.bars[bar];
      const position = homes[bar - first];
      const isEnd = isLast && bar === last;
      const call = this.answers.has(bar) ? this.bars[bar - 1] : undefined;
      const echoes = call && this.fitEcho(call.right, call.chords, chords, position);
      const rhythm = call ? call.right.map(({t, dur, notes, triplet}) => ({t, dur, rest: !notes.length, triplet}))
        : isEnd ? this.layOut([{d: this.length}])
        : bar === 0 && this.random.chance(0.5) ? this.layOut(this.chordLengths(chords))
        : this.fresh('bass', bar === first, () => this.answerRhythm(right));
      this.bars[bar].left = rhythm.map(b => ({
        t: b.t, dur: b.dur, notes: [], position, ...(b.triplet && {triplet: true}),
      }));
      rhythm.forEach((beat, n) => {
        if (beat.rest) return;
        onsets.push({
          ...beat,
          bar,
          position,
          chord: this.chordAt(chords, beat.t),
          hand: 'left',
          beforeRest: rhythm[n + 1]?.rest ?? false,
          only: isEnd ? step => degreeOf(this.key, step) === 0 : undefined,
          favourTonic: false,
          needsRoot: (bar === 0 && n === 0) || (isLast && bar === last - 1 && n === rhythm.length - 1),
          echo: echoes?.[n],
        });
      });
    }
    this.melody(onsets, 'bass');
  }

  private chordLengths(chords: Chord[]): {d: number}[] {
    const cut = this.starts[this.meter.split];
    return chords.length > 1 ? [{d: cut}, {d: this.length - cut}] : [{d: this.length}];
  }

  private answerRhythm(right: Event[]): Beat[] {
    return this.layOut(this.meter.beats.flatMap((beat, i) => {
      const start = this.starts[i];
      const isBusy = right.filter(e => e.notes.length && e.t >= start && e.t < start + beat).length > 1;
      const runs = this.random.chance(isBusy ? this.level / 16 : 0.4 + this.level * 0.05);
      if (!runs) return [{d: beat}];
      return Array.from({length: beat / 6}, () => ({d: 6}));
    }));
  }

  private chordAt(chords: Chord[], t: number): Chord {
    return t < this.starts[this.meter.split] ? chords[0] : chords.at(-1)!;
  }

  /** Chord roots for each bar of a phrase. */
  private harmony(first: number, last: number): number[][] {
    const {random, grade, meter} = this;
    const ending = this.endings.get(last)!;
    const walk = (from: number) => {
      const options = grade.roots.filter(r => NEXT[from][r]);
      return random.pick(options, r => NEXT[from][r]);
    };
    for (;;) {
      const bars: number[][] = [];
      const opening = random.chance(0.75) ? 0 : random.pick(grade.roots.filter(r => r > 2));
      let current = this.root;
      const step = () => (current = current === undefined ? opening : walk(current));
      for (let bar = first; bar < last || (bar === last && ending === 'open'); bar++) {
        const two = meter.split > 0 && random.chance(grade.twoChordBars);
        bars.push(two ? [step(), step()] : [step()]);
      }
      const approach = current!;
      const isReady = {
        open: true,
        half: approach !== 4,
        deceptive: approach === 4,
        full: approach === 4 || (approach === 3 && random.chance(0.25)),
      }[ending];
      if (!isReady) continue;
      if (ending !== 'open') bars.push([{full: 0, half: 4, deceptive: 5}[ending]]);
      this.root = bars.at(-1)!.at(-1)!;
      return bars;
    }
  }

  private realise(roots: number[][], ending: Ending): Chord[][] {
    const {random, key, grade} = this;
    const flat = roots.flat();
    let index = -1;
    return roots.map((bar, b) => bar.map(root => {
      index++;
      const next = flat[index + 1];
      const isHalfCadence = b === roots.length - 1 && ending === 'half';
      // A still five-finger hand reaches only two notes of a plain dominant. The seventh adds a third.
      const needsSeventh = this.isFull && !grade.moves && this.leftReach === 5;
      if (root === 4) {
        return dominantOf(key, 0, needsSeventh || (!isHalfCadence && random.chance(grade.seventh)));
      }
      // The second chord of a minor key is diminished, so nothing can act as its dominant.
      const canBorrow = index > 0 && next > 0 && next !== root && next !== 2 && !(key.minor && next === 1);
      const borrows = canBorrow && this.has('chromatic') && random.chance(this.insists ? 0.7 : grade.chromatic || 0.5);
      if (borrows) return dominantOf(key, next, true);
      return triad(root);
    }));
  }

  private rhythm(twoChords: boolean, cells = CELLS, startsWithNote = true): Beat[] {
    const {beats, pairs, split} = this.meter;
    const durations: Duration[] = [];
    let quick = 0;
    for (let i = 0; i < beats.length;) {
      const crossesChord = twoChords && i + 1 === split;
      const pair = pairs.includes(i) && !crossesChord && this.random.chance(this.level < 2 ? 0.3 : 0.4);
      const cell = this.cell(pair ? 24 : beats[i], startsWithNote && i === 0, cells, quick);
      if (isQuick(cell)) quick++;
      durations.push(...inCell(cell));
      i += pair ? 2 : 1;
    }
    return this.layOut(durations);
  }

  private cell(size: number, startsWithNote: boolean, cells = CELLS, quick = 0): Cell {
    const hasRoom = cells !== CELLS || this.quick + quick < this.grade.quickBeats;
    const options = cells[size].filter(c => {
      if (isQuick(c) && !hasRoom) return false;
      return (c.from ?? 0) <= this.level && (c.needs ?? []).every(n => this.has(n)) && !(startsWithNote && c.d[0] < 0);
    });
    return this.random.pick(options, c => {
      const isNew = cells === CELLS && c.needs?.some(n => !this.used.has(n));
      const demand = c.needs ? 0.2 + this.level * 0.07 : 1;
      return c.weight * c.d.length ** (this.level / 10) * demand * (isNew ? this.insists ? 12 : 3 : 1);
    });
  }

  /** A rhythm the piece has not used yet. When there is none, the one from longest ago. */
  private fresh(voice: Voice, isOpening: boolean, draw: () => Beat[]): Beat[] {
    const used = this.rhythms[voice];
    const cut = this.starts[this.meter.split] || this.length;
    const signs = (beats: Beat[]) => {
      const start = beats.filter(b => b.t < cut);
      // One or two long notes are not a pattern that a player can recognise.
      return [
        ...(beats.filter(b => !b.rest).length > 2 ? [inTurn(beats)] : []),
        ...((isOpening && start.length > 1) || start.some(b => b.dur < 6) ? [`start ${inTurn(start)}`] : []),
      ];
    };
    const age = (beats: Beat[]) => Math.max(...signs(beats).map(s => used.lastIndexOf(s)), -1);
    let best = draw();
    for (let i = 0; i < 40 && age(best) >= 0; i++) {
      const other = draw();
      if (age(other) < age(best)) best = other;
    }
    used.push(...signs(best));
    return best;
  }

  /** Leaves room for the other hand. */
  private calmRhythm(chords: Chord[]): Beat[] {
    return this.layOut(this.random.chance(0.4) ? this.chordLengths(chords) : this.meter.beats.map(d => ({d})));
  }

  /** A long note, with a rest, a few notes that lead on, or a few notes before it. */
  private cadenceRhythm(isEnd: boolean): Beat[] {
    const {random} = this;
    const {beats, split} = this.meter;
    if (beats.length === 1 || (isEnd && random.chance(0.4))) return this.layOut([{d: this.length}]);
    const cells = (part: number[]) => {
      let quick = 0;
      return part.flatMap(b => {
        const cell = this.cell(b, true, CELLS, quick);
        if (isQuick(cell)) quick++;
        return inCell(cell);
      });
    };
    if (random.chance(0.35)) {
      const lead = random.pick(steps([1, Math.floor(beats.length / 2)]));
      return this.layOut([...cells(beats.slice(0, lead)), {d: sum(beats.slice(lead))}]);
    }
    const cut = random.pick(steps([split, beats.length - 1]));
    const long = {d: sum(beats.slice(0, cut))};
    const tail = beats.slice(cut);
    return this.layOut(isEnd || random.chance(0.5) ? [long, {d: -sum(tail)}] : [long, ...cells(tail)]);
  }

  private layOut(durations: Duration[]): Beat[] {
    let t = 0;
    return durations.map(({d, triplet, needs}) => {
      const beat = {t, dur: Math.abs(d), rest: d < 0, triplet, needs};
      t += beat.dur;
      return beat;
    });
  }

  private rightPosition(bar: number, isTied: boolean): Position {
    const {moves, reach, jump} = this.grade;
    if (!moves) return this.rightHome;
    const current = this.bars.findLast(b => b.right.length)?.right[0].position ?? this.rightHome;
    const reachesStop = steps([bar, bar + moves - 1]).some(b => this.isStop(b));
    const hasTonic = ([lo, hi]: Position) => steps([lo, hi]).some(s => degreeOf(this.key, s) === 0);
    // The hand may have missed its turn to move while the other hand had the tune.
    const isLost = this.endings.get(bar) === 'full' && !hasTonic(current);
    const stays = bar % moves || (isTied && (!reachesStop || hasTonic(current)));
    if (bar === 0 || (stays && !isLost)) return current;
    if (this.isGuitar) {
      // A tie over the bar line needs a hand that stays.
      if (moves === 1 && this.has('ties') && this.random.chance(0.25)) return current;
      const others = this.neck().filter(fret => fret !== current[2]);
      return this.neckPosition(others.length ? this.random.pick(others) : current[2]!, current);
    }
    const options = steps([29, 32 + Math.max(this.level, 3)]).filter(base => {
      const distance = Math.abs(base - current[0]);
      return distance > 0 && distance <= jump && (!reachesStop || hasTonic([base, base + reach - 1]));
    });
    // A small move from the top of the range can miss every place with the key note.
    if (!options.length) return current;
    const base = this.random.pick(options);
    return [base, base + reach - 1];
  }

  private moveLeft(bar: number, chord: Chord) {
    const {moves} = this.grade;
    if (!moves || this.isGuitar || this.leftRoams || bar === 0) return;
    // Two hands that move at once are too much below Grade 5, so the left hand waits half a turn.
    const isEasy = this.level < 5;
    if (isEasy ? bar < moves || bar % moves !== moves >> 1 : bar % moves) return;
    const options = this.leftBases().filter(base => {
      const distance = Math.abs(base - this.leftHome[0]);
      return distance > 0 && (!isEasy || distance <= 3);
    });
    if (!options.length) return;
    const base = this.random.pick(options, o => {
      const tones = steps([o, o + this.leftReach - 1]).filter(s => isTone(this.key, chord, s)).length;
      return Math.exp(-Math.abs(o - this.leftHome[0]) / 2) * (tones > 2 ? 1 : 0.1);
    });
    this.leftHome = [base, base + this.leftReach - 1];
  }

  private closing(): Style {
    if (this.grade.texture === 'chords') return 'block';
    const playsChords = (['dyad', 'oompah', 'octaves', 'triads'] as const).some(s => this.left.includes(s));
    return playsChords ? 'dyad' : 'held';
  }

  private accompany(chords: Chord[], style: Style, needsRoot: boolean): Event[] {
    const {beats, split} = this.meter;
    if (chords.length === 1) return this.pattern(chords[0], style, 0, beats.length, needsRoot);
    return [
      ...this.pattern(chords[0], style, 0, split, needsRoot),
      ...this.pattern(chords[1], style, split, beats.length, needsRoot),
    ];
  }

  /** Left-hand notes for one chord, over beats [from, to). */
  private pattern(chord: Chord, style: Style, from: number, to: number, needsRoot: boolean): Event[] {
    const {key, starts} = this;
    const bass = this.chooseBass(chord, style, needsRoot);
    const reach: Position = this.leftRoams ? [bass + 1, Math.min(bass + OCTAVE, 28)] : this.leftHome;
    const others = steps(reach).filter(s => s !== bass && isTone(key, chord, s));
    const reachable = others.filter(s => s > bass);
    // A seventh sounds bare in a pair without the third, and rubs against the root over a bass on the fifth.
    const role = chord.tones.indexOf(degreeOf(key, bass));
    const plain = reachable.filter(s => chord.tones.indexOf(degreeOf(key, s)) !== 3);
    const isRough = role === 2 || (style === 'dyad' && role !== 1);
    const higher = isRough ? plain : reachable;
    // Close thirds sound muddy low on the keyboard.
    const open = higher.filter(s => bass >= 19 || s - bass >= 4);
    const needed = style === 'dyad' ? 1 : 2;
    const upper = open.length >= needed ? open : higher.length ? higher : [bass];
    const above = (i: number) => upper[Math.min(i, upper.length - 1)];
    const beats = this.meter.beats.slice(from, to);
    const total = sum(beats);
    const out: Event[] = [];
    let t = starts[from];
    const play = (dur: number, ...played: number[]) => {
      const notes = [...new Set(played)].sort((a, b) => a - b).map(s => noteIn(key, chord, s));
      out.push({t, dur, notes, position: this.leftHome});
      t += dur;
    };

    switch (style) {
      case 'held':
        play(total, bass);
        break;
      case 'two': {
        const half = sum(beats.slice(0, Math.ceil(beats.length / 2)));
        play(half, bass);
        if (total > half) play(total - half, this.random.pick(others));
        break;
      }
      case 'dyad':
        play(total, bass, this.random.pick(upper));
        break;
      case 'triads':
        beats.forEach(beat => play(beat, bass, above(0), above(1)));
        break;
      case 'oompah':
      case 'octaves':
        beats.forEach((beat, i) => {
          const low = style === 'octaves' && bass + OCTAVE <= reach[1] ? [bass, bass + OCTAVE] : [bass];
          if (beat === 18) {
            play(12, ...low);
            play(6, above(0), above(1));
          } else if (beats.length === 1) {
            play(6, ...low);
            play(6, above(0), above(1));
          } else if (i % (beats.length === 3 ? 3 : 2) === 0) {
            play(beat, ...low);
          } else {
            play(beat, above(0), above(1));
          }
        });
        break;
      case 'alberti':
        beats.forEach((beat, i) => {
          const middle = upper.length > 1 ? above(0) : bass;
          if (beat === 18) [bass, above(0), above(1)].forEach(s => play(6, s));
          else (i % 2 ? [middle, above(1)] : [bass, above(1)]).forEach(s => play(6, s));
        });
        break;
      case 'broken': {
        const wave = [bass, above(0), above(1), above(2), above(1), above(0)];
        for (let i = 0; i < total / 6; i++) play(6, wave[i % wave.length]);
        break;
      }
    }
    return out;
  }

  /** Whole chords with pauses between them. */
  private block(chords: Chord[], isStart: boolean, isEnd: boolean): Event[] {
    const beats = isEnd ? this.layOut(this.chordLengths(chords)) : this.chordRhythm(chords, isStart);
    let previous: Chord | undefined;
    return beats.map(({t, dur, rest}) => {
      const chord = this.chordAt(chords, t);
      const changesShape = this.level >= 4 && dur >= 6 && this.random.chance(this.level / 12);
      if (!rest && (chord !== previous || changesShape)) {
        this.voicing = this.chordShape(chord, isStart || isEnd, chord === previous);
        previous = chord;
      }
      const notes = rest ? [] : this.voicing.map(s => noteIn(this.key, chord, s));
      return {t, dur, notes, position: this.leftHome};
    });
  }

  /** Keeps a rhythm for a few bars so that it sounds like a pattern. */
  private chordRhythm(chords: Chord[], isStart: boolean): Beat[] {
    const isLong = this.random.chance(this.level < 2 ? 0.4 : 0.15);
    if (isLong) return this.layOut(this.chordLengths(chords));
    const kept = this.chordBeats;
    if (kept?.chordCount === chords.length && this.random.chance(0.4)) return kept.beats;
    for (;;) {
      const beats = this.rhythm(chords.length > 1, CHORD_CELLS, isStart || this.level < 5);
      const heard = new Set(beats.filter(b => !b.rest).map(b => this.chordAt(chords, b.t)));
      if (heard.size < chords.length) continue;
      this.chordBeats = {beats, chordCount: chords.length};
      return beats;
    }
  }

  /** Picks the notes of a chord, close to the chord before it. Advanced players with a wide hand get four notes. */
  private chordShape(chord: Chord, needsRoot: boolean, mustChange: boolean): number[] {
    const {key, leftHome, voicing} = this;
    const [root, third] = chord.tones;
    const isWide = this.grade.reach > 6;
    const tones = steps(leftHome).filter(s => isTone(key, chord, s));
    const sizes = isWide && this.level >= 7 ? [3, 4] : [3];
    const shapes = sizes.flatMap(size => subsets(tones, size)).filter(shape => {
      const degrees = new Set(shape.map(s => degreeOf(key, s)));
      const isNew = !mustChange || shape.join() !== voicing.join();
      const fits = shape.at(-1)! - shape[0] <= (isWide ? OCTAVE : 5);
      return isNew && fits && degrees.size >= 3 && degrees.has(root) && degrees.has(third);
    });
    if (!shapes.length) return voicing;
    return this.random.pick(shapes, shape => {
      const travel = voicing.length > 2 ? Math.abs(sum(shape) / shape.length - sum(voicing) / voicing.length) : 0;
      const isRootPosition = degreeOf(key, shape[0]) === root;
      const isMuddy = shape[0] < 18 && shape[1] - shape[0] < 4;
      return Math.exp(-travel * 1.5) * (needsRoot && !isRootPosition ? 0.01 : 1) * (isMuddy ? 0.3 : 1);
    });
  }

  private chooseBass(chord: Chord, style: Style, needsRoot: boolean): number {
    const {key, bass: previous, leftHome, leftRoams} = this;
    const range: Position = !leftRoams ? leftHome : [this.level >= 6 ? 14 : 16, 22];
    const options = steps(range).filter(s => isTone(key, chord, s));
    const thick = style === 'triads' || style === 'dyad';
    const before = this.bars.at(-1)?.left.findLast(e => e.notes.length);
    const isMoved = before && before.position[0] !== leftHome[0];
    this.bass = this.random.pick(options, step => {
      const role = chord.tones.indexOf(degreeOf(key, step));
      let weight = [6, needsRoot ? 0.001 : 1.5, leftRoams ? 0.0001 : 0.1, 0.0001][role];
      weight *= Math.exp(-Math.abs(step - previous) / 3);
      if (this.level < 5 && isMoved && before.notes.every(n => Math.abs(n.step - step) > 4)) weight *= 1e-3;
      if (thick && step < 18) weight *= 0.2;
      if (!leftRoams && !PLAIN.includes(style)) {
        const above = steps([step + 1, range[1]]).filter(s => isTone(key, chord, s)).length;
        weight *= [0.0002, 0.4, 1][Math.min(above, 2)];
        if (style === 'octaves' && step + OCTAVE <= range[1]) weight *= 8;
      }
      return weight;
    });
    return this.bass;
  }

  /**
   * Draws a melody in proportion to how good every note-to-note move is.
   * Looking backward from the end first means the line can always reach its cadence.
   */
  private melody(onsets: Onset[], voice: Voice) {
    const last = this.last[voice];
    const line = last ? [last.onset, ...onsets] : onsets;
    const choices = line.map((o, i) => {
      if (i === 0 && last) return [last.step];
      return steps(o.position).filter(s => (o.only?.(s) ?? true) && this.canPlay([noteIn(this.key, o.chord, s)], o));
    });
    const fit = line.map((o, i) => choices[i].map(s => (i === 0 && last ? 1 : this.fit(o, s))));
    const move = (i: number, a: number, b: number) =>
      fit[i + 1][b] * this.move(line[i], choices[i][a], line[i + 1], choices[i + 1][b]);

    const future: number[][] = line.map((_, i) => choices[i].map(() => 1));
    for (let i = line.length - 2; i >= 0; i--) {
      future[i] = choices[i].map((_, a) => sum(choices[i + 1].map((_, b) => move(i, a, b) * future[i + 1][b])));
      const top = Math.max(...future[i]);
      future[i] = future[i].map(f => f / top);
    }

    const draw = () => {
      const path: number[] = [];
      for (let i = 0; i < line.length; i++) {
        const indexes = choices[i].map((_, n) => n);
        path.push(this.random.pick(indexes, b => {
          const reach = i === 0 ? fit[0][b] : move(i - 1, path[i - 1], b);
          const before = path.slice(-4).map((p, n, all) => choices[i - all.length + n][p]);
          return reach * future[i][b] * this.shape(before, choices[i][b]);
        }));
      }
      return path;
    };
    const fresh = [...line.keys()].slice(last ? 1 : 0);
    const bars = [...new Set(fresh.map(i => line[i].bar))].map(bar => fresh.filter(i => line[i].bar === bar));
    // The same rhythm and the same ups and downs sound like a repeat, even from other notes.
    const tunesIn = (path: number[]) => bars.filter(b => b.length > 2 && line[b[0]].echo === undefined).map(bar => {
      const heights = bar.map(i => choices[i][path[i]]);
      return bar.map((i, n) => `${line[i].t}:${line[i].dur}:${Math.sign(heights[n] - heights[n - 1] || 0)}`).join();
    });
    const copies = (path: number[]) => {
      const tunes = tunesIn(path);
      return tunes.filter((tune, i) => this.tunes.has(tune) || tunes.indexOf(tune) < i).length;
    };
    let path = draw();
    for (let i = 0; i < 20 && copies(path); i++) {
      const other = draw();
      if (copies(other) < copies(path)) path = other;
    }
    for (const tune of tunesIn(path)) this.tunes.add(tune);
    path.forEach((p, i) => {
      if (i === 0 && last) return;
      const onset = line[i];
      const event = this.bars[onset.bar][onset.hand].find(e => e.t === onset.t)!;
      event.notes = this.thicken(onset, choices[i][p]);
    });
    this.last[voice] = {step: choices.at(-1)![path.at(-1)!], onset: line.at(-1)!};
  }

  /** Counts the jumps of a sung tune that are too wide, and the notes that come a fourth time in a row or more. */
  flaws(): number {
    const {leap} = this.grade;
    if (!leap) return 0;
    const heights = this.bars.flatMap(b => b.right).filter(e => e.notes.length)
      .filter((_, i, all) => !all[i - 1]?.tie).map(e => e.notes[0].step);
    return heights.filter((step, i) => {
      return i > 0 && (Math.abs(step - heights[i - 1]) > leap || (i > 2 && [1, 2, 3].every(n => heights[i - n] === step)));
    }).length;
  }

  /** How well a note suits its moment, whatever comes before or after. */
  private fit(onset: Onset, step: number): number {
    const {key, starts} = this;
    const note = noteIn(key, onset.chord, step);
    const isChordTone = isTone(key, onset.chord, step);
    const beat = starts.indexOf(onset.t);
    const isStrong = beat === 0 || beat === this.meter.split || this.meter.beats[beat] === 18;
    let weight = 1;
    if (!isChordTone) {
      const isHeldOffBeat = beat < 0 && onset.dur >= 12;
      // A tune in steps would get stuck if every strong beat had to fit the chord.
      const isFirm = this.grade.leap === 1 ? beat === 0 || onset.dur >= 24 : isStrong || onset.dur >= 18;
      if (isFirm || isHeldOffBeat || onset.beforeRest) return 0;
      weight = beat >= 0 ? 0.25 : 0.7;
    }
    if (onset.favourTonic && degreeOf(key, step) === 0) weight *= 4;
    if (step === onset.echo) weight *= 20;

    const pitch = semitone(key, note);
    if (onset.hand === 'left' && this.left.length) {
      if (beat >= 0) weight *= [3, 2, 0.3, 0.4][onset.chord.tones.indexOf(degreeOf(key, step))] ?? 1;
      if (onset.needsRoot && degreeOf(key, step) === onset.chord.tones[0]) weight *= 8;
    }
    const {left, right} = this.bars[onset.bar];
    const together = (onset.hand === 'right' ? left : right).filter(e => e.t === onset.t).flatMap(e => e.notes);
    const isHeld = beat >= 0 && onset.dur >= 12;
    const others = onset.hand === 'right'
      ? soundingAt(left, onset.t)
      : right.filter(e => e.t < onset.t + onset.dur && onset.t < e.t + e.dur).flatMap(e => e.notes);
    for (const other of others) {
      const gap = Math.abs(pitch - semitone(key, other)) % 12;
      if (gap === 1 || gap === 11) weight *= 1e-4;
      else if ((gap === 2 || gap === 10) && (isHeld || together.includes(other))) weight *= 1e-4;
      else if (!isChordTone && gap === 2) weight *= 0.5;
      // A doubled leading tone sounds harsh and forces parallel octaves.
      if (gap === 0 && onset.chord.dominant && degreeOf(key, step) === onset.chord.tones[1]) weight *= 0.05;
    }
    const {centre = (onset.position[0] + onset.position[1]) / 2} = onset;
    return weight * Math.exp(-(((step - centre) / (this.grade.reach * 0.7)) ** 2));
  }

  /** How natural it is to go from one note to the next. Never zero, so a line always exists. */
  private move(from: Onset, a: number, to: Onset, b: number): number {
    if (from.hand !== to.hand) return 1;
    const {key} = this;
    const distance = Math.abs(b - a);
    const first = noteIn(key, from.chord, a);
    const second = noteIn(key, to.chord, b);
    const gap = Math.abs(semitone(key, second) - semitone(key, first));
    const {leap} = this.grade;
    if (leap && (distance > leap || gap > 12)) return 1e-9;
    if (to.isTied) return semitone(key, first) === semitone(key, second) ? 1 : 1e-4;
    const isPassing = !isTone(key, from.chord, a) || !isTone(key, to.chord, b);
    if (isPassing && distance !== 1) return 1e-6;

    // Repeated notes suit the first levels. From Grade 3 they slowly disappear.
    const repeats = 0.3 * 0.65 ** Math.max(this.level - 2, 0);
    let weight = [repeats, 1, 0.5, 0.22, 0.14, 0.05, 0.01, 0.06][distance] ?? 1e-3;
    if (distance > 1) weight *= 0.5 + this.level * 0.08;
    if (this.level < 5 && distance > 4 && from.position[0] !== to.position[0]) weight *= 1e-3;
    if (from.echo !== undefined && to.echo !== undefined) {
      weight *= Math.sign(b - a) === Math.sign(to.echo - from.echo) ? 1 : 0.02;
    }

    const isAwkward = (distance === 0 && gap > 0) || (distance === 1 && gap > 2) || (distance > 1 && gap === 6);
    if (isAwkward && !this.isMinorSixthRun(first, second, from, to)) weight *= 0.03;

    const role = from.chord.tones.indexOf(degreeOf(key, a));
    if (from.chord.dominant && from.chord !== to.chord) {
      if (role === 1) weight *= b === a + 1 ? 4 : 0.1;
      if (role === 3) weight *= b === a - 1 ? 4 : 0.1;
    }

    const otherBefore = this.otherVoice(from);
    const otherAfter = this.otherVoice(to);
    if (otherBefore && otherAfter && otherBefore.step !== otherAfter.step && distance) {
      const before = Math.abs(semitone(key, first) - semitone(key, otherBefore)) % 12;
      const after = Math.abs(semitone(key, second) - semitone(key, otherAfter)) % 12;
      if (before === after && (after === 0 || after === 7)) weight *= 0.01;
    }
    return weight;
  }

  /** The outer note of the other hand: the bass under a right-hand note, or the tune over a left-hand note. */
  private otherVoice({bar, t, hand}: Onset): Note | undefined {
    const {left, right} = this.bars[bar];
    return hand === 'right' ? soundingAt(left, t)[0] : soundingAt(right, t).at(-1);
  }

  /** The sixth next to a raised seventh gets raised later, so the gap will not be awkward. */
  private isMinorSixthRun(a: Note, b: Note, from: Onset, to: Onset): boolean {
    if (!this.key.minor) return false;
    const [sixth, seventh, chord] = a.step < b.step ? [a, b, from.chord] : [b, a, to.chord];
    return degreeOf(this.key, sixth.step) === 5 && seventh.alt === 1 && !isTone(this.key, chord, sixth.step);
  }

  /** Musical manners that need more than one note of memory. */
  private shape(before: number[], step: number): number {
    const [older, old, previous] = [before.at(-3), before.at(-2), before.at(-1)];
    if (old === undefined || previous === undefined) return 1;
    let weight = 1;
    const leap = previous - old;
    if (Math.abs(leap) > 2) {
      if ((step - previous) * leap > 0) weight *= 0.3;
      else if (Math.abs(step - previous) === 1) weight *= 2;
    }
    if (step === previous && previous === old) weight *= 0.1;
    if (this.level > 2 && step === previous && old === older) weight *= 0.3;
    if (step === old && step !== previous) weight *= older === previous ? 0.1 : 0.5;
    return weight;
  }

  private thicken(onset: Onset, top: number): Note[] {
    const {key, random} = this;
    const notes = [noteIn(key, onset.chord, top)];
    const isHeld = this.starts.includes(onset.t) && onset.dur >= 12;
    if (onset.hand !== 'right' || !isHeld || onset.isSingle || !isTone(key, onset.chord, top)) return notes;
    const [pairs, threes] = [this.has('pairs'), this.has('threes')];
    const lacks = (technique: Technique) => this.insists && this.has(technique) && !this.used.has(technique);
    if (!(pairs || threes)) return notes;
    if (!random.chance(lacks('pairs') || lacks('threes') ? 0.9 : this.grade.chords || 0.3)) return notes;
    const extra = threes && (!pairs || random.chance(lacks('threes') ? 0.8 : 0.4)) ? 2 : 1;
    const leading = onset.chord.dominant ? onset.chord.tones[1] : -1;
    const lower = soundingAt(this.bars[onset.bar].left, onset.t).map(n => semitone(key, n));
    const tones = steps([onset.position[0], top - 1])
      .filter(s => isTone(key, onset.chord, s) && degreeOf(key, s) !== leading && top - s > 1)
      .filter(s => !lower.some(pitch => isHarsh(pitch, semitone(key, noteIn(key, onset.chord, s)))));
    const under = !this.isGuitar ? tones.slice(-extra)
      : subsets(tones.slice(-4), extra)
        .findLast(u => this.canPlay([...u.map(s => noteIn(key, onset.chord, s)), ...notes], onset)) ?? [];
    if (!under.length || (under.length === 1 && !pairs)) return notes;
    this.used.add(under.length === 1 ? 'pairs' : 'threes');
    return [...under.map(s => noteIn(key, onset.chord, s)), ...notes];
  }

  /** On guitar, notes played together need a string each, all within one hand span. */
  private canPlay(notes: Note[], {position}: Onset): boolean {
    return !this.isGuitar || place(notes.map(n => semitone(this.key, n)), position[2]!) !== null;
  }

  /** Guitar bass notes. Each one must stay under its finger while the melody moves above it. */
  addBass() {
    const {key, level, random} = this;
    let previous = 28;
    this.bars.forEach((bar, i) => {
      const {right, chords} = bar;
      const isEnd = i === this.bars.length - 1;
      const splits = chords.length > 1 || (!isEnd && this.meter.split > 0 && random.chance(level / 14));
      for (const {t, dur} of this.layOut(this.chordLengths(splits ? [chords[0], chords.at(-1)!] : chords))) {
        const chord = this.chordAt(chords, t);
        const position = right.find(e => e.t + e.dur > t)!.position;
        const ends = [t + dur, ...this.starts.filter(s => s > t && s < t + dur).reverse()];
        const options = (end: number) => steps([23, 31]).filter(step => {
          if (!isTone(key, chord, step)) return false;
          const above = right.filter(e => e.notes.length && e.t < end && t < e.t + e.dur)
            .map(e => e.notes.map(n => semitone(key, n)));
          const pitch = semitone(key, noteIn(key, chord, step));
          return spots(pitch, position[2]!).some(held => {
            return above.every(pitches => pitches[0] - pitch > 4 && place(pitches, position[2]!, held));
          });
        });
        const end = ends.find(e => options(e).length);
        if (end === undefined) {
          bar.left.push({t, dur, notes: [], position});
          continue;
        }
        const needsRoot = i === 0 || isEnd;
        const step = random.pick(options(end), s => {
          const role = chord.tones.indexOf(degreeOf(key, s));
          const pitch = semitone(key, noteIn(key, chord, s));
          const isOpen = STRINGS.includes(pitch);
          const isClash = soundingAt(right, t).some(n => isHarsh(pitch, semitone(key, n)));
          return [6, needsRoot ? 0.01 : 1.5, needsRoot ? 0.01 : 0.8, 0.1][role]
            * Math.exp(-Math.abs(s - previous) / 4) * (isOpen && level < 6 ? 3 : 1) * (isClash ? 0.01 : 1);
        });
        previous = step;
        bar.left.push({t, dur: end - t, notes: [noteIn(key, chord, step)], position});
        if (end < t + dur) bar.left.push({t: end, dur: t + dur - end, notes: [], position});
      }
    });
  }

  /** Melodic minor: raises the sixth when it runs into a raised seventh. */
  private smoothMinorSixths() {
    for (const hand of ['right', 'left'] as const) {
      const line = this.bars.flatMap(bar => bar[hand].map(event => ({event, bar})));
      line.forEach(({event, bar}, i) => {
        const note = event.notes.at(-1);
        if (!note || degreeOf(this.key, note.step) !== 5 || note.alt) return;
        if (isTone(this.key, this.chordAt(bar.chords, event.t), note.step)) return;
        const meetsSeventh = [line[i - 1], line[i + 1]].some(n => {
          const other = n?.event.notes.at(-1);
          return other?.step === note.step + 1 && other.alt === 1;
        });
        if (meetsSeventh) note.alt = 1;
      });
    }
  }

  private tieAcrossBars() {
    this.bars.forEach((bar, i) => {
      const next = this.bars[i + 1]?.right[0];
      const last = bar.right.at(-1);
      if (!next || !last || this.isStop(i) || last.notes.length !== 1 || next.notes.length !== 1) return;
      const isSame = last.notes[0].step === next.notes[0].step && last.notes[0].alt === next.notes[0].alt;
      // A fretted note stops ringing when the hand leaves it.
      if (last.position[2] !== next.position[2]) return;
      if (!isSame || (this.used.has('ties') && this.random.chance(0.5))) return;
      last.tie = true;
      this.used.add('ties');
    });
  }

  /** Splits the left-hand part into the fewest hand positions that cover it. */
  private trackLeftPositions() {
    let group: Event[] = [];
    let range: Position = [Infinity, -Infinity];
    const close = () => group.forEach(e => (e.position = range));
    for (const event of this.bars.flatMap(b => b.left)) {
      const low = Math.min(range[0], event.notes[0].step);
      const high = Math.max(range[1], event.notes.at(-1)!.step);
      if (high - low > OCTAVE) {
        close();
        group = [];
        range = [event.notes[0].step, event.notes.at(-1)!.step];
      } else {
        range = [low, high];
      }
      group.push(event);
    }
    close();
  }
}
