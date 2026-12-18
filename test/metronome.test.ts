import assert from 'node:assert/strict';
import {test} from 'node:test';
import {LEVELS} from '../src/grades.ts';
import {clickGaps, TEMPOS} from '../src/metronome.ts';
import {METERS} from '../src/theory.ts';

test('metronome: clicks fall on the beats of each meter', () => {
  assert.deepEqual(clickGaps(METERS['4/4'], 60), [1, 1, 1, 1]);
  assert.deepEqual(clickGaps(METERS['6/8'], 60), [1.5, 1.5]);
  assert.deepEqual(clickGaps(METERS['7/8'], 120), [0.5, 0.5, 0.75]);
});

test('metronome: the tempo menu has the tempo of every level', () => {
  for (const level of Object.values(LEVELS).flat()) assert.ok(TEMPOS.includes(level.tempo), level.name);
});
