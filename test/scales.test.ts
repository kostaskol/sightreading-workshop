import assert from 'node:assert/strict';
import {test} from 'node:test';
import {toAbc} from '../src/abc.ts';
import {stepsOf} from '../src/follow.ts';
import type {Instrument} from '../src/grades.ts';
import {
  drillsOf, hasKey, isBlack, keyOf, pitchOf, SCALES, shapeOf, SHAPES, titleOf, TONICS, windowOf, writeScale,
  type Hands, type ScaleName, type Tonic,
} from '../src/scales.ts';
import {addressOfScales, readScales, type ScaleAddress} from '../src/scale-setup.ts';
import {barLength, sum} from '../src/theory.ts';

const NAMES = Object.keys(SCALES) as ScaleName[];
const ALL = Object.keys(TONICS) as Tonic[];
const FORMULA: Record<ScaleName, number[]> = {
  major: [0, 2, 4, 5, 7, 9, 11],
  natural: [0, 2, 3, 5, 7, 8, 10],
  harmonic: [0, 2, 3, 5, 7, 8, 11],
  melodic: [0, 2, 3, 5, 7, 9, 11],
  majorPentatonic: [0, 2, 4, 7, 9],
  minorPentatonic: [0, 3, 5, 7, 10],
  blues: [0, 3, 5, 6, 7, 10],
};
const drills = (instrument: Instrument) =>
  drillsOf({instrument, scales: NAMES, tonics: ALL, shapes: SHAPES, hands: 'both'});
const pitchesOf = (...args: Parameters<typeof writeScale>) => stepsOf(writeScale(...args)).flatMap(s => s.pitches);
const fingersOf = (hand: 'right' | 'left', ...args: Parameters<typeof writeScale>) =>
  writeScale(...args).bars.flatMap(b => b[hand].flatMap(e => e.fingers!)).join('');

test('scales: goes up and down through every note of the scale', () => {
  for (const instrument of ['piano', 'guitar'] as const) {
    for (const drill of drills(instrument)) {
      const label = titleOf(drill, instrument);
      const pitches = pitchesOf(drill, instrument, 'right');
      const top = pitches.indexOf(Math.max(...pitches));
      const between = (low: number, high: number, formula: number[]) => {
        const range = Array.from({length: high - low + 1}, (_, i) => low + i);
        return range.filter(p => formula.includes((p - pitchOf(drill) + 120) % 12));
      };
      const down = FORMULA[drill.scale === 'melodic' ? 'natural' : drill.scale];
      assert.deepEqual(pitches.slice(0, top + 1), between(pitches[0], pitches[top], FORMULA[drill.scale]), label);
      assert.deepEqual(pitches.slice(top + 1).reverse(), between(pitches.at(-1)!, pitches[top] - 1, down), label);
    }
  }
});

test('scales: fills every bar', () => {
  for (const drill of drills('guitar')) {
    const {bars, meter} = writeScale(drill, 'guitar', 'right');
    for (const bar of bars) assert.equal(sum(bar.right.map(e => e.dur)), barLength(meter));
  }
});

test('guitar scales: the A minor pentatonic shapes have the frets that players learn', () => {
  const frets = SHAPES.map(shape => {
    const notes = shapeOf({scale: 'minorPentatonic', tonic: 'A', shape}, SCALES.minorPentatonic.up);
    const fretsOn = (string: number) => notes.filter(n => n.string === string).map(n => n.fret).join('-');
    return [0, 1, 2, 3, 4, 5].map(fretsOn).join(' ');
  });
  assert.deepEqual(frets, [
    '5-8 5-7 5-7 5-7 5-8 5-8',
    '8-10 7-10 7-10 7-9 8-10 8-10',
    '10-12 10-12 10-12 9-12 10-13 10-12',
    '12-15 12-15 12-14 12-14 13-15 12-15',
    '3-5 3-5 2-5 2-5 3-5 3-5',
  ]);
});

test('guitar scales: a shape moves with its key and stays in five frets', () => {
  const all = drills('guitar');
  for (const drill of all) {
    const {up} = SCALES[drill.scale];
    const {first, index} = windowOf(drill);
    const notes = shapeOf(drill, up);
    const next = all.find(d => {
      return d.scale === drill.scale && d.shape === drill.shape && pitchOf(d) === (pitchOf(drill) + 1) % 12;
    })!;
    const move = windowOf(next).first - first;
    assert.ok(move === 1 || move === -11);
    assert.deepEqual(shapeOf(next, up).map(n => n.fret - move), notes.map(n => n.fret));
    assert.ok(notes.every(n => n.fret >= first && n.fret <= first + 4 && n.fret >= 1));
    assert.ok(index <= 13);
    notes.forEach((n, i) => {
      if (n.string === notes[i - 1]?.string) assert.ok(n.finger > notes[i - 1].finger, titleOf(drill, 'guitar'));
    });
  }
});

test('piano scales: the hands play an octave apart from the same root', () => {
  for (const drill of drills('piano')) {
    const right = pitchesOf(drill, 'piano', 'right');
    assert.equal(right[0] % 12, pitchOf(drill));
    assert.deepEqual(pitchesOf(drill, 'piano', 'left'), right.map(p => p - 12));
    assert.equal(stepsOf(writeScale(drill, 'piano', 'both')).length, right.length);
  }
});

test('piano scales: standard fingering', () => {
  const up = (scale: ScaleName, tonic: Tonic) => (['right', 'left'] as const)
    .map(hand => fingersOf(hand, {scale, tonic, shape: 1}, 'piano', 'both').slice(0, 15)).join(' ');
  assert.equal(up('major', 'C'), '123123412312345 543213214321321');
  assert.equal(up('major', 'F'), '123412312341234 543213214321321');
  assert.equal(up('major', 'B'), '123123412312345 432143213214321');
  assert.equal(up('major', 'F#'), '234123123412312 432132143213214');
  assert.equal(up('major', 'Bb'), '412312341231234 321432132143213');
  assert.equal(up('harmonic', 'F#'), '341231234123123 432132143213214');
  assert.equal(up('natural', 'G#'), '341231234123123 321321432132143');
  assert.equal(up('harmonic', 'Eb'), '312341231234123 214321321432132');
  assert.equal(up('harmonic', 'Bb'), '412312341231234 213214321321432');
  // The top note has the finger of the way down.
  assert.equal(up('melodic', 'F#'), '231234123123413 432132143213214');
});

test('piano scales: no finger plays two notes in a row, and thumbs of standard scales stay on white keys', () => {
  for (const drill of drills('piano')) {
    for (const hand of ['right', 'left'] as const) {
      const pitches = pitchesOf(drill, 'piano', hand as Hands);
      const fingers = [...fingersOf(hand, drill, 'piano', hand)].map(Number);
      const label = `${titleOf(drill, 'piano')} ${hand} ${fingers.join('')}`;
      fingers.forEach((f, i) => {
        assert.ok(f >= 1 && f <= 5 && f !== fingers[i - 1], label);
        if (FORMULA[drill.scale].length === 7 && f === 1) assert.ok(!isBlack(pitches[i]), label);
      });
    }
  }
});

test('scales: the staff shows the position once and a finger on every note', () => {
  const drill = {scale: 'minorPentatonic', tonic: 'A', shape: 1} as const;
  const layout = {barsPerLine: 4, fingers: true};
  const abc = toAbc(writeScale(drill, 'guitar', 'right'), keyOf(drill), '4/4', layout);
  assert.equal(abc.match(/"\^V"/g)?.length, 1);
  assert.equal(abc.match(/!\d!/g)?.length, 23);
  assert.ok(abc.includes('"^V"!1!A,2!4!C2'));
  const plain = toAbc(writeScale(drill, 'guitar', 'right'), keyOf(drill), '4/4', {...layout, fingers: false});
  assert.ok(!plain.includes('!'));
});

test('scales: names and keys', () => {
  assert.equal(titleOf({scale: 'harmonic', tonic: 'G#', shape: 1}, 'piano'), 'G♯ harmonic minor');
  assert.equal(titleOf({scale: 'blues', tonic: 'Bb', shape: 3}, 'guitar'), 'B♭ blues, shape 3');
  const order = drillsOf({
    instrument: 'guitar', scales: ['major', 'blues'], tonics: ['C', 'D'], shapes: [1, 2], hands: 'right',
  });
  assert.deepEqual(order.slice(0, 3).map(d => titleOf(d, 'guitar')), [
    'C major, shape 1', 'C major, shape 2', 'C blues, shape 1',
  ]);
});

test('scales: the address keeps every choice, and bad values fall back', () => {
  const choices = {
    instrument: 'guitar', scales: ['major', 'blues'], tonics: ['C#', 'A'], shapes: [2, 5], hands: 'both',
    fingers: false, tempo: 72, line: true, at: 7,
  } satisfies ScaleAddress;
  assert.deepEqual(readScales(addressOfScales(choices).slice(1)), choices);
  const fallback = readScales('mode=scales&instrument=harp&scales=x&tonics=G%23,H&shapes=9&hands=toString&at=5');
  assert.deepEqual(fallback, {
    instrument: 'piano', scales: ['major'], tonics: ['C'], shapes: [1], hands: 'right',
    fingers: true, tempo: 60, line: false, at: 0,
  });
});

test('scales: two names of a note sound the same and have their own key signature', () => {
  const pairs = [
    ['C#', 'Db', 'major'], ['F#', 'Gb', 'major'], ['B', 'Cb', 'major'],
    ['D#', 'Eb', 'blues'], ['A#', 'Bb', 'melodic'], ['G#', 'Ab', 'harmonic'],
  ] as const;
  for (const [sharp, flat, scale] of pairs) {
    const [a, b] = [sharp, flat].map(tonic => ({scale, tonic, shape: 1}));
    for (const instrument of ['piano', 'guitar'] as const) {
      const [one, two] = [a, b].map(d => writeScale(d, instrument, 'both'));
      assert.deepEqual(stepsOf(one), stepsOf(two));
      assert.equal(one.key.fifths - two.key.fifths, 12);
      const fingers = [one, two].map(p => p.bars.map(bar => [bar.right, bar.left].flat().map(e => e.fingers)));
      assert.deepEqual(fingers[0], fingers[1]);
    }
  }
});

test('scales: a name with more than seven sharps or flats is left out', () => {
  const missing = (scale: ScaleName) => ALL.filter(tonic => !hasKey({scale, tonic}));
  assert.deepEqual(missing('major'), ['D#', 'G#', 'A#']);
  assert.deepEqual(missing('natural'), ['Db', 'Gb', 'Cb']);
  const order = drillsOf({
    instrument: 'piano', scales: ['major', 'natural'], tonics: ['G#', 'Ab'], shapes: [1], hands: 'right',
  });
  assert.deepEqual(order.map(d => titleOf(d, 'piano')), ['G♯ natural minor', 'A♭ major', 'A♭ natural minor']);
});
