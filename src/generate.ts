import {GRADES, type Accompaniment, type Grade} from './grades.ts';
import {Random} from './random.ts';
import {
  barLength, degreeOf, dominantOf, isTone, KEYS, METERS, noteIn, semitone, sum, triad,
  type Chord, type Key, type Meter, type Note,
} from './theory.ts';

/** Lowest and highest staff step under the hand. */
export type Position = readonly [number, number];

export interface Event {
  /** Ticks from the start of the bar. */
  t: number;
  dur: number;
  /** Lowest first. Empty for a rest. */
  notes: Note[];
  position: Position;
  triplet?: boolean;
  tie?: boolean;
}

export interface Bar {
  chords: Chord[];
  /** An empty hand rests for the whole bar. */
  right: Event[];
  left: Event[];
}

export interface Piece {
  key: Key;
  meter: Meter;
  bars: Bar[];
}

export interface Settings {
  grade: number;
  key: string;
  meter: string;
  bars: number;
  seed: number;
}

export const BAR_COUNTS = [8, 12, 16, 20, 24, 28, 32];
const PHRASE = 4;
const OCTAVE = 7;
const FORMS: Record<number, string> = {
  2: 'AA', 3: 'ABA', 4: 'AABA', 5: 'AABCA', 6: 'AABBCA', 7: 'AABBCCA', 8: 'AABBCCAA',
};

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
  from: number;
  triplet?: boolean;
}

const CELLS: Record<number, Cell[]> = {
  12: [
    {d: [12], weight: 5, from: 0},
    {d: [6, 6], weight: 3, from: 0},
    {d: [-12], weight: 0.4, from: 3},
    {d: [6, 3, 3], weight: 1, from: 3},
    {d: [3, 3, 6], weight: 0.7, from: 3},
    {d: [9, 3], weight: 0.8, from: 4},
    {d: [3, 3, 3, 3], weight: 0.8, from: 4},
    {d: [-6, 6], weight: 0.6, from: 5},
    {d: [3, 6, 3], weight: 0.4, from: 5},
    {d: [4, 4, 4], weight: 0.8, from: 6, triplet: true},
  ],
  18: [
    {d: [18], weight: 3, from: 0},
    {d: [12, 6], weight: 3, from: 0},
    {d: [6, 6, 6], weight: 3, from: 0},
    {d: [12, -6], weight: 0.4, from: 3},
    {d: [6, 6, 3, 3], weight: 0.6, from: 3},
    {d: [9, 3, 6], weight: 0.6, from: 4},
    {d: [6, 12], weight: 0.4, from: 5},
    {d: [6, 3, 3, 6], weight: 0.6, from: 5},
    {d: [3, 3, 3, 3, 3, 3], weight: 0.4, from: 6},
  ],
  24: [
    {d: [24], weight: 2, from: 0},
    {d: [18, 6], weight: 2.5, from: 2},
    {d: [6, 12, 6], weight: 1, from: 5},
  ],
};

interface Beat {
  t: number;
  dur: number;
  rest: boolean;
  triplet?: boolean;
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
}

const steps = ([lo, hi]: Position) => Array.from({length: hi - lo + 1}, (_, i) => lo + i);
const beatStarts = (m: Meter) => m.beats.map((_, i) => sum(m.beats.slice(0, i)));
const soundingAt = (events: Event[], t: number) => events.find(e => e.t <= t && t < e.t + e.dur)?.notes ?? [];

export function generate(settings: Settings): Piece {
  const random = new Random(settings.seed);
  const key = KEYS[settings.key];
  const meter = METERS[settings.meter];
  const level = settings.grade;
  const grade = GRADES[level];
  const composer = new Composer(random, key, meter, level, grade);
  return {key, meter, bars: composer.compose(settings.bars)};
}

class Composer {
  private readonly starts: number[];
  private readonly length: number;
  private readonly bars: Bar[] = [];
  private readonly roots: number[][] = [];
  private readonly rightHome: Position;
  private leftHome: Position;
  /** From Grade 5 the left hand goes wherever the bass line leads. Before that it keeps to five-finger positions. */
  private readonly leftRoams: boolean;
  private last: {step: number; onset: Onset} | null = null;
  private bass = 0;
  private readonly random: Random;
  private readonly key: Key;
  private readonly meter: Meter;
  private readonly level: number;
  private readonly grade: Grade;

  constructor(random: Random, key: Key, meter: Meter, level: number, grade: Grade) {
    this.random = random;
    this.key = key;
    this.meter = meter;
    this.level = level;
    this.grade = grade;
    this.starts = beatStarts(meter);
    this.length = barLength(meter);
    this.rightHome = this.home(grade.shift ? 29 : 28);
    this.leftHome = this.home(17);
    this.leftRoams = level >= 5;
    this.bass = this.leftHome[0];
  }

  compose(count: number): Bar[] {
    const form = FORMS[count / PHRASE];
    const styles = this.styles(form);
    const leaders: Record<string, 'left' | 'right'> = {};
    for (const letter of new Set(form)) leaders[letter] = this.random.pick(['left', 'right'] as const);

    for (let phrase = 0; phrase < form.length; phrase++) {
      const letter = form[phrase];
      const source = form.indexOf(letter);
      const isLast = phrase === form.length - 1;
      this.phrase({
        source: source < phrase ? source * PHRASE : null,
        closes: isLast || source < phrase,
        isLast,
        opensAway: letter !== 'A',
        style: styles[letter],
        leader: leaders[letter],
      });
    }
    if (this.key.minor) this.smoothMinorSixths();
    if (this.level >= 2) this.tieAcrossBars();
    if (this.leftRoams) this.trackLeftPositions();
    return this.bars;
  }

  /** A five-finger position that contains the key note. Beginners start exactly on it. */
  private home(lowest: number): Position {
    const tonic = lowest + ((this.key.letter - lowest) % 7 + 7) % 7;
    const base = this.level === 0 ? tonic : this.random.pick(this.tonicBases(lowest));
    return [base, base + this.grade.span - 1];
  }

  /** Lowest notes of the five-finger positions that reach the key note. */
  private tonicBases(lowest: number): number[] {
    return steps([lowest, lowest + 6]).filter(base => (this.key.letter - base + 70) % 7 < 5);
  }

  private styles(form: string): Record<string, Accompaniment> {
    const result: Record<string, Accompaniment> = {};
    let previous: Accompaniment | undefined;
    for (const letter of new Set(form)) {
      if (!this.grade.left.length) break;
      previous = this.random.pick(this.grade.left.filter(s => s !== previous));
      result[letter] = previous;
    }
    return result;
  }

  private phrase(plan: {
    source: number | null;
    closes: boolean;
    isLast: boolean;
    opensAway: boolean;
    style: Accompaniment | undefined;
    leader: 'left' | 'right';
  }) {
    const first = this.bars.length;
    const copied = plan.source === null ? 0 : 2;
    for (let i = 0; i < copied; i++) {
      this.bars.push(structuredClone(this.bars[plan.source! + i]));
      this.roots.push(this.roots[plan.source! + i]);
    }
    if (copied) this.resumeAfterCopy();

    const roots = this.harmony(this.roots.slice(first), plan.closes, plan.opensAway);
    const chords = this.realise(roots, copied, plan.closes);
    this.roots.push(...roots.slice(copied));

    const rhythms: Beat[][] = [];
    const onsets: Onset[] = [];
    for (let i = copied; i < PHRASE; i++) {
      const bar = first + i;
      const isCadence = i === PHRASE - 1;
      const isEnd = isCadence && plan.isLast;
      const reuse = !isCadence && rhythms.length > 0 && chords[i].length === 1 && this.random.chance(0.45);
      const rhythm = reuse ? rhythms[0] : isCadence ? this.cadenceRhythm(isEnd) : this.rhythm(chords[i].length > 1);
      rhythms.push(rhythm);

      const alternating = !this.grade.left.length;
      const hand = alternating && (i < 2) === (plan.leader === 'left') ? 'left' : 'right';
      const position = hand === 'left' ? this.leftHome : this.rightPosition(bar, i);
      this.moveLeft(bar, i);
      const style = isEnd ? this.closing() : plan.style!;
      const left = alternating ? [] : this.accompany(chords[i], style, bar === 0 || isEnd);
      this.bars.push({chords: chords[i], right: [], left});

      rhythm.forEach((beat, n) => {
        if (beat.rest) return;
        const isFinalNote = isEnd && !rhythm.slice(n + 1).some(b => !b.rest);
        onsets.push({
          bar,
          t: beat.t,
          dur: beat.dur,
          triplet: beat.triplet,
          chord: this.chordAt(chords[i], beat.t),
          position,
          hand,
          beforeRest: rhythm[n + 1]?.rest ?? false,
          only: isFinalNote ? step => degreeOf(this.key, step) === 0 : undefined,
          favourTonic: isCadence && plan.closes,
        });
      });
      this.bars[bar][hand] = rhythm.map(b => ({
        t: b.t, dur: b.dur, notes: [], position, ...(b.triplet && {triplet: true}),
      }));
    }
    this.melody(onsets);
  }

  private resumeAfterCopy() {
    const bar = this.bars.length - 1;
    const {right, left, chords} = this.bars[bar];
    const hand = this.grade.left.length || right.length ? 'right' : 'left';
    const event = (hand === 'right' ? right : left).findLast(e => e.notes.length)!;
    this.last = {
      step: event.notes.at(-1)!.step,
      onset: {
        bar, t: event.t, dur: event.dur, chord: this.chordAt(chords, event.t),
        position: event.position, hand, beforeRest: false, favourTonic: false,
      },
    };
    const bass = this.grade.left.length ? left.findLast(e => e.notes.length) : undefined;
    if (bass) {
      this.bass = bass.notes[0].step;
      this.leftHome = bass.position;
    }
  }

  private chordAt(chords: Chord[], t: number): Chord {
    return t < this.starts[this.meter.split] ? chords[0] : chords.at(-1)!;
  }

  /** Roots for four bars, ending on the tonic (closes) or on the dominant. */
  private harmony(given: number[][], closes: boolean, opensAway: boolean): number[][] {
    const {random, grade, meter} = this;
    const walk = (from: number) => {
      const options = grade.roots.filter(r => NEXT[from][r]);
      return random.pick(options, r => NEXT[from][r]);
    };
    for (;;) {
      const bars = [...given];
      let current = bars.at(-1)?.at(-1) ?? -1;
      const step = () => {
        current = current >= 0 ? walk(current) : opensAway ? random.pick(grade.roots.filter(r => r > 2)) : 0;
        return current;
      };
      while (bars.length < PHRASE - 1) {
        const two = meter.split > 0 && random.chance(grade.twoChordBars);
        bars.push(two ? [step(), step()] : [step()]);
      }
      const approach = bars[PHRASE - 2].at(-1)!;
      if (closes ? approach === 4 : NEXT[approach][4]) return [...bars, [closes ? 0 : 4]];
    }
  }

  private realise(roots: number[][], from: number, closes: boolean): Chord[][] {
    const {random, key, grade} = this;
    const flat = roots.flat();
    let index = -1;
    return roots.map((bar, b) => bar.map(root => {
      index++;
      if (b < from) return triad(root);
      const next = flat[index + 1];
      const isHalfCadence = b === PHRASE - 1 && !closes;
      if (root === 4) return dominantOf(key, 0, !isHalfCadence && random.chance(grade.seventh));
      // The second chord of a minor key is diminished, so nothing can act as its dominant.
      const canBorrow = index > 0 && next > 0 && next !== root && next !== 2 && !(key.minor && next === 1);
      if (canBorrow && random.chance(grade.chromatic)) return dominantOf(key, next, true);
      return triad(root);
    }));
  }

  private rhythm(twoChords: boolean): Beat[] {
    const {beats, pairs, split} = this.meter;
    const durations: {d: number; triplet?: boolean}[] = [];
    for (let i = 0; i < beats.length;) {
      const crossesChord = twoChords && i + 1 === split;
      const pair = pairs.includes(i) && !crossesChord && this.random.chance(this.level < 2 ? 0.3 : 0.4);
      const cell = this.cell(pair ? 24 : beats[i], i === 0);
      durations.push(...cell.d.map(d => ({d, triplet: cell.triplet})));
      i += pair ? 2 : 1;
    }
    return this.layOut(durations);
  }

  private cell(size: number, isDownbeat: boolean): Cell {
    const options = CELLS[size].filter(c => c.from <= this.level && !(isDownbeat && c.d[0] < 0));
    return this.random.pick(options, c => c.weight * c.d.length ** (this.level / 6));
  }

  private cadenceRhythm(isEnd: boolean): Beat[] {
    const {beats, split} = this.meter;
    if (beats.length === 1 || (isEnd && this.random.chance(0.6))) return this.layOut([{d: this.length}]);
    const cut = this.level === 0 ? split : beats.length - 1;
    const long = {d: sum(beats.slice(0, cut))};
    const tail = beats.slice(cut);
    if (isEnd || this.random.chance(0.5)) return this.layOut([long, {d: -sum(tail)}]);
    return this.layOut([long, ...tail.flatMap(b => {
      const cell = this.cell(b, false);
      return cell.d.map(d => ({d, triplet: cell.triplet}));
    })]);
  }

  private layOut(durations: {d: number; triplet?: boolean}[]): Beat[] {
    let t = 0;
    return durations.map(({d, triplet}) => {
      const beat = {t, dur: Math.abs(d), rest: d < 0, triplet};
      t += beat.dur;
      return beat;
    });
  }

  private rightPosition(bar: number, inPhrase: number): Position {
    const {shift, span} = this.grade;
    if (!shift) return this.rightHome;
    const current = this.bars[bar - 1]?.right[0].position ?? this.rightHome;
    if (bar === 0 || inPhrase % shift.everyBars) return current;
    const reachesCadence = inPhrase + shift.everyBars >= PHRASE;
    const options = steps([29, 32 + this.level]).filter(base => {
      const distance = Math.abs(base - current[0]);
      const hasTonic = steps([base, base + span - 1]).some(s => degreeOf(this.key, s) === 0);
      return distance > 0 && distance <= shift.max && (hasTonic || !reachesCadence);
    });
    const base = this.random.pick(options);
    return [base, base + span - 1];
  }

  private moveLeft(bar: number, inPhrase: number) {
    const {shift} = this.grade;
    if (!shift || this.leftRoams || bar === 0 || inPhrase % shift.everyBars) return;
    const options = this.tonicBases(17).filter(base => base !== this.leftHome[0]);
    const base = this.random.pick(options, o => Math.exp(-Math.abs(o - this.leftHome[0]) / 2));
    this.leftHome = [base, base + 4];
  }

  private closing(): Accompaniment {
    return this.level >= 3 ? 'dyad' : 'held';
  }

  private accompany(chords: Chord[], style: Accompaniment, needsRoot: boolean): Event[] {
    const {beats, split} = this.meter;
    if (chords.length === 1) return this.pattern(chords[0], style, 0, beats.length, needsRoot);
    return [
      ...this.pattern(chords[0], style, 0, split, needsRoot),
      ...this.pattern(chords[1], style, split, beats.length, needsRoot),
    ];
  }

  /** Left-hand notes for one chord, over beats [from, to). */
  private pattern(chord: Chord, style: Accompaniment, from: number, to: number, needsRoot: boolean): Event[] {
    const {key, starts} = this;
    const bass = this.chooseBass(chord, style, needsRoot);
    const reach: Position = this.leftRoams ? [bass + 1, Math.min(bass + 7, 28)] : this.leftHome;
    const others = steps(reach).filter(s => s !== bass && isTone(key, chord, s));
    const higher = others.filter(s => s > bass);
    // Close thirds sound muddy low on the keyboard.
    const open = higher.filter(s => bass >= 19 || s - bass >= 4);
    const upper = [open, higher, [bass]].find(list => list.length)!;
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
          const low = style === 'octaves' && bass + 7 <= 28 ? [bass, bass + 7] : [bass];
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
          if (beat === 18) [bass, above(0), above(1)].forEach(s => play(6, s));
          else (i % 2 ? [above(0), above(1)] : [bass, above(1)]).forEach(s => play(6, s));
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

  private chooseBass(chord: Chord, style: Accompaniment, needsRoot: boolean): number {
    const {key, bass: previous, leftHome, leftRoams} = this;
    const range: Position = !leftRoams ? leftHome : [this.level >= 6 ? 14 : 16, 22];
    const options = steps(range).filter(s => isTone(key, chord, s));
    const thick = style === 'triads' || style === 'dyad';
    this.bass = this.random.pick(options, step => {
      const role = chord.tones.indexOf(degreeOf(key, step));
      let weight = [6, needsRoot ? 0.001 : 1.5, leftRoams ? 0.0001 : 0.1, 0.0001][role];
      weight *= Math.exp(-Math.abs(step - previous) / 3);
      if (thick && step < 18) weight *= 0.2;
      return weight;
    });
    return this.bass;
  }

  /**
   * Draws a melody in proportion to how good every note-to-note move is.
   * Looking backward from the end first means the line can always reach its cadence.
   */
  private melody(onsets: Onset[]) {
    const line = this.last ? [this.last.onset, ...onsets] : onsets;
    const choices = line.map((o, i) => {
      if (i === 0 && this.last) return [this.last.step];
      return steps(o.position).filter(s => o.only?.(s) ?? true);
    });
    const fit = line.map((o, i) => choices[i].map(s => (i === 0 && this.last ? 1 : this.fit(o, s))));
    const move = (i: number, a: number, b: number) =>
      fit[i + 1][b] * this.move(line[i], choices[i][a], line[i + 1], choices[i + 1][b]);

    const future: number[][] = line.map((_, i) => choices[i].map(() => 1));
    for (let i = line.length - 2; i >= 0; i--) {
      future[i] = choices[i].map((_, a) => sum(choices[i + 1].map((_, b) => move(i, a, b) * future[i + 1][b])));
      const top = Math.max(...future[i]);
      future[i] = future[i].map(f => f / top);
    }

    const path: number[] = [];
    for (let i = 0; i < line.length; i++) {
      const indexes = choices[i].map((_, n) => n);
      path.push(this.random.pick(indexes, b => {
        const reach = i === 0 ? fit[0][b] : move(i - 1, path[i - 1], b);
        const before = path.slice(-4).map((p, n, all) => choices[i - all.length + n][p]);
        return reach * future[i][b] * this.shape(before, choices[i][b]);
      }));
    }
    path.forEach((p, i) => {
      if (i === 0 && this.last) return;
      const onset = line[i];
      const event = this.bars[onset.bar][onset.hand].find(e => e.t === onset.t)!;
      event.notes = this.thicken(onset, choices[i][p]);
    });
    this.last = {step: choices.at(-1)![path.at(-1)!], onset: line.at(-1)!};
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
      if (isStrong || isHeldOffBeat || onset.dur >= 18 || onset.beforeRest) return 0;
      weight = beat >= 0 ? 0.25 : 0.7;
    }
    if (onset.favourTonic && degreeOf(key, step) === 0) weight *= 4;

    const pitch = semitone(key, note);
    const under = onset.hand === 'right' ? soundingAt(this.bars[onset.bar].left, onset.t) : [];
    for (const other of under) {
      const gap = Math.abs(pitch - semitone(key, other)) % 12;
      if (gap === 1 || gap === 11) weight *= 0.02;
      else if (!isChordTone && gap === 2) weight *= 0.5;
      // A doubled leading tone sounds harsh and forces parallel octaves.
      if (gap === 0 && onset.chord.dominant && degreeOf(key, step) === onset.chord.tones[1]) weight *= 0.05;
    }
    const middle = (onset.position[0] + onset.position[1]) / 2;
    return weight * Math.exp(-(((step - middle) / this.grade.span) ** 2));
  }

  /** How natural it is to go from one note to the next. Never zero, so a line always exists. */
  private move(from: Onset, a: number, to: Onset, b: number): number {
    if (from.hand !== to.hand) return 1;
    const {key} = this;
    const distance = Math.abs(b - a);
    const first = noteIn(key, from.chord, a);
    const second = noteIn(key, to.chord, b);
    const isPassing = !isTone(key, from.chord, a) || !isTone(key, to.chord, b);
    if (isPassing && distance !== 1) return 1e-6;

    let weight = [0.3, 1, 0.5, 0.22, 0.14, 0.05, 0.01, 0.06][distance] ?? 1e-3;
    if (distance > 1) weight *= 0.5 + this.level * 0.08;

    const gap = Math.abs(semitone(key, second) - semitone(key, first));
    const isAwkward = (distance === 0 && gap > 0) || (distance === 1 && gap > 2) || (distance > 1 && gap === 6);
    if (isAwkward && !this.isMinorSixthRun(first, second, from, to)) weight *= 0.03;

    const role = from.chord.tones.indexOf(degreeOf(key, a));
    if (from.chord.dominant && from.chord !== to.chord) {
      if (role === 1) weight *= b === a + 1 ? 4 : 0.1;
      if (role === 3) weight *= b === a - 1 ? 4 : 0.1;
    }

    const bassBefore = soundingAt(this.bars[from.bar].left, from.t)[0];
    const bassAfter = soundingAt(this.bars[to.bar].left, to.t)[0];
    if (to.hand === 'right' && bassBefore && bassAfter && bassBefore.step !== bassAfter.step && distance) {
      const before = (semitone(key, first) - semitone(key, bassBefore)) % 12;
      const after = (semitone(key, second) - semitone(key, bassAfter)) % 12;
      if (before === after && (after === 0 || after === 7)) weight *= 0.01;
    }
    return weight;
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
    if (step === old && step !== previous) weight *= older === previous ? 0.1 : 0.5;
    return weight;
  }

  private thicken(onset: Onset, top: number): Note[] {
    const {key, random} = this;
    const notes = [noteIn(key, onset.chord, top)];
    const isHeld = this.starts.includes(onset.t) && onset.dur >= 12;
    if (onset.hand !== 'right' || !isHeld || !isTone(key, onset.chord, top)) return notes;
    if (!random.chance(this.grade.chords)) return notes;
    const extra = this.level >= 8 && random.chance(0.4) ? 2 : 1;
    const leading = onset.chord.dominant ? onset.chord.tones[1] : -1;
    const under = steps([onset.position[0], top - 1])
      .filter(s => isTone(key, onset.chord, s) && degreeOf(key, s) !== leading && top - s > 1)
      .slice(-extra);
    return [...under.map(s => noteIn(key, onset.chord, s)), ...notes];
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
      if (!next || !last || (i + 1) % PHRASE === 0 || last.notes.length !== 1 || next.notes.length !== 1) return;
      const isSame = last.notes[0].step === next.notes[0].step && last.notes[0].alt === next.notes[0].alt;
      if (isSame && this.random.chance(0.5)) last.tie = true;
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
