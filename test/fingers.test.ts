import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fingerMarks, fingersFor} from '../src/fingers.ts';
import {generate, type Event} from '../src/generate.ts';
import {hasKey, TONICS, writeScale, type Tonic} from '../src/scales.ts';
import {KEYS, semitone, type Key} from '../src/theory.ts';

type Hand = 'right' | 'left';
const HANDS: Hand[] = ['right', 'left'];

const line = (steps: (number | number[])[], dur = 6) => steps.map((s, i) => {
  const event: Event = {t: 0, dur, notes: [s].flat().map(step => ({step, alt: 0})), position: [0, 0]};
  return {event, start: i * dur};
});
const play = (steps: (number | number[])[], hand: Hand = 'right', key: Key = KEYS.C) =>
  fingersFor(line(steps), key, hand).map(f => f.join('')).join(' ');
const printed = (steps: (number | number[])[], hand: Hand = 'right') => {
  const events = line(steps);
  const marks = fingerMarks(events, KEYS.C, hand);
  return events.map(({event}) => marks.get(event)?.join('') ?? '-').join(' ');
};
const linesOf = (settings: Parameters<typeof generate>[0], hand: Hand) => {
  const {key, bars} = generate(settings);
  const events = bars.flatMap((b, i) => b[hand].map(event => ({event, start: i * 48 + event.t})));
  return {key, events: events.filter(({event}) => event.notes.length)};
};

test('fingers: the first finger shows where the tune goes', () => {
  assert.equal(play([28, 29, 30, 31, 32]), '1 2 3 4 5');
  assert.equal(play([28, 27, 26, 25, 24]), '5 4 3 2 1');
  assert.equal(play([21, 22, 23, 24, 25], 'left'), '5 4 3 2 1');
  assert.equal(play([32, 32, 33, 33, 35, 35, 32, 32]), '1 1 2 2 4 4 1 1');
  assert.equal(play([21, 25, 23, 25, 21, 25, 23, 25], 'left'), '5 1 3 1 5 1 3 1');
  assert.equal(play([[28, 30, 32], [28, 30, 32]]), '135 135');
  assert.equal(play([[17, 19, 21]], 'left'), '531');
});

test('fingers: a scale passes the thumb, and only the start and the thumb are printed', () => {
  assert.match(printed([28, 29, 30, 31, 32, 33, 34, 35]), /^1 - - (1 -|- 1) - - -$/);
  assert.equal(printed([28, 29, 30, 31, 32, 31, 30, 29, 28]), '1 - - - - - - - -');
});

test('fingers: scales agree with the standard fingering on most notes', () => {
  let same = 0;
  let total = 0;
  const tonics = (Object.keys(TONICS) as Tonic[]).filter(tonic => hasKey({scale: 'major', tonic}));
  for (const tonic of tonics) {
    for (const hand of HANDS) {
      const {key, bars} = writeScale({scale: 'major', tonic, shape: 1}, 'piano', hand);
      const events = bars.flatMap((b, i) => b[hand].map(event => ({event, start: i * 48 + event.t})));
      fingersFor(events, key, hand).forEach(([finger], i) => {
        total++;
        if (finger === events[i].event.fingers![0]) same++;
      });
    }
  }
  assert.ok(same / total > 0.85, `${same} of ${total}`);
});

test('fingers: a repeated note keeps its finger, chords never share one, and few numbers are printed', () => {
  for (const texture of ['patterns', 'line', 'chords'] as const) {
    for (let grade = 0; grade < 9; grade++) {
      let changes = 0;
      let jumps = 0;
      let numbers = 0;
      let count = 0;
      for (let seed = 0; seed < 15; seed++) {
        for (const hand of HANDS) {
          const {key, events} = linesOf({grade, texture, key: 'D', meter: '4/4', bars: 8, seed}, hand);
          if (!events.length) continue;
          const fingers = fingersFor(events, key, hand);
          numbers += fingerMarks(events, key, hand).size;
          count += events.length;
          fingers.forEach((now, i) => {
            assert.equal(new Set(now).size, events[i].event.notes.length);
            if (!i) return;
            const [a, b] = [events[i - 1], events[i]];
            const [from, to] = [a, b].map(e => e.event.notes.map(n => semitone(key, n)));
            if (b.start - a.start > a.event.dur || from.length + to.length > 2) return;
            if (from[0] === to[0] && now[0] !== fingers[i - 1][0]) changes++;
            if (from[0] !== to[0] && now[0] === fingers[i - 1][0] && a.event.dur < 12) jumps++;
          });
        }
      }
      const label = `${texture} grade ${grade}: ${changes} changes, ${jumps} jumps, ${numbers} of ${count} notes`;
      assert.ok(!changes && jumps < count * 0.005 && numbers < count * 0.35, label);
    }
  }
});
