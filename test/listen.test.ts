import assert from 'node:assert/strict';
import {test} from 'node:test';
import {Ear} from '../src/ear.ts';
import {Follower, keyOf, stepsOf, type Verdict} from '../src/follow.ts';
import {generate} from '../src/generate.ts';
import {STRINGS} from '../src/guitar.ts';
import {Random} from '../src/random.ts';
import {semitone} from '../src/theory.ts';

const RATE = 48000;

interface Sound {
  /** Seconds between two steps */
  gap: number;
  loudness?: number;
  /** Loudness of the hiss of the room */
  hiss?: number;
  /** Seconds between the notes of one step */
  spread?: number;
  /** How far stiff strings, as on a piano, push the partials sharp */
  stiff?: number;
  /** How fast the higher partials get weaker. 2 is close to a piano */
  fade?: number;
}

/**
 * Notes that ring on, like open strings. Each one is a sum of fading partials with a short noise at the start
 * The notes of one step start together
 */
function play(steps: number[][], options: Sound): Float32Array {
  const {gap, loudness = 0.3, hiss = 0.001, spread = 0, stiff = 0, fade = 1} = options;
  const random = new Random(1);
  const sound = new Float32Array(RATE * (gap * steps.length + 1)).map(() => (random.next() - 0.5) * hiss);
  const notes = steps.flatMap((step, i) => step.map((pitch, j) => ({pitch, at: 0.5 + i * gap + j * spread})));
  notes.forEach(({pitch, at}, i) => {
    const start = Math.round(at * RATE);
    const hz = 440 * 2 ** ((pitch - 69) / 12);
    // The same string cannot ring twice.
    const next = notes.find((note, k) => k > i && note.pitch === pitch);
    const end = next ? Math.round((next.at - 0.015) * RATE) : sound.length;
    for (let s = start; s < Math.min(end, sound.length); s++) {
      const t = (s - start) / RATE;
      for (let n = 1; n <= 10 && n * hz < 8000; n++) {
        const partial = n * hz * Math.sqrt(1 + stiff * n * n);
        sound[s] += (loudness * Math.sin(2 * Math.PI * partial * t) * Math.exp(-t * (1.5 + n * 0.8))) / n ** fade;
      }
      sound[s] += loudness * (random.next() - 0.5) * Math.exp(-t * 400);
    }
  });
  return sound;
}

function judge(sound: Float32Array, notes: number[][]): {follower: Follower; verdicts: Verdict[]} {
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

const single = (pitches: number[]) => pitches.map(pitch => [pitch]);

test('listening: a right melody passes, also while every string rings', () => {
  const scale = single([...STRINGS, 60, 62, 64, 65, 67, 69, 71, 72, 74, 76]);
  for (const loudness of [0.3, 0.02]) {
    const {follower, verdicts} = judge(play(scale, {gap: 0.4, loudness}), scale);
    assert.equal(follower.at, scale.length);
    assert.equal(follower.missed.size, 0);
    assert.ok(verdicts.every(v => v.isRight));
  }
});

test('listening: a repeated note must be played again', () => {
  const notes = single([64, 64, 64, 67]);
  assert.equal(judge(play(notes, {gap: 0.4}), notes).follower.at, 4);
  assert.equal(judge(play([[64]], {gap: 0.4}), notes).follower.at, 1);
});

test('listening: a wrong note does not move on and is marked', () => {
  for (const wrong of [61, 59, 65, 72, 48]) {
    const {follower, verdicts} = judge(play(single([57, wrong, 60, 62]), {gap: 0.5}), single([57, 60, 62]));
    assert.deepEqual(verdicts.map(v => v.isRight), [true, false, true, true], `played ${wrong}`);
    assert.equal(verdicts[1].pitch, wrong);
    assert.deepEqual([...follower.missed], [1]);
  }
});

test('listening: noise is not a note', () => {
  const random = new Random(4);
  const noise = new Float32Array(RATE * 10).map(() => (random.next() - 0.5) * 0.05);
  assert.deepEqual(judge(noise, single([40, 52, 64])).verdicts, []);
});

test('listening: a melody passes through a microphone in a room that hisses', () => {
  const scale = single([52, 55, 57, 59, 60, 62, 64, 65, 67, 69, 71, 72]);
  const {follower, verdicts} = judge(play(scale, {gap: 0.4, loudness: 0.06, hiss: 0.02}), scale);
  assert.equal(follower.at, scale.length);
  assert.ok(verdicts.every(v => v.isRight));
});

test('listening: the whole range of the piano passes, with stiff strings', () => {
  const notes = single([35, 38, 43, 48, 53, 58, 63, 68, 73, 78, 83, 88, 93]);
  const {follower, verdicts} = judge(play(notes, {gap: 0.45, stiff: 0.0004}), notes);
  assert.equal(follower.at, notes.length);
  assert.ok(verdicts.every(v => v.isRight));
});

const CHORDS = [[48, 52, 55], [50, 53, 57], [43, 59, 62, 67], [36, 48, 64], [45, 60], [41, 57, 60, 65]];

test('listening: chords pass, also when their notes start a little apart', () => {
  for (const spread of [0, 0.02, 0.04]) {
    const {follower, verdicts} = judge(play(CHORDS, {gap: 0.5, spread}), CHORDS);
    assert.equal(follower.at, CHORDS.length, `notes ${spread} s apart`);
    assert.ok(verdicts.every(v => v.isRight));
  }
});

test('listening: a chord with one wrong note does not move on and names the wrong note', () => {
  const played = [[48, 52, 55], [50, 54, 57], [50, 53, 57]];
  const {follower, verdicts} = judge(play(played, {gap: 0.5}), CHORDS);
  assert.deepEqual(verdicts.map(v => [v.isRight, v.pitch]), [[true, 48], [false, 54], [true, 50]]);
  assert.deepEqual([...follower.missed], [1]);
});

test('listening: a chord with a note left out waits for that note', () => {
  const {follower, verdicts} = judge(play([[48, 52, 55], [50, 57]], {gap: 0.5}), CHORDS);
  assert.equal(follower.at, 1);
  assert.equal(verdicts.length, 1);
});

test('listening: a note that still rings from the step before counts in a chord without being played again', () => {
  const steps = [[48, 52, 55], [48, 52, 57]];
  assert.equal(judge(play([[48, 52, 55], [57]], {gap: 0.5}), steps).follower.at, 2);
  assert.equal(judge(play(steps, {gap: 0.5}), steps).follower.at, 2);
});

test('listening: a chord passes when its upper note starts on a weak partial of a lower note', () => {
  for (const chord of [[48, 72], [50, 74], [50, 78], [47, 50, 78]]) {
    const steps = [[60], chord];
    assert.equal(judge(play(steps, {gap: 0.6, stiff: 0.0003, fade: 2}), steps).follower.at, 2, `${chord}`);
  }
});

test('listening: the notes of a chord can come one after another', () => {
  assert.equal(judge(play(single([48, 52, 55, 50, 53, 57]), {gap: 0.4}), CHORDS).follower.at, 2);
});

test('listening: notes that start together are one step, and tied notes start no step', () => {
  const settings = {key: 'G', meter: '4/4', bars: 8};
  for (let seed = 0; seed < 50; seed++) {
    const piece = generate({...settings, instrument: 'guitar', grade: 2, seed, techniques: ['ties']});
    const events = piece.bars.flatMap(b => b.right);
    const ties = events.filter(e => e.tie).length;
    const steps = stepsOf(piece);
    assert.equal(steps.length, events.filter(e => e.notes.length).length - ties);
    assert.ok(steps.every(step => step.pitches.length === 1 && String(step.hands) === 'right'));
  }
  const piano = generate({...settings, instrument: 'piano', grade: 5, seed: 1});
  const starts = new Set<number>();
  piano.bars.forEach((bar, i) => {
    for (const hand of [bar.right, bar.left]) {
      hand.forEach((e, k) => e.notes.length && !hand[k - 1]?.tie && starts.add(i * 1000 + e.t));
    }
  });
  const steps = stepsOf(piano);
  assert.equal(steps.length, starts.size);
  assert.ok(steps.some(step => step.hands.length === 2));
  assert.ok(steps.every(step => step.pitches.every((pitch, i) => i === 0 || pitch > step.pitches[i - 1])));
});

test('listening: piano pitches are the written ones and guitar pitches sound an octave lower', () => {
  const settings = {key: 'C', meter: '4/4', bars: 8, grade: 2, seed: 3};
  const written = (instrument: 'piano' | 'guitar') => {
    const piece = generate({...settings, instrument});
    const first = piece.bars.flatMap(b => b.right).find(e => e.notes.length)!.notes[0];
    // Step 28 is middle C, MIDI pitch 60
    return {sounding: stepsOf(piece)[0].pitches.at(-1)!, midi: 60 + semitone(piece.key, first) - 48};
  };
  const piano = written('piano');
  assert.equal(piano.sounding, piano.midi);
  const guitar = written('guitar');
  assert.equal(guitar.sounding, guitar.midi - 12);
});

test('keys: a step passes when all its keys are pressed, and a wrong key names it and marks the step', () => {
  const follower = new Follower([[60], [64, 67]]);
  assert.deepEqual(follower.press(60, 0), {isRight: true, pitch: 60});
  assert.equal(follower.press(64, 1), null);
  assert.deepEqual(follower.press(65, 1.01), {isRight: false, pitch: 65});
  assert.equal(follower.press(67, 2), null);
  assert.deepEqual(follower.press(64, 2.05), {isRight: true, pitch: 64});
  assert.equal(follower.press(60, 3), null);
  assert.deepEqual([...follower.missed], [1]);
});

test('keys: the keys of a chord must go down together, and keys too far apart are no mistake', () => {
  const follower = new Follower([[64, 67]]);
  assert.equal(follower.press(64, 1), null);
  assert.deepEqual(follower.press(67, 1.25), {isRight: false, pitch: 67, isApart: true});
  assert.deepEqual(follower.press(64, 2), {isRight: false, pitch: 64, isApart: true});
  assert.deepEqual(follower.press(67, 2.07), {isRight: true, pitch: 64});
  assert.equal(follower.missed.size, 0);
});

test('keys: a MIDI message gives the pitch of a pressed key only', () => {
  assert.equal(keyOf(new Uint8Array([0x90, 60, 100])), 60);
  assert.equal(keyOf(new Uint8Array([0x93, 61, 1])), 61);
  assert.equal(keyOf(new Uint8Array([0x90, 60, 0])), null);
  assert.equal(keyOf(new Uint8Array([0x80, 60, 64])), null);
  assert.equal(keyOf(new Uint8Array([0xfe])), null);
});
