import assert from 'node:assert/strict';
import {test} from 'node:test';
import {toAbc} from '../src/abc.ts';
import {BAR_COUNTS, generate, type Piece} from '../src/generate.ts';
import {GRADES, LEVELS, playable, TECHNIQUES, type Technique} from '../src/grades.ts';
import {fretFingers, NECK, place} from '../src/guitar.ts';
import {Random} from '../src/random.ts';
import {barLength, degreeOf, KEYS, METERS, semitone} from '../src/theory.ts';

/** Everything that sounds together must have its own string, inside one hand span. */
function checkGuitar(piece: Piece, neck: number, label: string) {
  const {key, meter, bars} = piece;
  for (const bar of bars) {
    for (const part of [bar.right, bar.left]) {
      const end = part.reduce((t, e) => (assert.equal(e.t, t, label), t + e.dur), 0);
      if (part.length) assert.equal(end, barLength(meter), label);
    }
    for (const event of bar.right.filter(e => e.notes.length)) {
      const fret = event.position[2]!;
      assert.ok(NECK.includes(fret) && fret <= neck, `position ${fret} ${label}`);
      const low = bar.left.filter(e => e.notes.length && e.t < event.t + event.dur && event.t < e.t + e.dur);
      for (const bass of low.length ? low : [null]) {
        const pitches = [...bass?.notes ?? [], ...event.notes].map(n => semitone(key, n));
        assert.deepEqual(pitches, [...pitches].sort((a, b) => a - b), `bass above melody ${label}`);
        const played = place(pitches, fret);
        assert.ok(played, `cannot play ${pitches} at ${fret} ${label}`);
        const fingers = fretFingers(played, fret).filter(f => f);
        assert.equal(new Set(fingers).size, fingers.length, `finger used twice ${label}`);
      }
    }
  }
  const melody = bars.flatMap(b => b.right);
  melody.forEach((e, i) => {
    if (e.tie) assert.equal(melody[i + 1].position[2], e.position[2], `shift on a held note ${label}`);
  });
  const last = melody.findLast(e => e.notes.length)!;
  assert.equal(degreeOf(key, last.notes.at(-1)!.step), 0, `no tonic ending ${label}`);
}

test('guitar pieces can be played in position at every level', () => {
  let seed = 0;
  for (const key of Object.keys(KEYS)) {
    for (const meter of Object.keys(METERS)) {
      // Three levels for each key and time. Every level still meets every key and every time.
      for (let i = 0; i < 3; i++) {
        const grade = (seed + i * 3) % LEVELS.guitar.length;
        const level = LEVELS.guitar[grade];
        const settings = {instrument: 'guitar' as const, grade, key, meter, bars: 8, seed: seed++};
        const piece = generate(settings);
        checkGuitar(piece, level.neck!, JSON.stringify(settings));
        const basses = piece.bars.filter(b => b.left.some(e => e.notes.length)).length;
        if (level.techniques.includes('bass')) assert.ok(basses > 0, JSON.stringify(settings));
        else assert.equal(basses, 0);
      }
    }
  }
});

test('any mix of guitar techniques gives a playable piece', () => {
  const random = new Random(2);
  let bars = 0;
  let basses = 0;
  let missing = 0;
  for (let seed = 0; seed < 1500; seed++) {
    const meter = random.pick(Object.keys(METERS));
    const techniques = playable((Object.keys(TECHNIQUES) as Technique[]).filter(() => random.chance(0.4)), 'guitar');
    const neck = random.pick([1, 2, 5, 9]);
    const settings = {
      instrument: 'guitar' as const, grade: random.pick([...GRADES.keys()]), key: random.pick(Object.keys(KEYS)),
      meter, bars: random.pick(BAR_COUNTS), seed, techniques, neck, moves: random.pick([0, 1, 2, 4]),
    };
    const piece = generate(settings);
    checkGuitar(piece, neck, JSON.stringify(settings));
    if (techniques.includes('bass')) {
      bars += piece.bars.length;
      basses += piece.bars.filter(b => b.left.some(e => e.notes.length)).length;
    }
    for (const [name, size] of [['pairs', 2], ['threes', 3]] as const) {
      const found = piece.bars.some(b => b.right.some(e => e.notes.length === size));
      if (!techniques.includes(name)) assert.ok(!found, `${name} ${JSON.stringify(settings)}`);
      else if (!found) missing++;
    }
  }
  assert.ok(basses / bars > 0.98, `${basses}/${bars} bars have a bass note`);
  assert.ok(missing / 1500 < 0.06, `${missing} pieces miss a chosen chord size`);
});

test('guitar notation: one staff, neck positions and fretting fingers', () => {
  const settings = {instrument: 'guitar' as const, grade: 5, key: 'G', meter: '4/4', bars: 8, seed: 3};
  const abc = toAbc(generate(settings), 'G', '4/4', {barsPerLine: 4, fingers: true});
  assert.match(abc, /%%score \(RH LH\)/);
  assert.match(abc, /clef=treble-8/);
  assert.match(abc, /"\^(I|II|III|V)"!\d!/);
  const plain = toAbc(generate({...settings, grade: 1}), 'G', '4/4', {barsPerLine: 4, fingers: false});
  assert.doesNotMatch(plain, /V:LH|"\^|!\d!/);
  // A major in 1st position: three fingers side by side on the second fret.
  assert.deepEqual(fretFingers(place([52, 57, 61], 1)!, 1), [2, 3, 4]);
  assert.deepEqual(fretFingers(place([40], 1)!, 1), [0]);
  assert.equal(place([40, 41], 1), null);
  // The bass C needs the third finger, so the G above it gets the fourth.
  const position = [32, 46, 1] as const;
  const note = (step: number) => [{t: 0, dur: 48, notes: [{step, alt: 0}], position}];
  const bar = {chords: [], right: note(39), left: note(28)};
  const both = toAbc({instrument: 'guitar', key: KEYS.C, meter: METERS['4/4'], bars: [bar], missing: []}, 'C', '4/4', {
    barsPerLine: 1, fingers: true,
  });
  assert.match(both, /"\^I"!4!/);
});
