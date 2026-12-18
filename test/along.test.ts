import assert from 'node:assert/strict';
import {test} from 'node:test';
import {leewayOf, PlayAlong, secondsOf, steadyGap, type Hit} from '../src/along.ts';
import {Ear} from '../src/ear.ts';
import {Random} from '../src/random.ts';
import {QUARTER} from '../src/theory.ts';

const RATE = 48000;

/** Plucked notes with fading partials, each starting at its own time. A note stops when its pitch starts again */
function play(notes: {pitch: number; at: number}[], seconds: number): Float32Array {
  const random = new Random(2);
  const sound = new Float32Array(Math.round(RATE * seconds)).map(() => (random.next() - 0.5) * 0.001);
  notes.forEach(({pitch, at}, i) => {
    const start = Math.round(at * RATE);
    const hz = 440 * 2 ** ((pitch - 69) / 12);
    const next = notes.find((note, k) => k > i && note.pitch === pitch);
    const end = Math.min(next ? Math.round((next.at - 0.015) * RATE) : sound.length, sound.length);
    for (let s = start; s < end; s++) {
      const t = (s - start) / RATE;
      for (let n = 1; n <= 10 && n * hz < 8000; n++) {
        sound[s] += (0.3 * Math.sin(2 * Math.PI * n * hz * t) * Math.exp(-t * (1.5 + n * 0.8))) / n;
      }
      sound[s] += 0.3 * (random.next() - 0.5) * Math.exp(-t * 400);
    }
  });
  return sound;
}

function listen(along: PlayAlong, sound: Float32Array): Hit[] {
  const ear = new Ear(RATE);
  const hits: Hit[] = [];
  for (let end = ear.size; end <= sound.length; end += 800) {
    const time = end / RATE;
    const {pluck} = ear.hear(sound.subarray(end - ear.size, end), time);
    const hit = pluck && along.judge(pluck, time);
    if (hit) hits.push(hit);
    along.close(time);
  }
  return hits;
}

const MELODY = [57, 60, 62, 64, 65, 64, 62, 60];
/** One note a beat at 60 a minute, from second 1 */
const TIMES = MELODY.map((_, i) => 1 + i);

test('play along: notes on the beat are on time', () => {
  const along = new PlayAlong(MELODY.map(p => [p]), TIMES, 0.1);
  const hits = listen(along, play(MELODY.map((pitch, i) => ({pitch, at: TIMES[i] + (i % 2 ? 0.02 : -0.02)})), 10));
  assert.deepEqual(hits.map(h => h.timing), MELODY.map(() => 'on-time'));
  assert.ok(along.isDone);
  assert.equal(along.follower.missed.size, 0);
  for (const [step, offset] of along.offsets) assert.ok(Math.abs(offset - (step % 2 ? 0.02 : -0.02)) < 0.03);
});

test('play along: early and late notes count as right and say which way they were off', () => {
  const offsets = [0, -0.25, 0, 0.25, 0, -0.3, 0.3, 0];
  const along = new PlayAlong(MELODY.map(p => [p]), TIMES, 0.1);
  const hits = listen(along, play(MELODY.map((pitch, i) => ({pitch, at: TIMES[i] + offsets[i]})), 10));
  const expected = offsets.map(o => (o < 0 ? 'early' : o > 0 ? 'late' : 'on-time'));
  assert.deepEqual(hits.map(h => h.timing), expected);
  assert.ok(hits.every(h => h.isRight));
});

test('play along: a note left out is missed, and the music moves on to the notes after it', () => {
  const along = new PlayAlong(MELODY.map(p => [p]), TIMES, 0.1);
  const played = MELODY.map((pitch, i) => ({pitch, at: TIMES[i]})).filter((_, i) => i !== 2 && i !== 5);
  const hits = listen(along, play(played, 10));
  assert.deepEqual(hits.map(h => h.step), [0, 1, 3, 4, 6, 7]);
  assert.deepEqual([...along.unplayed].sort(), [2, 5]);
  assert.deepEqual([...along.follower.missed].sort(), [2, 5]);
  assert.ok(along.isDone);
});

test('play along: a wrong note is named and marked, and the next note still counts', () => {
  const along = new PlayAlong(MELODY.map(p => [p]), TIMES, 0.1);
  const played = MELODY.map((pitch, i) => ({pitch: i === 3 ? 66 : pitch, at: TIMES[i]}));
  const hits = listen(along, play(played, 10));
  const wrong = hits.filter(h => !h.isRight);
  assert.deepEqual(wrong.map(h => [h.step, h.pitch]), [[3, 66]]);
  assert.deepEqual([...along.follower.missed], [3]);
  assert.equal(along.unplayed.size, 0);
  assert.deepEqual(hits.filter(h => h.isRight).map(h => h.step), [0, 1, 2, 4, 5, 6, 7]);
});

test('play along: a note played again after its moment does not count against the next step', () => {
  const along = new PlayAlong([[57], [60]], [1, 2], 0.1);
  const hits = listen(along, play([{pitch: 57, at: 1}, {pitch: 57, at: 1.4}, {pitch: 60, at: 2}], 4));
  assert.deepEqual(hits.map(h => [h.step, h.isRight, h.timing]), [[0, true, 'on-time'], [1, true, 'on-time']]);
});

test('play along: silence leaves every step unplayed once its moment has passed', () => {
  const along = new PlayAlong(MELODY.map(p => [p]), TIMES, 0.1);
  assert.deepEqual(along.close(1.2), []);
  assert.deepEqual(along.close(3.3), [0, 1]);
  assert.deepEqual(along.close(20), [2, 3, 4, 5, 6, 7]);
  assert.equal(along.unplayed.size, MELODY.length);
  assert.ok(along.isDone);
});

test('play along: keys of a MIDI keyboard are timed from the first key of the step', () => {
  const along = new PlayAlong([[60], [64, 67], [62]], [1, 2, 3], 0.1);
  const first = along.press(60, 1.03);
  assert.deepEqual([first?.isRight, first?.step, first?.timing], [true, 0, 'on-time']);
  assert.ok(Math.abs(first!.offset! - 0.03) < 1e-9);
  assert.equal(along.press(64, 1.75), null);
  const chord = along.press(67, 1.79);
  assert.equal(chord?.timing, 'early');
  assert.ok(Math.abs(chord!.offset! + 0.25) < 1e-9);
  // The next key is so late that it is nearer to the step after it, which it is wrong for
  assert.deepEqual(along.press(65, 3.02), {isRight: false, pitch: 65, step: 2});
});

test('play along: the leeway shrinks between notes that are close together', () => {
  const ticks = [0, QUARTER, QUARTER * 1.25, QUARTER * 2];
  const along = new PlayAlong(ticks.map(() => [60]), secondsOf(ticks, 120), 0.12);
  // A quarter at 120 lasts 0.5 s and a sixteenth 0.125 s.
  assert.ok(Math.abs(along.leewayAt(0) - 0.12) < 1e-9);
  assert.ok(Math.abs(along.leewayAt(1) - 0.35 * 0.125) < 1e-9);
  assert.ok(along.leewayAt(2) >= 0.04);
  assert.ok(leewayOf(0) > leewayOf(8));
});

test('play along: a steady gap shows when most notes are off by about the same amount', () => {
  assert.equal(steadyGap([0.18, 0.2, 0.16, 0.22, 0.19, 0.21, 0.19], 0.12), 0.19);
  assert.equal(steadyGap([-0.2, -0.18, -0.22, -0.19, -0.21, -0.2], 0.12), -0.2);
});

test('play along: no steady gap from few, small or scattered offsets', () => {
  assert.equal(steadyGap([0.2, 0.2, 0.2], 0.12), null);
  assert.equal(steadyGap([0.02, -0.03, 0.05, 0.01, -0.02, 0.04], 0.12), null);
  assert.equal(steadyGap([0.2, -0.2, 0.25, -0.15, 0.3, -0.25], 0.12), null);
  assert.equal(steadyGap([0.15, 0.4, 0.25, 0.6, 0.2, 0.5, 0.3], 0.12), null);
});
