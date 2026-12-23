import assert from 'node:assert/strict';
import {test} from 'node:test';
import {generate, type Event, type Piece} from '../src/generate.ts';
import {GRADES} from '../src/grades.ts';
import {degreeOf, isTone, KEYS, semitone} from '../src/theory.ts';

const average = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const sounding = (events: Event[], t: number) => events.find(e => e.t <= t && t < e.t + e.dur)?.notes ?? [];

function* textured(texture: 'line' | 'chords'): Generator<Piece> {
  let seed = 0;
  for (const grade of GRADES.keys()) {
    for (const key of Object.keys(KEYS)) {
      for (const meter of ['3/4', '4/4', '6/8']) yield generate({grade, key, meter, bars: 8, seed: seed++, texture});
    }
  }
}

test('a Bach-style left hand is a melody that agrees with the right', () => {
  const counts = {meetings: 0, clashes: 0, perfects: 0, outside: 0, unresolved: 0};
  for (const piece of textured('line')) {
    const {key, bars} = piece;
    for (const {left, right, chords} of bars) {
      assert.ok(left.every(e => e.notes.length <= 1));
      const times = [...new Set([...left, ...right].map(e => e.t))].sort((a, b) => a - b);
      let before: number[] = [];
      for (const t of times) {
        const [low] = sounding(left, t);
        const high = sounding(right, t).at(-1);
        if (!low || !high) continue;
        counts.meetings++;
        const gap = (semitone(key, high) - semitone(key, low)) % 12;
        if (gap === 1 || gap === 11) counts.clashes++;
        const [oldLow, oldHigh, oldGap] = before;
        const isPerfect = gap === oldGap && (gap === 0 || gap === 7);
        if (isPerfect && oldLow !== low.step && oldHigh !== high.step) counts.perfects++;
        before = [low.step, high.step, gap];
      }
      const line = left.filter(e => e.notes.length);
      line.slice(0, -1).forEach((e, n) => {
        const chord = e.t < piece.meter.beats.slice(0, piece.meter.split).reduce((a, b) => a + b, 0)
          ? chords[0] : chords.at(-1)!;
        if (isTone(key, chord, e.notes[0].step)) return;
        counts.outside++;
        if (Math.abs(line[n + 1].notes[0].step - e.notes[0].step) !== 1) counts.unresolved++;
      });
    }
  }
  assert.ok(counts.clashes / counts.meetings < 0.01);
  assert.ok(counts.perfects / counts.meetings < 0.01);
  assert.ok(counts.unresolved / counts.outside < 0.01);
});

test('a Bach-style left hand echoes the right in a few pieces', () => {
  let pieces = 0;
  let alike = 0;
  let steps = 0;
  const count = 300;
  for (let seed = 0; seed < count; seed++) {
    const {bars} = generate({texture: 'line', grade: 3, key: 'C', meter: '4/4', bars: 8, seed});
    const rhythm = (events: Event[]) => events.map(e => `${e.dur}${!e.notes.length}`).join();
    const leaps = (events: Event[]) => {
      const heights = events.flatMap(e => e.notes.at(-1)?.step ?? []);
      return heights.slice(1).map((h, i) => Math.sign(h - heights[i]));
    };
    const echoes = bars.slice(1).flatMap(({left}, i) => {
      const {right} = bars[i];
      return right.length > 4 && rhythm(left) === rhythm(right) ? [[leaps(left), leaps(right)]] : [];
    });
    if (echoes.length) pieces++;
    for (const [echo, call] of echoes) {
      steps += call.length;
      alike += call.filter((leap, i) => leap === echo[i]).length;
    }
  }
  assert.ok(pieces / count > 0.05 && pieces / count < 0.3, `${pieces} of ${count} pieces have an echo`);
  assert.ok(alike / steps > 0.6, `${alike} of ${steps} steps go the same way`);
});

test('a full-chord left hand has whole chords, pauses and varied rhythms, and moves smoothly', () => {
  let travel = 0;
  let changes = 0;
  let pieces = 0;
  let paused = 0;
  let rhythms = 0;
  for (const {key, bars} of textured('chords')) {
    pieces++;
    if (bars.some(b => b.left.some(e => !e.notes.length))) paused++;
    rhythms += new Set(bars.map(b => b.left.map(e => `${e.dur}${e.notes.length > 0}`).join())).size;
    const shapes = bars.flatMap(b => b.left.map(e => e.notes.map(n => n.step))).filter(s => s.length);
    for (const [i, shape] of shapes.entries()) {
      assert.ok(new Set(shape.map(s => degreeOf(key, s))).size >= 3);
      if (!i || shape.join() === shapes[i - 1].join()) continue;
      travel += Math.abs(average(shape) - average(shapes[i - 1]));
      changes++;
    }
  }
  assert.ok(travel / changes < 2);
  assert.ok(paused / pieces > 0.85, `${paused}/${pieces} pieces have a pause`);
  assert.ok(rhythms / pieces > 3, `${rhythms / pieces} rhythms per piece`);
});
