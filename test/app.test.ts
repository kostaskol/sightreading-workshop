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

test('app: a list left open when the player goes back changes nothing', async () => {
  for (const [hash, menu, value] of [[PIECE, '#keys-menu', 'G'], [SCALES, '#tonics-menu', 'G']]) {
    await open(hash);
    app.find(menu).showPopover();
    app.find(`${menu} input[value='${value}']`).click();
    location.hash = '#home';
    await app.wait(0);
    app.find(menu).hidePopover();
    await app.wait(0);
    assert.equal(location.hash, '#home', menu);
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

test('coach: the metronome is quiet while the player looks at a new piece', async () => {
  const endless = app.find<HTMLInputElement>('#endless');
  endless.checked = true;
  await app.press('#tick');
  await app.press('#listen');
  await app.press('#again');
  while (app.text('#again') !== 'Start (8 s)') await app.wait(0.25);
  const before = app.clicks.length;
  assert.equal(app.text('#count'), '');
  await app.press('#faster');
  await app.wait(6);
  assert.equal(app.clicks.length, before, 'no click yet, also after a change of tempo');
  await app.wait(2.5);
  assert.equal(app.text('#count'), '1', 'the count-in starts');
  while (app.text('#again') !== 'Start (8 s)') await app.wait(0.25);
  const quiet = app.clicks.length;
  endless.click();
  await app.wait(1);
  assert.ok(app.clicks.length > quiet, 'without a start on its way, the metronome goes on');
  await app.press('#tick');
  await app.press('#listen');
});

test('coach: endless practice goes on to a scale with the same notes', async () => {
  await open(SCALES.replace('tonics=C', 'tonics=C%23,Db'));
  app.find<HTMLInputElement>('#endless').checked = true;
  await app.press('#listen');
  await app.press('#again');
  assert.equal(app.text('#title'), 'C♯ major');
  while (app.text('#title') === 'C♯ major') await app.wait(0.5);
  assert.equal(app.text('#title'), 'D♭ major');
  assert.ok(app.find('#result').hidden, 'the old result is gone');
  assert.match(app.text('#again'), /^Start \(\d s\)$/);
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
