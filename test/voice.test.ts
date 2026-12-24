import assert from 'node:assert/strict';
import {test} from 'node:test';
import {toAbc} from '../src/abc.ts';
import {PlayAlong} from '../src/along.ts';
import {backingOf} from '../src/backing.ts';
import {Follower, stepsOf, type Verdict} from '../src/follow.ts';
import {generate} from '../src/generate.ts';
import {GRADES, LEVELS} from '../src/grades.ts';
import {Random} from '../src/random.ts';
import {barLength, degreeOf, KEYS, METERS, semitone} from '../src/theory.ts';
import {VoiceEar} from '../src/voice.ts';

const RATE = 48000;

const pieces = GRADES.flatMap((_, grade) => Object.keys(KEYS).flatMap((key, k) => {
  return Object.keys(METERS).filter((_, m) => (k + m) % 4 === 0).map((meter, m) => {
    const settings = {instrument: 'voice', grade, key, meter, bars: 8, seed: k * 20 + m} as const;
    return {grade, piece: generate(settings), label: JSON.stringify(settings)};
  });
}));

test('voice: every tune is one line in a range that people can sing, and ends on the key note', () => {
  for (const {grade, piece, label} of pieces) {
    const events = piece.bars.flatMap(b => b.right).filter(e => e.notes.length);
    assert.ok(piece.bars.every(b => !b.left.length && b.right.length), label);
    assert.ok(events.every(e => e.notes.length === 1), label);
    const heights = events.map(e => e.notes[0].step);
    assert.ok(Math.min(...heights) >= 28 && Math.max(...heights) <= 38, label);
    assert.ok(Math.max(...heights) - Math.min(...heights) < LEVELS.voice[grade].reach, label);
    assert.equal(degreeOf(piece.key, heights.at(-1)!), 0, label);
    const abc = toAbc(piece, 'C', '4/4', {barsPerLine: 4, fingers: true});
    assert.doesNotMatch(abc, /V:LH|![0-5]!|"\^/, label);
  }
});

test('voice: jumps stay within the limit of the level, and no note comes four times in a row', () => {
  const widest = [1, 2, 3, 3, 4, 4, 7, 7, 7];
  for (const {grade, piece, label} of pieces) {
    const events = piece.bars.flatMap(b => b.right).filter(e => e.notes.length);
    const heights = events.filter((_, i) => !events[i - 1]?.tie).map(e => e.notes[0].step);
    const jumps = heights.slice(1).map((step, i) => Math.abs(step - heights[i]));
    assert.ok(Math.max(...jumps) <= widest[grade], label);
    assert.doesNotMatch(jumps.join(''), /000/, label);
    const pitches = stepsOf(piece).map(s => s.pitches[0]);
    assert.ok(pitches.every((p, i) => !i || Math.abs(p - pitches[i - 1]) <= 12), label);
  }
});

test('voice: the level sets how often a chord sounds, after a cadence', () => {
  for (const {grade, piece, label} of pieces) {
    const all = backingOf(piece, LEVELS.voice[grade].backing!);
    const [lead, chords] = [all.slice(0, 4), all.slice(4)];
    const {meter, bars} = piece;
    const tonic = semitone(piece.key, {step: 28 + piece.key.letter, alt: 0});
    const degrees = lead.slice(0, 3).map(c => (c.pitches[0] - tonic + 120) % 12);
    assert.deepEqual(degrees, [5, 7, 0], label);
    assert.deepEqual(lead[3].pitches, stepsOf(piece)[0].pitches, label);
    assert.equal(lead[0].t, -barLength(meter) * (meter.beats.length < 4 ? 2 : 1), label);
    lead.forEach((c, i) => assert.ok(c.dur > 0 && c.t + c.dur === (lead[i + 1]?.t ?? 0), label));
    if (grade < 4) assert.equal(chords.length, bars.length * meter.beats.length, label);
    else assert.equal(chords.length, bars.reduce((n, b) => n + b.chords.length, 0), label);
    assert.equal(backingOf(piece, 'start').length, 4, label);
    chords.forEach((c, i) => assert.equal(c.t + c.dur, chords[i + 1]?.t ?? bars.length * barLength(meter), label));
  }
});

test('voice: a note on a chord fits the chord', () => {
  for (const {piece, label} of pieces) {
    const chords = backingOf(piece, 'beat');
    for (const {t, pitches} of stepsOf(piece)) {
      const chord = t % barLength(piece.meter) === 0 && chords.find(c => c.t === t);
      if (chord) assert.ok(chord.pitches.some(p => (p - pitches[0]) % 12 === 0), `${t} ${label}`);
    }
  }
});

interface Sung {
  pitch: number;
  seconds: number;
}

/** A voice: it slides into each note and wavers. A consonant takes the sound away for a moment, legato does not */
function sing(notes: Sung[], {slide = 0.06, waver = 0.4, consonant = 0.05, loudness = 0.1} = {}): Float32Array {
  const random = new Random(1);
  const total = notes.reduce((sum, n) => sum + n.seconds, 0);
  const sound = new Float32Array(RATE * (total + 1)).map(() => (random.next() - 0.5) * 0.001);
  let phase = 0;
  let start = 0.5;
  notes.forEach(({pitch, seconds}, i) => {
    const from = notes[i - 1]?.pitch ?? pitch - 2;
    for (let s = 0; s < seconds * RATE; s++) {
      const t = s / RATE;
      const slid = from + (pitch - from) * Math.min(1, t / slide);
      const hz = 440 * 2 ** ((slid + waver * Math.sin(2 * Math.PI * 5.5 * t) - 69) / 12);
      phase += (2 * Math.PI * hz) / RATE;
      const edge = consonant ? Math.min(1, t / 0.02, (seconds - consonant - t) / 0.02) : 1;
      let value = 0;
      // The vowel makes the partials near 700 Hz the loudest.
      for (let n = 1; n <= 12; n++) value += Math.sin(n * phase) / (1 + ((n * hz - 700) / 500) ** 2);
      sound[Math.round(start * RATE) + s] += loudness * Math.max(0, edge) * value;
    }
    start += seconds;
  });
  return sound;
}

function hear(sound: Float32Array, use: (ear: ReturnType<VoiceEar['hear']>, time: number) => void) {
  const ear = new VoiceEar(RATE);
  for (let end = ear.size; end <= sound.length; end += 800) {
    use(ear.hear(sound.subarray(end - ear.size, end), end / RATE), end / RATE);
  }
}

function judge(sound: Float32Array, notes: number[]) {
  const follower = new Follower(notes.map(n => [n]));
  const verdicts: Verdict[] = [];
  hear(sound, ({pluck}, time) => {
    const verdict = pluck && follower.judge(pluck, time);
    if (verdict) verdicts.push(verdict);
  });
  return {follower, verdicts};
}

const TUNE = [60, 62, 64, 65, 67, 67, 72, 71, 69, 60];
const evenly = (pitches: number[], seconds = 0.5) => pitches.map(pitch => ({pitch, seconds}));

test('listening to a voice: a right tune passes in every octave, with slides and vibrato', () => {
  for (const octave of [0, -12, 12]) {
    for (const [waver, slide] of [[0, 0.06], [0.4, 0.06], [0.7, 0.06], [0.3, 0.15]]) {
      const {follower, verdicts} = judge(sing(evenly(TUNE.map(p => p + octave)), {waver, slide}), TUNE);
      const label = `octave ${octave}, vibrato ${waver}, slide ${slide}: ${JSON.stringify(verdicts)}`;
      assert.equal(follower.at, TUNE.length, label);
      assert.ok(verdicts.every(v => v.isRight), label);
    }
  }
});

test('listening to a voice: a note that starts again counts once, in every octave', () => {
  for (const octave of [0, -12, -24]) {
    const {verdicts} = judge(sing(evenly([72, 72, 71, 71, 67].map(p => p + octave))), [72, 71, 67]);
    assert.deepEqual(verdicts, [72, 71, 67].map(pitch => ({isRight: true, pitch})), `octave ${octave}`);
  }
});

test('listening to a voice: notes without a break between them pass', () => {
  const tune = [60, 62, 64, 65, 64, 67, 72, 71];
  const {follower, verdicts} = judge(sing(evenly(tune), {consonant: 0}), tune);
  assert.equal(follower.at, tune.length, JSON.stringify(verdicts));
  assert.ok(verdicts.every(v => v.isRight));
});

test('listening to a voice: sixteenth notes at the fastest level tempo pass', () => {
  const tune = [60, 62, 64, 65, 67, 65, 64, 62];
  const {follower, verdicts} = judge(sing(evenly(tune, 60 / 88 / 4), {slide: 0.03, waver: 0.1}), tune);
  assert.equal(follower.at, tune.length, JSON.stringify(verdicts));
});

test('listening to a voice: a wrong note does not pass, and one long note is one note', () => {
  const {follower, verdicts} = judge(sing(evenly([60, 63, 62, 64])), [60, 62, 64]);
  assert.deepEqual(verdicts.map(v => [v.isRight, v.pitch]), [[true, 60], [false, 63], [true, 62], [true, 64]]);
  assert.deepEqual([...follower.missed], [1]);
  assert.equal(judge(sing([{pitch: 60, seconds: 3}]), [60, 60]).follower.at, 1);
});

test('listening to a voice: breath and noise are not notes', () => {
  const random = new Random(4);
  const noise = new Float32Array(RATE * 5).map(() => (random.next() - 0.5) * 0.1);
  assert.deepEqual(judge(noise, [60]).verdicts, []);
});

test('listening to a voice: in time, notes on the beat are on time and a late one is late', () => {
  const sound = sing([...evenly(TUNE.slice(0, 4)), {pitch: 65, seconds: 0.2}, {pitch: 67, seconds: 0.5}]);
  const tune = [60, 62, 64, 65, 67];
  const along = new PlayAlong(tune.map(n => [n]), tune.map((_, i) => 0.5 + i * 0.5), 0.12);
  hear(sound, ({pluck}, time) => {
    if (pluck) along.judge(pluck, time);
    along.close(time);
  });
  const offsets = JSON.stringify([...along.offsets]);
  assert.deepEqual(tune.map((_, i) => along.timingAt(i)), [...Array(4).fill('on-time'), 'late'], offsets);
});
