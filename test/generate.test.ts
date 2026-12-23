import assert from 'node:assert/strict';
import {test} from 'node:test';
import {finger, fingering, fitSheet, splitLength, toAbc} from '../src/abc.ts';
import {BAR_COUNTS, generate, misfits, type Event, type Piece} from '../src/generate.ts';
import {
  ACCOMPANIMENTS, GRADES, harderKeys, harderMeters, LEVELS, playable, TECHNIQUES, type Accompaniment, type Technique,
} from '../src/grades.ts';
import {Random} from '../src/random.ts';
import {barLength, degreeOf, dominantOf, isTone, KEYS, METERS, semitone} from '../src/theory.ts';

interface Sample {
  piece: Piece;
  grade: number;
  label: string;
}

const pieces: Sample[] = [];
{
  let seed = 0;
  for (let grade = 0; grade < GRADES.length; grade++) {
    for (const key of Object.keys(KEYS)) {
      for (const meter of Object.keys(METERS)) {
        const bars = BAR_COUNTS[seed % BAR_COUNTS.length];
        const settings = {grade, key, meter, bars, seed: seed++};
        pieces.push({piece: generate(settings), grade, label: JSON.stringify(settings)});
      }
    }
  }
}

const sounding = (events: Event[], t: number) => events.find(e => e.t <= t && t < e.t + e.dur)?.notes ?? [];

function checkPiece(piece: Piece, label: string) {
  const {key, meter, bars} = piece;
  for (const bar of bars) {
    for (const hand of [bar.right, bar.left]) {
      if (!hand.length) continue;
      assert.equal(hand.reduce((t, e) => (assert.equal(e.t, t, label), t + e.dur), 0), barLength(meter), label);
      for (const event of hand) {
        for (const note of event.notes) {
          assert.ok(note.step >= event.position[0] && note.step <= event.position[1], `out of position ${label}`);
        }
      }
    }
    for (const high of bar.right) {
      for (const low of bar.left) {
        const overlap = high.t < low.t + low.dur && low.t < high.t + high.dur;
        if (!overlap || !high.notes.length || !low.notes.length) continue;
        assert.ok(high.notes[0].step > low.notes.at(-1)!.step, `hands collide ${label}`);
      }
    }
  }
  const end = bars.at(-1)!;
  const last = [...end.right, ...end.left].filter(e => e.notes.length);
  assert.ok(last.some(e => degreeOf(key, e.notes.at(-1)!.step) === 0), `no tonic ending ${label}`);
}

const range = (piece: Piece, hand: 'left' | 'right') => {
  const used = piece.bars.flatMap(b => b[hand].flatMap(e => e.notes.map(n => n.step)));
  return Math.max(...used) - Math.min(...used) + 1;
};
const takesTurns = ({bars}: Piece) => bars.every(b => !b.right.length || !b.left.length);

test('every setting gives full bars, reachable notes and a proper ending', () => {
  for (const {piece, grade, label} of pieces) {
    checkPiece(piece, label);
    if (grade < 3) assert.ok(range(piece, 'right') <= 5 && range(piece, 'left') <= 5, `left position ${label}`);
    if (grade < 2) assert.ok(takesTurns(piece), `hands overlap ${label}`);
  }
});

test('any mix of techniques gives a playable piece', () => {
  const random = new Random(1);
  for (let seed = 0; seed < 1500; seed++) {
    const settings = {
      grade: random.pick([...GRADES.keys()]),
      key: random.pick(Object.keys(KEYS)),
      meter: random.pick(Object.keys(METERS)),
      bars: random.pick(BAR_COUNTS),
      seed,
      techniques: (Object.keys(TECHNIQUES) as Technique[]).filter(() => random.chance(0.3)),
      moves: random.pick([0, 1, 2, 4]),
      reach: random.pick([5, 6, 8]),
      texture: random.pick(['patterns', 'line', 'chords'] as const),
    };
    const label = JSON.stringify(settings);
    const piece = generate(settings);
    checkPiece(piece, label);
    const hasPattern = settings.texture !== 'patterns' || settings.techniques.some(t => t in ACCOMPANIMENTS);
    if (!hasPattern) assert.ok(takesTurns(piece), `hands overlap ${label}`);
    if (settings.moves === 0) {
      assert.ok(range(piece, 'right') <= settings.reach, `right hand moved ${label}`);
      const leftReach = settings.techniques.includes('octaves') || settings.texture === 'chords' ? 8 : settings.reach;
      assert.ok(range(piece, 'left') <= leftReach, `left hand moved ${label}`);
    }
  }
});

/** Techniques heard in a 4/4 piece in C major, worked out from the notes alone. */
function heard({bars}: Piece): string[] {
  const right = bars.flatMap((b, bar) => b.right.map(e => ({...e, bar})));
  const all = bars.flatMap(b => [...b.right, ...b.left]);
  const found: Record<string, boolean> = {
    dottedQuarters: right.some(e => e.dur === 18),
    ties: right.some(e => e.tie),
    rests: right.some(e => !e.notes.length && e.bar % 4 !== 3),
    sixteenths: right.some((e, i) => e.dur === 3 && right[i - 1]?.dur !== 9),
    dottedEighths: right.some(e => e.dur === 9),
    syncopation: right.some(e => e.dur === 12 && e.t % 12 > 0),
    triplets: right.some(e => e.triplet),
    pairs: right.some(e => e.notes.length === 2),
    threes: right.some(e => e.notes.length === 3),
    chromatic: all.some(e => e.notes.some(n => n.alt)),
  };
  return Object.keys(found).filter(name => found[name]);
}

test('a piece has the chosen techniques and no others', () => {
  const base = {key: 'C', meter: '4/4', bars: 8, moves: 0, reach: 5};
  const names = playable(Object.keys(TECHNIQUES) as Technique[], 'piano').filter(t => !(t in ACCOMPANIMENTS));
  for (const grade of GRADES.keys()) {
    for (let seed = 0; seed < 20; seed++) {
      assert.deepEqual(heard(generate({...base, grade, seed, techniques: ['held']})), []);
      for (const name of names) {
        // Rarely, no chord in the piece has room for three notes under one hand.
        const found = heard(generate({...base, grade, seed, techniques: [name, 'held']}));
        if (name !== 'threes' || found.length) assert.deepEqual(found, [name], `grade ${grade} seed ${seed}`);
      }
    }
  }
});

test('each left-hand pattern sounds like itself in any hand position', () => {
  const sizes: Record<Accompaniment, (bar: number[][]) => boolean> = {
    held: b => b.length === 1 && b[0].length === 1,
    two: b => b.length === 2 && b.every(n => n.length === 1),
    dyad: b => b.length === 1 && b[0].length === 2,
    oompah: b => b.length === 4 && b[0].length === 1 && b[1].length === 2,
    alberti: b => b.length === 8 && new Set(b.flat()).size === 3 && b[1][0] === b[3][0],
    broken: b => b.length === 8 && new Set(b.flat()).size >= 3,
    octaves: b => b[0].length === 2 && b[0][1] - b[0][0] === 7,
    triads: b => b.length === 4 && b[0].length === 3,
  };
  for (const style of Object.keys(ACCOMPANIMENTS) as Accompaniment[]) {
    for (const [moves, reach] of [[0, 5], [0, 8], [2, 5], [2, 6], [1, 8]]) {
      let hits = 0;
      for (let seed = 0; seed < 30; seed++) {
        const settings = {grade: 2, key: 'G', meter: '4/4', bars: 8, seed, techniques: [style], moves, reach};
        const bars = generate(settings).bars.map(b => b.left.map(e => e.notes.map(n => n.step)));
        if (bars.some(sizes[style])) hits++;
      }
      assert.ok(hits >= 28, `${style} moves ${moves} reach ${reach}: ${hits}/30`);
    }
  }
});

test('rhythms that do not fit the time signature are reported', () => {
  assert.deepEqual(misfits(['triplets', 'ties', 'sixteenths'], '6/8'), ['triplets']);
  assert.deepEqual(misfits(['triplets', 'dottedQuarters', 'syncopation'], '4/4'), []);
  assert.deepEqual(misfits(['dottedQuarters', 'syncopation'], '3/8'), []);
});

test('dissonance stays rare and resolves by step', () => {
  let beats = 0;
  let clashes = 0;
  let passing = 0;
  let unresolved = 0;
  for (const {piece} of pieces) {
    const {key, meter, bars} = piece;
    for (const bar of bars) {
      for (const event of bar.right) {
        const top = event.notes.at(-1);
        if (!top) continue;
        beats++;
        const gaps = sounding(bar.left, event.t).map(n => Math.abs(semitone(key, top) - semitone(key, n)) % 12);
        if (gaps.some(g => g === 1 || g === 11)) clashes++;
      }
      if (bar.chords.length > 1) continue;
      const line = bar.right.filter(e => e.notes.length);
      line.slice(0, -1).forEach((event, i) => {
        const step = event.notes.at(-1)!.step;
        if (isTone(key, bar.chords[0], step)) return;
        assert.notEqual(event.t, 0, `dissonant downbeat in ${meter.beats}`);
        passing++;
        if (Math.abs(line[i + 1].notes.at(-1)!.step - step) !== 1) unresolved++;
      });
    }
  }
  assert.ok(clashes / beats < 0.01, `semitone clashes: ${clashes}/${beats}`);
  assert.ok(passing > 1000);
  assert.ok(unresolved / passing < 0.001, `unresolved: ${unresolved}/${passing}`);
});

test('harder grades have more notes and more hand movement', () => {
  const measure = (grade: number) => {
    let notes = 0;
    let moves = 0;
    for (let seed = 0; seed < 60; seed++) {
      const {bars} = generate({grade, key: 'C', meter: '4/4', bars: 16, seed});
      notes += bars.flatMap(b => [...b.right, ...b.left]).flatMap(e => e.notes).length;
      for (const hand of ['right', 'left'] as const) {
        const spots = bars.flatMap(b => b[hand]).filter(e => e.notes.length).map(e => e.position.join());
        moves += spots.filter((p, i) => i > 0 && p !== spots[i - 1]).length;
      }
    }
    return {notes, moves};
  };
  const results = GRADES.map((_, i) => measure(i));
  for (let i = 2; i < results.length; i++) assert.ok(results[i].notes > results[i - 1].notes, `grade ${i} notes`);
  // Grades 4 and 5 move equally often, as do 7 and 8.
  for (let i = 3; i < results.length; i++) {
    assert.ok(results[i].moves > results[i - 1].moves * 0.95, `grade ${i} moves`);
  }
});

test('the same seed repeats the piece and a new seed changes it', () => {
  const settings = {grade: 5, key: 'G', meter: '3/4', bars: 8, seed: 42};
  assert.deepEqual(generate(settings), generate(settings));
  assert.notDeepEqual(generate(settings), generate({...settings, seed: 43}));
});

test('dominants get the right accidentals', () => {
  assert.deepEqual(dominantOf(KEYS.C, 0, true), {tones: [4, 6, 1, 3], alt: {}, dominant: true});
  assert.deepEqual(dominantOf(KEYS.Am, 0, false).alt, {6: 1});
  assert.deepEqual(dominantOf(KEYS.C, 4, true).alt, {3: 1});
  assert.deepEqual(dominantOf(KEYS.C, 3, true).alt, {6: -1});
});

test('notation: pitches, accidentals, ties, rests and fingers', () => {
  const position = [28, 32] as const;
  const note = (t: number, dur: number, step: number, alt = 0) => ({t, dur, notes: [{step, alt}], position});
  const bar = {
    chords: [],
    right: [note(0, 12, 28), note(12, 12, 31), note(24, 12, 31, -1), note(36, 12, 31, -1)],
    left: [],
  };
  const piece = {instrument: 'piano' as const, key: KEYS.G, meter: METERS['4/4'], bars: [bar], missing: []};
  const abc = toAbc(piece, 'G', '4/4', {barsPerLine: 4, fingers: true});
  assert.match(abc, /\[V:RH\] !1!C4 F4 =F4 F4\|\]/);
  assert.match(abc, /\[V:LH\]z16\|\]/);
  assert.equal(finger(17, [17, 21], 'left'), 5);
  assert.equal(finger(21, [17, 21], 'left'), 1);
  assert.deepEqual(fingering([17, 19, 21], [17, 24], 'left'), [5, 3, 1]);
  assert.deepEqual(fingering([17, 20, 21, 24], [17, 24], 'left'), [5, 3, 2, 1]);
  assert.deepEqual(fingering([30, 34, 35, 36], [30, 37], 'right'), [1, 3, 4, 5]);
  assert.deepEqual(splitLength(0, 54, METERS['9/8']), [36, 18]);
  assert.deepEqual(splitLength(0, 60, METERS['5/4']), [36, 24]);
});

test('the sheet is as large as the screen allows and never too small to read', () => {
  const settings = {grade: 3, key: 'G', meter: '3/4', seed: 26};
  const short = generate({...settings, bars: 8});
  const long = generate({...settings, bars: 32});

  assert.equal(fitSheet(short, 10_000, 10_000).scale, 2);
  assert.equal(fitSheet(short, 250, 600).barsPerLine, 1);
  for (const [width, height] of [[330, 600], [750, 900], [1340, 700]]) {
    assert.ok(fitSheet(long, width, height).scale >= 0.8, `${width}x${height}`);
  }
});

test('keys above the level are reported', () => {
  assert.deepEqual(harderKeys(['C', 'D', 'F#'], 2, 'piano'), ['F#']);
  assert.deepEqual(harderKeys(['C', 'D', 'F#'], 2, 'guitar'), ['D', 'F#']);
  for (const level of LEVELS.piano.concat(LEVELS.guitar)) for (const key of level.newKeys) assert.ok(KEYS[key], key);
});

test('time signatures above the level are reported', () => {
  assert.deepEqual(harderMeters(['4/4', '3/4', '12/8'], 0), ['3/4', '12/8']);
  assert.deepEqual(harderMeters(Object.keys(METERS), GRADES.length - 1), []);
});

test('short pieces have room for every technique of their level', () => {
  let missing = 0;
  let count = 0;
  for (const instrument of ['piano', 'guitar'] as const) {
    for (const grade of GRADES.keys()) {
      for (let seed = 0; seed < 12; seed++) {
        const piece = generate({instrument, grade, key: 'C', meter: '4/4', bars: 8, seed});
        if (piece.missing.length) missing++;
        count++;
      }
    }
  }
  assert.ok(missing / count < 0.02, `${missing} of ${count} pieces miss a technique`);
});

test('a piece names the chosen techniques it lacks', () => {
  for (let seed = 0; seed < 300; seed++) {
    const instrument = seed % 2 ? 'guitar' as const : 'piano' as const;
    const piece = generate({instrument, grade: 8, key: 'G', meter: '4/4', bars: 8, seed});
    const melody = piece.bars.flatMap(b => b.right);
    assert.equal(piece.missing.includes('ties'), !melody.some(e => e.tie), `ties, seed ${seed}`);
    assert.equal(piece.missing.includes('threes'), !melody.some(e => e.notes.length === 3), `threes, seed ${seed}`);
  }
});
