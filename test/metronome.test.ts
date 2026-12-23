import assert from 'node:assert/strict';
import {test} from 'node:test';
import {LEVELS} from '../src/grades.ts';
import {clickGaps, clickNote, TEMPO, toTempo} from '../src/metronome.ts';
import {METERS} from '../src/theory.ts';

test('metronome: clicks fall on the beats of each meter', () => {
  assert.deepEqual(clickGaps(METERS['4/4'], 60), [1, 1, 1, 1]);
  assert.deepEqual(clickGaps(METERS['6/8'], 60), [1.5, 1.5]);
  assert.deepEqual(clickGaps(METERS['7/8'], 120), [0.5, 0.5, 0.75]);
  assert.deepEqual(clickGaps(METERS['3/8'], 60), [0.5, 0.5, 0.5], 'one click cannot give a tempo');
});

test('metronome: the tempo of every level is in range', () => {
  for (const {name, tempo} of Object.values(LEVELS).flat()) assert.equal(toTempo(`${tempo}`), tempo, name);
});

test('metronome: typed tempos become whole numbers in range', () => {
  assert.equal(toTempo('92'), 92);
  assert.equal(toTempo('92.6'), 93);
  assert.equal(toTempo('5'), TEMPO.min);
  assert.equal(toTempo('999'), TEMPO.max);
  assert.equal(toTempo(''), null);
  assert.equal(toTempo('fast'), null);
  assert.equal(toTempo(null), null);
});

test('metronome: the tempo on the screen counts the note that clicks', () => {
  assert.equal(clickNote(METERS['4/4']).sign, '♩');
  assert.equal(clickNote(METERS['6/8']).sign, '♩.');
  assert.equal(clickNote(METERS['3/8']).sign, '♪');
  assert.equal(clickNote(METERS['5/8']).sign, '♩');
  // Every number on the screen comes back the same after it is kept in quarter notes.
  const {rate} = clickNote(METERS['12/8']);
  for (let shown = 14; shown <= 138; shown++) assert.equal(Math.round(toTempo(`${shown}`, rate)! * rate), shown);
});
