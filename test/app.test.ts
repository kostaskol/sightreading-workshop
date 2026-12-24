import assert from 'node:assert/strict';
import {beforeEach, test} from 'node:test';
import {openApp} from './support/browser.ts';

const PIECE = '#instrument=piano&grade=3&key=C&meter=4/4&bars=8&seed=7';
const SCALES = '#mode=scales&instrument=piano&scales=major&tonics=C&hands=right&line=on&at=0';
const app = await openApp(PIECE);

async function open(hash: string) {
  location.hash = '#home';
  await app.wait(0);
  localStorage.clear();
  localStorage.setItem('sound-input', 'midi');
  location.hash = hash;
  await app.wait(0);
}

beforeEach(() => open(PIECE));

test('app: a press in a top bar list changes only that choice', async () => {
  assert.deepEqual((await app.choose('#keys-menu', 'G')).chosen.sort(), ['C', 'G']);
  assert.deepEqual((await app.choose('#keys-menu', 'C')).chosen, ['G']);
  assert.equal(app.text('#title'), 'G major, 4/4');
});

test('app: an empty list says what happens, also after a minor key, and keeps the last choice', async () => {
  for (const key of ['C', 'Am']) {
    await open(PIECE.replace('key=C', `key=${key}`));
    const title = app.text('#title');
    const {help} = await app.choose('#keys-menu', key);
    assert.match(help, /Choose at least one/);
    assert.equal(app.text('#title'), title);
  }
});

test('app: the tempo names the note that clicks', async () => {
  const label = async (meter: string) => {
    await open(PIECE.replace('4/4', meter) + '&tempo=66');
    return app.text('#tick-tempo');
  };
  assert.equal(await label('4/4'), '♩ 66');
  assert.equal(await label('6/8'), '♩. 44');
  assert.equal(await label('3/8'), '♪ 132');
  await app.press('#faster');
  assert.equal(app.text('#tick-tempo'), '♪ 134');
  assert.match(location.hash, /tempo=67/);
});

test('app: 3/8 counts in with three clicks', async () => {
  await open(PIECE.replace('4/4', '3/8') + '&tempo=60');
  const counts: string[] = [];
  await app.press('#tick');
  for (let i = 0; i < 3; i++) {
    await app.wait(0.25);
    counts.push(app.text('#count'));
    await app.wait(0.25);
  }
  assert.deepEqual(counts, ['1', '2', '3']);
  await app.press('#tick');
});

test('app: a change of scale counts in again', async () => {
  await open(SCALES);
  await app.press('#tick');
  await app.wait(6);
  assert.equal(app.text('#count'), '');
  assert.ok(app.find('.playhead'));
  await app.choose('#tonics-menu', 'C', 'G');
  assert.equal(app.text('#title'), 'G major');
  await app.wait(0.5);
  assert.equal(app.text('#count'), '1');
  await app.press('#tick');
});

test('app: settings warn about time signatures above the level', async () => {
  await open('#setup=1&instrument=piano&grade=0&key=C&meter=12/8&bars=8&seed=7');
  assert.match(app.text('#summary'), /Harder than this level: 12\/8\./);
  await open('#setup=1&instrument=piano&grade=8&key=C&meter=12/8&bars=8&seed=7');
  assert.doesNotMatch(app.text('#summary'), /Harder/);
});

test('coach: missed notes keep their shape and get a cross each', async () => {
  await app.press('#listen');
  await app.press('#again');
  await app.wait(60);
  const [, count] = app.text('#result-text').match(/0 of (\d+) on time/)!;
  assert.equal(app.all('.sign.missed').length, Number(count));
  assert.ok(app.find('#foot').contains(app.find('#result')), 'the result covers no music');
  await app.press('#listen');
  assert.equal(app.all('.sign').length, 0);
});

test('coach: endless practice leaves time to look at a new piece before the count-in', async () => {
  app.find<HTMLInputElement>('#endless').checked = true;
  await app.press('#listen');
  await app.press('#again');
  await app.wait(40);
  while (app.find('#result').hidden) await app.wait(0.5);
  const seed = location.hash;
  while (location.hash === seed) await app.wait(0.25);
  assert.equal(app.text('#again'), 'Start (8 s)');
  const before = app.clicks.length;
  await app.wait(7);
  assert.equal(app.clicks.length, before, 'no click yet');
  await app.wait(1.5);
  assert.ok(app.clicks.length > before, 'the count-in starts');
  await app.press('#listen');
});

test('coach: turning endless off stops a start that is on its way', async () => {
  const endless = app.find<HTMLInputElement>('#endless');
  endless.checked = true;
  await app.press('#listen');
  await app.press('#again');
  await app.wait(40);
  while (!app.text('#again').startsWith('Start (')) await app.wait(0.5);
  endless.click();
  const before = app.clicks.length;
  await app.wait(12);
  assert.equal(app.text('#again'), 'Start');
  assert.equal(app.clicks.length, before);
  await app.press('#listen');
});

test('coach: at my pace, the right keys move on and a wrong key marks the step', async () => {
  app.find('#pace [value=wait]').click();
  await app.press('#listen');
  const steps = app.all('.next-note').length;
  assert.ok(steps > 0);
  app.play(21);
  assert.equal(app.find('#heard').className, 'wrong');
  assert.ok(app.all('.next-note').length > 0, 'the music waits');
  await app.press('#listen');
  app.find('#pace [value=along]').click();
});

const VOICE = '#instrument=voice&key=C&meter=4/4&bars=8&seed=7';

test('app: voice is an instrument on the home page, and home remembers it', async () => {
  await open('#home');
  app.find('#instrument [value=voice]').click();
  await app.press('#to-reading');
  assert.equal(app.text('#setup-title'), 'Voice sight-reading settings');
  assert.match(app.text('#summary'), /A piano chord sounds on every beat/);
  app.find<HTMLFormElement>('#setup').requestSubmit();
  await app.wait(0);
  assert.match(location.hash, /instrument=voice/);
  assert.equal(app.find('#practice').hidden, false);
  delete document.body.dataset.instrument;
  location.hash = '#home';
  await app.wait(0);
  assert.equal(app.find<HTMLInputElement>('#instrument :checked').value, 'voice', 'also after a reload');
});

test('app: the metronome of a sung piece brings the chords of its level, and stops them', async () => {
  for (const [level, chords] of [['0', 32], ['7&chords=start', 0]] as const) {
    await open(`${VOICE}&grade=${level}`);
    const before = app.tones.length;
    await app.press('#tick');
    await app.wait(0.2);
    const tones = app.tones.slice(before);
    assert.equal(new Set(tones.map(t => t.time)).size, chords + 4, `grade ${level}`);
    assert.ok(tones.every(t => t.stopped === Infinity));
    await app.press('#tick');
    assert.ok(tones.every(t => t.stopped < app.now() + 1), 'no chord goes on');
  }
  await open(PIECE);
  const before = app.tones.length;
  await app.press('#tick');
  assert.equal(app.tones.length, before, 'piano pieces have no chords');
  await app.press('#tick');
});

test('app: a sung piece in 3/4 counts in for two bars', async () => {
  await open(`${VOICE.replace('4/4', '3/4')}&grade=0&tempo=60`);
  const [clicks, tones] = [app.clicks.length, app.tones.length];
  await app.press('#tick');
  await app.wait(5.5);
  assert.equal(app.text('#count'), '3');
  await app.wait(1);
  assert.equal(app.text('#count'), '');
  const [first, ...times] = [...new Set(app.tones.slice(tones).map(t => t.time))];
  assert.deepEqual(times.slice(0, 5).map(t => Math.round(t - first)), [1, 2, 3, 6, 7]);
  await app.wait(30);
  assert.equal(app.clicks.length - clicks, 30, 'two bars and eight bars');
});

test('app: the metronome of a sung piece stops with its last chord', async () => {
  await open(`${VOICE}&grade=0&tempo=60`);
  let before = app.clicks.length;
  await app.press('#tick');
  await app.wait(35.9);
  assert.equal(app.find('#tick').ariaPressed, 'true');
  await app.wait(5);
  assert.equal(app.find('#tick').ariaPressed, 'false');
  assert.equal(app.clicks.length - before, 36, 'a count-in and eight bars');
  await app.press('#tick');
  await app.wait(0.2);
  assert.equal(app.clicks.length - before, 37, 'it can start again');
  await app.press('#tick');

  await app.press('#tick');
  app.find('#pace [value=wait]').click();
  await app.press('#listen');
  app.find('#pace [value=wait]').dispatchEvent(new window.Event('change', {bubbles: true}));
  await app.wait(45);
  assert.equal(app.find('#tick').ariaPressed, 'true', 'singers at their own pace keep it');
  await app.press('#listen');
  if (app.find('#tick').ariaPressed === 'true') await app.press('#tick');
  app.find('#pace [value=along]').click();

  await open(PIECE);
  before = app.clicks.length;
  await app.press('#tick');
  await app.wait(120);
  assert.equal(app.find('#tick').ariaPressed, 'true', 'piano pieces keep it');
  await app.press('#tick');
});

test('coach: a sung note shows without its octave', async () => {
  for (const [hash, name] of [[PIECE, 'A0 wrong'], [`${VOICE}&grade=0`, 'A wrong']]) {
    await open(hash);
    // A keyboard stands in for the microphone, which is missing here.
    localStorage.setItem('voice-input', 'midi');
    app.find('#pace [value=wait]').click();
    await app.press('#listen');
    app.play(21);
    assert.equal(app.text('#heard'), name);
    await app.press('#listen');
    app.find('#pace [value=along]').click();
  }
});

test('coach: after a sung piece, the score shows in silence', async () => {
  await open(`${VOICE}&grade=0&tempo=60`);
  // A keyboard stands in for the microphone, which is missing here.
  localStorage.setItem('voice-input', 'midi');
  await app.press('#tick');
  await app.press('#listen');
  await app.press('#again');
  await app.wait(20);
  assert.equal(app.find('#tick').ariaPressed, 'true');
  while (app.find('#result').hidden) await app.wait(0.5);
  const [clicks, tones] = [app.clicks.length, app.tones.length];
  assert.equal(app.find('#tick').ariaPressed, 'false');
  await app.wait(10);
  assert.deepEqual([app.clicks.length, app.tones.length], [clicks, tones], 'nothing starts again');
  assert.ok(app.tones.every(t => t.stopped < app.now()), 'no chord goes on');
  await app.press('#again');
  await app.wait(1);
  assert.ok(app.tones.length > tones, 'the next run has its chords');
  await app.press('#listen');
});

test('app: the player chooses how often chords sound, and a new level keeps that choice', async () => {
  await open(`#setup=1&${VOICE.slice(1)}&grade=7`);
  const change = (name: string, value: string) => {
    const select = app.find<HTMLSelectElement>(`#setup [name=${name}]`);
    select.value = value;
    select.dispatchEvent(new window.Event('change', {bubbles: true}));
  };
  assert.match(app.text('#summary'), /start of each bar/);
  change('backing', 'start');
  assert.match(app.text('#summary'), /first note sound once/);
  change('backing', 'beat');
  assert.match(app.text('#summary'), /on every beat/);
  change('grade', '8');
  assert.match(app.text('#summary'), /on every beat/);
  app.find<HTMLFormElement>('#setup').requestSubmit();
  await app.wait(0);
  assert.match(location.hash, /chords=beat/);
  assert.match(app.text('#about'), /on every beat/);
  const before = app.tones.length;
  await app.press('#tick');
  assert.equal(new Set(app.tones.slice(before).map(t => t.time)).size, 36);
  await app.press('#tick');
  await open(`${VOICE}&grade=0&chords=toString`);
  assert.match(app.text('#about'), /on every beat/, 'an unknown value leaves it to the level');
});

test('coach: a singer at their own pace gets the first chords, the first note and nothing else', async () => {
  await open(`${VOICE}&grade=0`);
  app.find('#pace [value=wait]').click();
  await app.press('#tick');
  const before = app.tones.length;
  await app.press('#listen');
  // There is no microphone here, so the change of pace stands in for one that opens.
  app.find('#pace [value=wait]').dispatchEvent(new window.Event('change', {bubbles: true}));
  assert.ok(app.tones.slice(0, before).every(t => t.stopped < app.now() + 1), 'the chords of the clock stop');
  assert.equal(new Set(app.tones.slice(before).map(t => t.time)).size, 4);
  assert.equal(app.all('#inputs [value=midi]').length, 0, 'a voice needs a microphone');
  await app.press('#listen');
  await app.press('#tick');
  app.find('#pace [value=along]').click();
});
