import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fitSheet, splitLength, toAbc} from '../src/abc.ts';
import {BAR_COUNTS, generate, misfits, type Event, type Piece, type Settings} from '../src/generate.ts';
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

const average = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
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
/** At Grade 1, the hand without the tune may hold one note. */
const takesTurns = ({bars}: Piece, grade: number) => bars.every(({right, left}) => {
  return !right.length || !left.length || (grade === 1 && Math.min(right.length, left.length) === 1);
});

test('every setting gives full bars, reachable notes and a proper ending', () => {
  for (const {piece, grade, label} of pieces) {
    checkPiece(piece, label);
    if (grade < 3) assert.ok(range(piece, 'right') <= 5 && range(piece, 'left') <= 5, `left position ${label}`);
    if (grade < 2) assert.ok(takesTurns(piece, grade), `hands overlap ${label}`);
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
    if (!hasPattern) assert.ok(takesTurns(piece, settings.grade), `hands overlap ${label}`);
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
    // A long note and a rest is how a phrase ends at any level.
    rests: right.some(e => !e.notes.length && bars[e.bar].right.length !== 2),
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
      assert.ok(hits >= 27, `${style} moves ${moves} reach ${reach}: ${hits}/30`);
    }
  }
});

/** Length and top note of each event in the tune, for each bar. */
const tuneOf = ({bars}: Piece) => bars.map(b => (b.right.length > 1 || !b.left.length ? b.right : b.left).map(e => {
  return {t: e.t, dur: e.dur, step: e.notes.at(-1)?.step};
}));

test('a player cannot predict a piece from the bars before or from other pieces', () => {
  for (const instrument of ['piano', 'guitar'] as const) {
    for (const grade of [0, 1, 2, 5]) {
      const openings = new Map<string, number>();
      const stops = Array<number>(8).fill(0);
      let copies = 0;
      const count = 200;
      for (let seed = 0; seed < count; seed++) {
        const piece = generate({instrument, grade, key: 'C', meter: '4/4', bars: 8, seed});
        const tune = tuneOf(piece);
        const ideas = tune.filter(b => b.length > 2).map(b => JSON.stringify(b));
        copies += ideas.length - new Set(ideas).size;
        tune.forEach((bar, i) => bar.length < 3 && bar.some(e => e.dur >= 24) && stops[i]++);
        const opening = JSON.stringify(piece.bars.slice(0, 4).map(b => b.chords.map(c => c.tones[0])));
        openings.set(opening, (openings.get(opening) ?? 0) + 1);
      }
      const label = `${instrument} grade ${grade}`;
      assert.ok(copies < 3, `${label}: ${copies} copied bars`);
      assert.ok(Math.max(...openings.values()) < count * 0.35, `${label}: one opening is too common`);
      assert.ok(Math.max(...stops.slice(0, -1)) < count * 0.5, `${label}: stops in the same bar, ${stops}`);
    }
  }
});

test('a rhythm or a shape does not come back in the same piece', () => {
  for (const settings of [{}, {instrument: 'guitar'}, {texture: 'line'}] as Partial<Settings>[]) {
    for (const grade of GRADES.keys()) {
      for (const bars of [8, 16, 32]) {
        let rhythms = 0;
        let shapes = 0;
        for (let seed = 0; seed < 20; seed++) {
          const piece = generate({...settings, grade, key: 'C', meter: '4/4', bars, seed});
          // An echo in the left hand is not part of the tune.
          const own = settings.texture === 'line' ? {...piece, bars: piece.bars.map(b => ({...b, left: []}))} : piece;
          const tune = tuneOf(own).filter(b => b.filter(e => e.step !== undefined).length > 2);
          const rhythm = (bar: typeof tune[number]) => bar.map(e => `${e.dur}${e.step === undefined}`).join();
          const shape = (bar: typeof tune[number]) => {
            const heights = bar.flatMap(e => e.step ?? []);
            return rhythm(bar) + heights.slice(1).map((h, i) => Math.sign(h - heights[i])).join();
          };
          rhythms += tune.length - new Set(tune.map(rhythm)).size;
          shapes += tune.length - new Set(tune.map(shape)).size;
        }
        const label = `${JSON.stringify(settings)} grade ${grade}, ${bars} bars: ${rhythms} rhythms, ${shapes} shapes`;
        assert.ok(shapes <= 1 && rhythms <= (bars < 32 ? 1 : 8), label);
      }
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

test('each level is a small step from the one before', () => {
  for (const instrument of ['piano', 'guitar'] as const) {
    const levels = LEVELS[instrument].map(({tempo}, grade) => {
      let starts = 0;
      let hard = 0;
      const count = 100;
      for (let seed = 0; seed < count; seed++) {
        for (const {right, left} of generate({instrument, grade, key: 'C', meter: '4/4', bars: 8, seed}).bars) {
          starts += new Set([...right, ...left].filter(e => e.notes.length).map(e => e.t)).size;
          const isHard = (e: Event) => e.tie || e.triplet || [3, 9, 18].includes(e.dur) || (e.dur === 12 && e.t % 12);
          if (right.some(isHard)) hard++;
        }
      }
      return {speed: (starts / count / 8) * (tempo / 240), hard: hard / count / 8};
    });
    for (let i = 1; i < levels.length; i++) {
      const [before, now] = [levels[i - 1], levels[i]];
      const label = `${instrument} grade ${i}: ${JSON.stringify([before, now])}`;
      assert.ok(now.speed / before.speed > 0.9 && now.speed / before.speed < 1.35, `speed, ${label}`);
      assert.ok(now.hard - before.hard > -0.05 && now.hard - before.hard < 0.33, `rhythm, ${label}`);
    }
  }
});

test('a standard level uses a few of its techniques in each piece', () => {
  const settings = {grade: 5, key: 'C', meter: '4/4', bars: 8};
  const found = Array.from({length: 40}, (_, seed) => heard(generate({...settings, seed})));
  assert.ok(found.every(names => names.length <= 4));
  assert.ok(new Set(found.map(names => names.join())).size > 10);
  assert.equal(new Set(found.flat()).size, 8);
});

test('a mix close to the level stays about as hard as the level', () => {
  const quick = (grade: number, techniques?: Technique[]) => average(Array.from({length: 40}, (_, seed) => {
    const {bars} = generate({grade, key: 'C', meter: '4/4', bars: 8, seed, techniques});
    return bars.flatMap(b => [...b.right, ...b.left]).filter(e => e.dur < 6).length;
  }));
  for (const grade of [4, 5, 8]) {
    const {techniques} = GRADES[grade];
    const standard = quick(grade);
    for (const off of ['chromatic', 'pairs', 'ties'] as const) {
      const mix = quick(grade, techniques.filter(t => t !== off));
      assert.ok(mix < standard * 1.3, `grade ${grade} without ${off}: ${mix}, not ${standard}`);
    }
    if (grade < 8) assert.ok(quick(grade, [...techniques, 'threes']) < standard * 1.3, `grade ${grade} with threes`);
  }
});

test('a mix always has the techniques added to the level, and a few chosen ones all come in', () => {
  for (let seed = 0; seed < 40; seed++) {
    const settings = {grade: 5, key: 'C', meter: '4/4', bars: 8, seed};
    const added = generate({...settings, techniques: [...GRADES[5].techniques, 'triplets']});
    assert.ok(!added.missing.includes('triplets'), `seed ${seed}`);
    assert.deepEqual(generate({...settings, techniques: ['sixteenths', 'syncopation', 'held']}).missing, []);
  }
});

test('sixteenth notes start as one beat in some Grade 3 pieces and grow from there', () => {
  const beats = [2, 3, 4, 5, 6, 7, 8].map(grade => {
    const counts = Array.from({length: 150}, (_, seed) => {
      const {bars} = generate({grade, key: 'C', meter: '4/4', bars: 8, seed});
      return bars.reduce((total, {right}) => {
        return total + new Set(right.filter(e => e.dur === 3).map(e => Math.floor(e.t / 12))).size;
      }, 0);
    });
    return {average: average(counts), most: Math.max(...counts), without: counts.filter(c => !c).length};
  });
  assert.equal(beats[0].most, 0);
  assert.ok(beats[1].most <= 2 && beats[1].without > 75, JSON.stringify(beats[1]));
  for (let i = 1; i < beats.length; i++) assert.ok(beats[i].average > beats[i - 1].average, JSON.stringify(beats));
});

test('the left hand has no sevenths up to Grade 3 and no bare ones after it', () => {
  let sevenths = 0;
  for (const grade of GRADES.keys()) {
    for (let seed = 0; seed < 100; seed++) {
      const techniques: Technique[] = ['dyad'];
      for (const settings of [{grade, seed}, {grade, seed, techniques}]) {
        const {key, bars} = generate({...settings, key: 'C', meter: '4/4', bars: 8});
        for (const {chords, left} of bars) {
          const hasSeventh = chords.some(c => c.tones.length > 3);
          // A still hand reaches only two notes of a plain dominant, so a mix can add the seventh to the chord.
          if (grade < 4 && !('techniques' in settings)) assert.ok(!hasSeventh, `grade ${grade} seed ${seed}`);
          if (!hasSeventh || chords.length > 1) continue;
          sevenths++;
          const pairs = left.filter(e => e.dur === 48 && e.notes.length === 2);
          for (const {notes} of pairs) {
            const roles = notes.map(n => chords[0].tones.indexOf(degreeOf(key, n.step)));
            assert.ok(!roles.includes(3) || roles.includes(1), `grade ${grade} seed ${seed}: ${roles}`);
          }
        }
      }
    }
  }
  assert.ok(sevenths > 100);
});

test('the hands almost never meet on a second, a seventh or a ninth', () => {
  for (const texture of ['patterns', 'chords', 'line'] as const) {
    for (const grade of [1, 2, 3, 4, 5, 6, 7]) {
      let meetings = 0;
      let harsh = 0;
      for (let seed = 0; seed < 60; seed++) {
        const {key, bars} = generate({texture, grade, key: 'C', meter: '4/4', bars: 8, seed});
        for (const {left, right} of bars) {
          for (const {t, notes} of right.filter(e => e.notes.length)) {
            const under = left.find(e => e.t === t && e.notes.length);
            if (!under) continue;
            meetings++;
            const gaps = notes.flatMap(n => under.notes.map(u => (semitone(key, n) - semitone(key, u)) % 12));
            if (gaps.some(gap => [1, 2, 10, 11].includes(gap))) harsh++;
          }
        }
      }
      assert.ok(harsh / meetings < 0.02, `${texture} grade ${grade}: ${harsh} of ${meetings}`);
    }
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
  assert.match(abc, /\[V:RH\] !1!C4 F4 !3!=F4 F4\|\]/);
  assert.match(abc, /\[V:LH\]z16\|\]/);
  assert.deepEqual(splitLength(0, 54, METERS['9/8']), [36, 18]);
  assert.deepEqual(splitLength(0, 60, METERS['5/4']), [36, 24]);
});

test('at Grades 3 and 4 the hands move one at a time, and only a little', () => {
  for (const [grade, furthest] of [[3, 2], [4, 3]]) {
    for (const texture of ['patterns', 'line', 'chords'] as const) {
      const moved = {right: 0, left: 0};
      for (let seed = 0; seed < 100; seed++) {
        const {bars} = generate({grade, texture, key: 'G', meter: '4/4', bars: 16, seed});
        bars.slice(1).forEach((bar, i) => {
          const shift = (hand: 'right' | 'left') => bar[hand][0].position[0] - bars[i][hand][0].position[0];
          const [right, left] = [Math.abs(shift('right')), Math.abs(shift('left'))];
          assert.ok(!right || !left, `${texture} grade ${grade} seed ${seed}: both hands move in bar ${i + 2}`);
          assert.ok(right <= furthest && left <= 3, `${texture} grade ${grade} seed ${seed}: ${right}, ${left}`);
          if (right) moved.right++;
          if (left) moved.left++;
        });
      }
      assert.ok(moved.right > 100 && moved.left > 50, `${texture} grade ${grade}: ${JSON.stringify(moved)}`);
    }
  }
});

test('repeated notes are common up to Grade 2 and slowly disappear after it', () => {
  for (const instrument of ['piano', 'guitar'] as const) {
    const shares = GRADES.map((_, grade) => {
      let moves = 0;
      let repeats = 0;
      for (let seed = 0; seed < 100; seed++) {
        const {bars} = generate({instrument, grade, key: 'C', meter: '4/4', bars: 8, seed});
        const events = bars.flatMap(b => b.right);
        events.slice(1).forEach(({notes}, i) => {
          if (!notes.length || !events[i].notes.length || events[i].tie) return;
          moves++;
          if (notes.at(-1)!.step === events[i].notes.at(-1)!.step) repeats++;
        });
      }
      return repeats / moves;
    });
    const label = `${instrument}: ${shares.map(s => s.toFixed(2))}`;
    assert.ok(shares[2] > 0.1 && shares[3] < shares[2] && shares[5] < 0.1 && shares[8] < 0.05, label);
    for (let i = 4; i < 9; i++) assert.ok(shares[i] < shares[i - 1] + 0.01, label);
  }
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
        const inMelody = LEVELS[instrument][grade].techniques.filter(t => !(t in ACCOMPANIMENTS) && t !== 'bass');
        const leftOut = Math.max(inMelody.length - Math.max(grade - 1, 1), 0);
        if (piece.missing.length > leftOut) missing++;
        count++;
      }
    }
  }
  assert.ok(missing / count < 0.02, `${missing} of ${count} pieces miss a technique`);
});

test('a piece names the chosen techniques it lacks', () => {
  for (let seed = 0; seed < 300; seed++) {
    const instrument = seed % 2 ? 'guitar' as const : 'piano' as const;
    const {techniques} = LEVELS[instrument][8];
    const mix = seed % 3 ? techniques.filter(t => t !== 'syncopation') : undefined;
    const piece = generate({instrument, grade: 8, key: 'G', meter: '4/4', bars: 8, seed, techniques: mix});
    const melody = piece.bars.flatMap(b => b.right);
    assert.equal(piece.missing.includes('triplets'), !melody.some(e => e.triplet), `triplets, seed ${seed}`);
    assert.equal(piece.missing.includes('ties'), !melody.some(e => e.tie), `ties, seed ${seed}`);
    assert.equal(piece.missing.includes('threes'), !melody.some(e => e.notes.length === 3), `threes, seed ${seed}`);
  }
});
