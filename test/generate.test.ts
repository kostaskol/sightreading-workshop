import assert from 'node:assert/strict';
import {test} from 'node:test';
import {finger, fitSheet, splitLength, toAbc} from '../src/abc.ts';
import {BAR_COUNTS, generate, type Event, type Piece} from '../src/generate.ts';
import {GRADES} from '../src/grades.ts';
import {barLength, degreeOf, dominantOf, isTone, KEYS, METERS, semitone} from '../src/theory.ts';

function* pieces(): Generator<{piece: Piece; grade: number; label: string}> {
  let seed = 0;
  for (let grade = 0; grade < GRADES.length; grade++) {
    for (const key of Object.keys(KEYS)) {
      for (const meter of Object.keys(METERS)) {
        const bars = BAR_COUNTS[seed % BAR_COUNTS.length];
        const settings = {grade, key, meter, bars, seed: seed++};
        yield {piece: generate(settings), grade, label: JSON.stringify(settings)};
      }
    }
  }
}

const sounding = (events: Event[], t: number) => events.find(e => e.t <= t && t < e.t + e.dur)?.notes ?? [];

test('every setting gives full bars, reachable notes and a proper ending', () => {
  for (const {piece, grade, label} of pieces()) {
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
    if (grade < 3) {
      for (const hand of ['right', 'left'] as const) {
        const used = new Set(bars.flatMap(b => b[hand].flatMap(e => e.notes.map(n => n.step))));
        assert.ok(Math.max(...used) - Math.min(...used) <= 4, `left five-finger position ${label}`);
      }
    }
    if (grade < 2) assert.ok(bars.every(b => !b.right.length || !b.left.length), `hands overlap ${label}`);
  }
});

test('dissonance stays rare and resolves by step', () => {
  let beats = 0;
  let clashes = 0;
  let passing = 0;
  let unresolved = 0;
  for (const {piece} of pieces()) {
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
  console.log(results.map((r, i) => `${GRADES[i].name}: ${r.notes / 960} notes/bar, ${r.moves / 60} moves`).join('\n'));
  for (let i = 2; i < results.length; i++) assert.ok(results[i].notes > results[i - 1].notes, `grade ${i} notes`);
  for (let i = 3; i < results.length; i++) assert.ok(results[i].moves > results[i - 1].moves, `grade ${i} moves`);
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
  const abc = toAbc({key: KEYS.G, meter: METERS['4/4'], bars: [bar]}, 'G', '4/4', {barsPerLine: 4, fingers: true});
  assert.match(abc, /\[V:RH\] !1!C4 F4 =F4 F4\|\]/);
  assert.match(abc, /\[V:LH\]z16\|\]/);
  assert.equal(finger(17, [17, 21], 'left'), 5);
  assert.equal(finger(21, [17, 21], 'left'), 1);
  assert.deepEqual(splitLength(0, 54, METERS['9/8']), [36, 18]);
  assert.deepEqual(splitLength(0, 60, METERS['5/4']), [36, 24]);
});

test('the sheet is as large as the screen allows and never too small to read', () => {
  const settings = {grade: 3, key: 'G', meter: '3/4', seed: 26};
  const short = generate({...settings, bars: 8});
  const long = generate({...settings, bars: 32});

  assert.equal(fitSheet(short, 10_000, 10_000).scale, 2);
  assert.equal(fitSheet(short, 330, 600).barsPerLine, 1);
  for (const [width, height] of [[330, 600], [750, 900], [1340, 700]]) {
    assert.ok(fitSheet(long, width, height).scale >= 0.8, `${width}x${height}`);
  }
});
