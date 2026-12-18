import assert from 'node:assert/strict';
import {test} from 'node:test';
import {Ear} from '../src/ear.ts';
import {Follower, melodyOf, type Verdict} from '../src/follow.ts';
import {generate} from '../src/generate.ts';
import {STRINGS} from '../src/guitar.ts';
import {Random} from '../src/random.ts';

const RATE = 48000;

/** Plucks that all ring on, like open strings. Each one is a sum of fading partials with a short noise at the start. */
function play(pitches: number[], gap: number, loudness = 0.3): Float32Array {
  const random = new Random(1);
  const sound = new Float32Array(RATE * (gap * pitches.length + 1)).map(() => (random.next() - 0.5) * 0.001);
  pitches.forEach((pitch, i) => {
    const start = Math.round((0.5 + i * gap) * RATE);
    const hz = 440 * 2 ** ((pitch - 69) / 12);
    // The same string cannot ring twice.
    const next = pitches.indexOf(pitch, i + 1);
    const end = next < 0 ? sound.length : Math.round((0.485 + next * gap) * RATE);
    for (let s = start; s < Math.min(end, sound.length); s++) {
      const t = (s - start) / RATE;
      for (let n = 1; n <= 10 && n * hz < 8000; n++) {
        sound[s] += (loudness * Math.sin(2 * Math.PI * n * hz * t) * Math.exp(-t * (1.5 + n * 0.8))) / n;
      }
      sound[s] += loudness * (random.next() - 0.5) * Math.exp(-t * 400);
    }
  });
  return sound;
}

function judge(sound: Float32Array, notes: number[]): {follower: Follower; verdicts: Verdict[]} {
  const ear = new Ear(RATE);
  const follower = new Follower(notes);
  const verdicts: Verdict[] = [];
  for (let end = ear.size; end <= sound.length; end += 800) {
    const {pluck} = ear.hear(sound.subarray(end - ear.size, end), end / RATE);
    const verdict = pluck && follower.judge(pluck, end / RATE);
    if (verdict) verdicts.push(verdict);
  }
  return {follower, verdicts};
}

test('listening: a right melody passes, also while every string rings', () => {
  const scale = [...STRINGS, 60, 62, 64, 65, 67, 69, 71, 72, 74, 76];
  for (const loudness of [0.3, 0.02]) {
    const {follower, verdicts} = judge(play(scale, 0.4, loudness), scale);
    assert.equal(follower.at, scale.length);
    assert.equal(follower.missed.size, 0);
    assert.ok(verdicts.every(v => v.isRight));
  }
});

test('listening: a repeated note must be played again', () => {
  const notes = [64, 64, 64, 67];
  assert.equal(judge(play(notes, 0.4), notes).follower.at, 4);
  assert.equal(judge(play([64], 0.4), notes).follower.at, 1);
});

test('listening: a wrong note does not move on and is marked', () => {
  for (const wrong of [61, 59, 65, 72, 48]) {
    const {follower, verdicts} = judge(play([57, wrong, 60, 62], 0.5), [57, 60, 62]);
    assert.deepEqual(verdicts.map(v => v.isRight), [true, false, true, true], `played ${wrong}`);
    assert.equal(verdicts[1].pitch, wrong);
    assert.deepEqual([...follower.missed], [1]);
  }
});

test('listening: noise is not a note', () => {
  const random = new Random(4);
  const noise = new Float32Array(RATE * 10).map(() => (random.next() - 0.5) * 0.05);
  assert.deepEqual(judge(noise, [40, 52, 64]).verdicts, []);
});

test('listening: melodies only, with tied notes as one note', () => {
  const settings = {instrument: 'guitar' as const, key: 'G', meter: '4/4', bars: 8};
  for (let seed = 0; seed < 50; seed++) {
    assert.ok(melodyOf(generate({...settings, grade: seed % 4, seed})));
    const piece = generate({...settings, grade: 2, seed, techniques: ['ties']});
    const events = piece.bars.flatMap(b => b.right);
    const ties = events.filter(e => e.tie).length;
    assert.equal(melodyOf(piece)!.length, events.filter(e => e.notes.length).length - ties);
  }
  assert.equal(melodyOf(generate({...settings, grade: 2, seed: 1, techniques: ['bass']})), null);
});
