import {EAR_DELAY, PlayAlong, type Hit} from './along.ts';
import {audioContext, heardAt, knownDelay} from './audio.ts';
import {Ear, type Pluck} from './ear.ts';
import {Follower, keyOf, type Verdict} from './follow.ts';
import {explainFailure, listInputs, openMic, type Mic} from './mic.ts';
import {Playhead, timingMark} from './playhead.ts';
import {QUARTER} from './theory.ts';

const find = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const button = find('#listen');
const strip = find('#coach');
const heard = find('#heard');
const level = find('#level');
const bar = find('#level div');
const inputError = find('#input-error');
const result = find('#result');
const resultText = find('#result-text');
const dialog = find<HTMLDialogElement>('#delay-check');
const dialogText = find('#delay-text');
const dialogAgain = find('#delay-again');
const inputs = find<HTMLSelectElement>('#inputs');
const again = find('#again');
const pace = find('#pace');
const checkDelay = find('#delay');

/** A screen can draw more often than the ear needs. */
const PAUSE = 0.012;
/** Seconds without any sound before a hint appears. */
const PATIENCE = 6;
/** Loudness of a guitar that is barely heard. */
const FAINT = 0.0015;


/** The music on the page, as the coach needs it. */
export interface Sheet {
  /** Sounding pitches of the notes that start together, in order */
  steps: number[][];
  /** Ticks from the start of the piece to each step */
  ticks: number[];
  /** What to color for each step */
  marks: Element[][];
  /** The line of music that each step is on, from 0 */
  rows: number[];
  /** Seconds around its time within which a note is on time, when playing along */
  leeway: number;
  useFlats: boolean;
  /** Brings a mark into view. */
  reveal(mark: Element): void;
}

/** The clicks, which the page owns */
export interface Band {
  /** Quarter notes a minute */
  tempo(): number;
  /** Clicks one bar to count in. Resolves to the time of the first beat after it, or null when stopped first */
  countIn(): Promise<number | null>;
  /** Clicks a number of times, a gap apart in seconds. Resolves to the time of the first click */
  clicks(count: number, gap: number): Promise<number | null>;
  /** Ends the clicks that the coach started */
  stop(): void;
}

let band: Band;
let sheet: Sheet = {steps: [], ticks: [], marks: [], rows: [], leeway: 0.1, useFlats: false, reveal: () => {}};
let follower = new Follower([]);
let playhead = new Playhead([], []);

/** Wait for each note, or keep time with a line that moves on */
type Mode = 'wait' | 'along';
let mode: Mode = 'along';

/** A time through the piece with the line */
interface Run {
  along: PlayAlong;
  /** Seconds on the clock when each step is due, as the line shows it */
  due: number[];
  /** Seconds a beat lasts */
  beat: number;
  /** The step that was last brought into view */
  shown: number;
  isOver: boolean;
}

let run: Run | null = null;
/** Clicks to play along with, and the notes heard, to measure the delay of the input */
let checking: {clicks: number[]; heard: number[]} | null = null;
/** Counts runs, so that a count-in that ends late cannot start one that was stopped */
let runs = 0;
let loop = 0;
let lastPluck = 0;
/** Triangles that show which way a note was off the beat */
let pointers: Element[] = [];
let mic: Mic | null = null;
let keys: MIDIAccess | null = null;
/** Sound time of the latest samples, so that a new attempt ignores notes that still ring. */
let now = -Infinity;
/** A picker with nothing else to pick only adds noise. */
const showInputs = (current: string) => (inputs.hidden = ![...inputs.options].some(o => o.value !== current));

/** Counts starts and stops, so that a slow permission prompt cannot switch on a coach that is off again. */
let session = 0;

type Grade = 'right' | 'off-time' | 'wrong';

/** Shows the note just played, colored like the notes on the music */
function showHeard(pitch: number, grade: Grade) {
  const name = (sheet.useFlats ? FLATS : SHARPS)[pitch % 12] + (Math.floor(pitch / 12) - 1);
  const words: Record<Grade, string> = {'right': 'right', 'off-time': 'off the beat', 'wrong': 'wrong'};
  const hidden = Object.assign(document.createElement('span'), {className: 'sr-only', textContent: ` ${words[grade]}`});
  heard.replaceChildren(name, hidden);
  heard.className = grade;
  heard.hidden = false;
  heard.animate([{opacity: 0.3}, {opacity: 1}], 200);
}

/** A problem with the input, shown under its picker. A warning is quieter than an error */
function showProblem(message: string, isWarning = false) {
  inputError.textContent = message;
  inputError.classList.toggle('warning', isWarning);
  inputError.hidden = false;
  inputs.ariaInvalid = `${!isWarning}`;
}

function clearProblem() {
  inputError.hidden = true;
  inputError.textContent = '';
  inputs.ariaInvalid = null;
}

function showResult(...parts: [text: string, grade: Grade][]) {
  const title = Object.assign(document.createElement('strong'), {textContent: 'Finished'});
  const spans = parts.map(([words, grade]) => Object.assign(document.createElement('span'), {
    className: grade, textContent: words,
  }));
  resultText.replaceChildren(title, ...spans);
  result.hidden = false;
}

function paint() {
  const isShown = isOn();
  const along = run?.along;
  const judge = along?.follower ?? follower;
  for (const pointer of pointers) pointer.remove();
  pointers = [];
  sheet.marks.forEach((elements, i) => {
    const isDone = i < judge.at;
    const isMissed = judge.missed.has(i);
    const timing = isMissed ? undefined : along?.timingAt(i);
    const isOff = timing === 'early' || timing === 'late';
    for (const {classList} of elements) {
      classList.toggle('next-note', isShown && !run && i === judge.at);
      classList.toggle('right', isShown && isDone && !isMissed && !isOff);
      classList.toggle('off-time', isShown && isDone && isOff);
      classList.toggle('missed', isShown && isDone && isMissed);
    }
    const pointer = isShown && isOff && timingMark(elements, timing === 'early');
    if (pointer) pointers.push(pointer);
  });
}

const isOn = () => !strip.hidden;

function restart() {
  stopRun();
  follower = new Follower(sheet.steps, now);
  heard.hidden = true;
  result.hidden = true;
  paint();
  revealNext();
  showButtons();
}

function showButtons() {
  const isWaiting = mode === 'wait' || (run && !run.isOver);
  const hasProgress = follower.at > 0 || follower.missed.size > 0;
  again.textContent = isWaiting ? 'Start over' : 'Start';
  again.classList.toggle('main', !isWaiting);
  // Waiting for the first note, there is nothing to start over.
  again.hidden = !!(mic || keys) && mode === 'wait' && !hasProgress;
  checkDelay.hidden = mode !== 'along' || !(mic || keys);
}

/** Ends a run or a delay check, and the clicks that came with it */
function stopRun() {
  const wasBusy = run || checking;
  runs++;
  run = null;
  checking = null;
  cancelAnimationFrame(loop);
  playhead.hide();
  if (wasBusy) band.stop();
  showButtons();
}

/** Counts in, then moves the line through the piece on the clock of the sound */
async function startRun() {
  stopRun();
  follower = new Follower(sheet.steps, now);
  heard.hidden = true;
  result.hidden = true;
  paint();
  const mine = runs;
  const first = await band.countIn();
  if (first === null || mine !== runs) return;
  const tick = 60 / band.tempo() / QUARTER;
  const due = sheet.ticks.map(t => first + t * tick);
  const delay = delayOf(inputId());
  run = {along: new PlayAlong(sheet.steps, due.map(t => t + delay), sheet.leeway), due, beat: tick * QUARTER, shown: -1,
    isOver: false};
  showButtons();
  paint();
  if (!mic) loop = requestAnimationFrame(onFrame);
}

/** Keeps the line and the verdicts going when no sound input calls `follow` */
function onFrame() {
  if (mic || !(run || checking)) return;
  follow(audioContext().currentTime, null);
  loop = requestAnimationFrame(onFrame);
}

/** One moment of a run or a delay check: a pluck if there is one, notes whose moment passed, the line */
function follow(time: number, pluck: Pluck | null) {
  if (checking) {
    if (pluck && pluck.id !== lastPluck) checking.heard.push(time - pluck.age - EAR_DELAY);
    if (pluck) lastPluck = pluck.id;
    if (checking.clicks.length && time > checking.clicks.at(-1)! + 0.6) endCheck();
    return;
  }
  if (!run || run.isOver) return;
  const {along, due, beat} = run;
  if (pluck) answer(along.judge(pluck, time));
  if (along.close(time).length) paint();
  run.shown = moveLine(time, due, beat, run.shown);
  if (along.isDone && time > due.at(-1)! + beat) endRun();
}

/**
 * Puts the line where the clock is, and brings the next step into view a little early
 * @param shown the step last brought into view
 * @returns the step now in view
 */
function moveLine(time: number, due: number[], beat: number, shown: number, isGuide = false): number {
  const at = due.findLastIndex(t => t <= time);
  const step = Math.max(0, at);
  const share = at < 0 ? 0 : at + 1 < due.length ? (time - due[at]) / (due[at + 1] - due[at]) : (time - due[at]) / beat;
  const ahead = share > 0.6 && at + 1 < due.length ? step + 1 : step;
  if (ahead !== shown) sheet.reveal(sheet.marks[ahead][0]);
  playhead.show(step, share, isGuide);
  return ahead;
}

/** The player's own metronome: when its first beat after the count-in sounds, and how long a tick lasts, in seconds */
let clicking: {start: number; tick: number; shown: number} | null = null;
let clickLoop = 0;

/**
 * Moves the line with the player's own metronome, outside a run
 * @param start the time of the first beat after the count-in, or null when the metronome stops
 */
export function moveWithClicks(start: number | null) {
  cancelAnimationFrame(clickLoop);
  clicking = start === null ? null : {start, tick: 60 / band.tempo() / QUARTER, shown: -1};
  if (!run && !checking) playhead.hide();
  if (clicking) clickLoop = requestAnimationFrame(onClick);
}

function onClick() {
  if (!clicking) return;
  clickLoop = requestAnimationFrame(onClick);
  if (run || checking || !sheet.ticks.length) return;
  const time = audioContext().currentTime;
  const due = sheet.ticks.map(t => clicking!.start + t * clicking!.tick);
  const beat = clicking.tick * QUARTER;
  if (time > due.at(-1)! + beat) playhead.hide();
  else clicking.shown = moveLine(time, due, beat, clicking.shown, true);
}

function endRun() {
  if (!run) return;
  run.isOver = true;
  playhead.hide();
  band.stop();
  const {along} = run;
  const count = along.times.length;
  const steps = [...Array(count).keys()];
  const onTime = steps.filter(i => !along.follower.missed.has(i) && along.timingAt(i) === 'on-time').length;
  const off = steps.filter(i => !along.follower.missed.has(i) && along.timingAt(i) && along.timingAt(i) !== 'on-time');
  const bad = along.follower.missed.size;
  showResult(
    [`${onTime} of ${count} on time`, 'right'],
    ...(off.length ? [[`${off.length} early or late`, 'off-time'] as [string, Grade]] : []),
    ...(bad ? [[`${bad} missed or wrong`, 'wrong'] as [string, Grade]] : []),
  );
  showButtons();
  paint();
}

function answer(hit: Hit | null) {
  if (!hit) return;
  const isOff = hit.timing === 'early' || hit.timing === 'late';
  showHeard(hit.pitch, !hit.isRight || hit.isApart ? 'wrong' : isOff ? 'off-time' : 'right');
  paint();
}

/** Clicks 12 times at 80 a minute. The notes played on the last 8 show how late the input hears them */
async function startCheck() {
  stopRun();
  dialogText.textContent = 'Play any note on each click after the first 4.';
  dialogAgain.hidden = true;
  if (!dialog.open) dialog.showModal();
  const mine = runs;
  const gap = 0.75;
  // Set before the clicks start, so that closing the dialog stops them.
  checking = {clicks: [], heard: []};
  const first = await band.clicks(12, gap);
  if (first === null || mine !== runs || !checking) return;
  checking.clicks = Array.from({length: 8}, (_, i) => first + (i + 4) * gap);
  if (!mic) loop = requestAnimationFrame(onFrame);
}

function endCheck() {
  if (!checking) return;
  const {clicks, heard} = checking;
  stopRun();
  const delays = clicks.flatMap(click => {
    const near = heard.filter(t => Math.abs(t - click) < 0.3).sort((a, b) => Math.abs(a - click) - Math.abs(b - click));
    return near.length ? [near[0] - click] : [];
  }).sort((a, b) => a - b);
  if (delays.length < 5) {
    dialogText.textContent = 'Too few notes landed on the clicks.';
    dialogAgain.hidden = false;
    return;
  }
  const delay = Math.max(0, Math.min(0.4, delays[Math.floor(delays.length / 2)]));
  rememberDelay(inputId(), delay);
  dialogText.textContent = `Your input is ${Math.round(delay * 1000)} ms late. The timing now allows for that.`;
}

function revealNext() {
  const mark = sheet.marks[follower.at]?.[0];
  if (isOn() && mark) sheet.reveal(mark);
}

/** Shows a new piece, or the same piece drawn again. */
export function showSheet(next: Sheet) {
  const isSame = JSON.stringify([next.steps, next.ticks]) === JSON.stringify([sheet.steps, sheet.ticks]);
  sheet = next;
  playhead.hide();
  playhead = new Playhead(next.marks, next.rows);
  if (!isSame) {
    restart();
    return;
  }
  paint();
  revealNext();
}

const SHARPS = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
const FLATS = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];

function react(verdict: Verdict | null) {
  if (!verdict) return;
  const {at, notes, missed} = follower;
  showHeard(verdict.pitch, verdict.isRight && !verdict.isApart ? 'right' : 'wrong');
  if (verdict.isRight && at < notes.length) revealNext();
  else if (at === notes.length) showResult([`${notes.length - missed.size} of ${notes.length} right the first time`, 'right']);
  paint();
  showButtons();
}

function listen(open: Mic) {
  const ear = new Ear(open.rate);
  const sound = new Float32Array(ear.size);
  let last = -Infinity;
  let lastSound: number | null = null;
  const step = () => {
    if (mic !== open) return;
    requestAnimationFrame(step);
    const time = open.read(sound);
    if (time - last < PAUSE) return;
    last = time;
    now = time;
    const sounds = ear.hear(sound, time);
    // Loudness in decibels, from -60 to 0.
    bar.style.scale = `${Math.max(0, Math.min(1, 1 + Math.log10(sounds.level + 1e-9) / 3))} 1`;
    if (sounds.level > FAINT) lastSound = time;
    lastSound ??= time;
    if (time - lastSound > PATIENCE && mode === 'wait' && inputError.hidden) {
      showProblem('No sound yet. Check the input and turn up its volume.', true);
    } else if (sounds.level > FAINT && inputError.classList.contains('warning')) {
      clearProblem();
    }
    // Before a start, playing along has nothing to judge.
    if (run || checking) follow(time, sounds.pluck);
    else if (mode === 'wait') react(sounds.pluck && follower.judge(sounds.pluck, time));
  };
  step();
}

async function fillInputs(current: string, mine = session) {
  const list = await listInputs().catch(() => []);
  if (mine !== session) return;
  const options = list.map(({id, name}) => new Option(name, id));
  // Browsers hide the names of microphones until the page may use one. This opens the default.
  if (!options.length) options.push(new Option('Microphone', ''));
  if ('requestMIDIAccess' in navigator) options.push(new Option('MIDI keyboard', MIDI));
  inputs.replaceChildren(...options);
  inputs.value = current;
  showInputs(current);
}

const STORED = 'sound-input';
const MODE = 'listen-mode';
const DELAYS = 'input-delays';

/** Seconds that an input hears notes late, as the delay check measured it */
function delayOf(id: string): number {
  try {
    const known = JSON.parse(localStorage.getItem(DELAYS) ?? '{}')[id];
    if (typeof known === 'number') return known;
  } catch {}
  // A keyboard sends its keys at once. A sound input hears a note after the clicks have reached the player.
  return id === MIDI ? 0 : knownDelay() + 0.01;
}

function rememberDelay(id: string, delay: number) {
  try {
    const known = JSON.parse(localStorage.getItem(DELAYS) ?? '{}');
    localStorage.setItem(DELAYS, JSON.stringify({...known, [id]: delay}));
  } catch {}
}

const inputId = () => (keys ? MIDI : mic?.id ?? '');
/** The input choice for every MIDI keyboard. Sound inputs have long, random ids */
const MIDI = 'midi';

// Some browsers block storage. The browser then picks the input.
function recallInput(): string | null {
  try {
    return localStorage.getItem(STORED);
  } catch {
    return null;
  }
}

function rememberInput(id: string) {
  try {
    localStorage.setItem(STORED, id);
  } catch {}
}

function forgetInput() {
  try {
    localStorage.removeItem(STORED);
  } catch {}
}

function closeMic() {
  stopRun();
  session++;
  mic?.close();
  mic = null;
  if (keys) {
    keys.onstatechange = null;
    for (const input of keys.inputs.values()) input.onmidimessage = null;
  }
  keys = null;
  bar.style.scale = '0 1';
  level.hidden = false;
  heard.hidden = true;
  result.hidden = true;
  clearProblem();
}

/** Opens the input. A new input keeps the place in the music. */
async function start(id = recallInput(), isSwitch = false) {
  closeMic();
  const mine = session;
  showInputs(id ?? '');
  // Keys are exact, so loudness says nothing.
  level.hidden = id === MIDI;
  if (id === MIDI) {
    await startKeys(mine, isSwitch);
    return;
  }
  if (!navigator.mediaDevices) {
    showProblem('The browser allows the microphone only on https or localhost addresses.');
    return;
  }
  try {
    const open = await openMic(id, () => {
      closeMic();
      showButtons();
      showProblem('The sound input was disconnected. Connect it and try again.');
    });
    if (mine !== session) {
      open.close();
      return;
    }
    mic = open;
    showButtons();
    if (id !== null) rememberInput(id || open.id);
    if (!isSwitch) restart();
    listen(open);
    await fillInputs(open.id, mine);
  } catch (error) {
    if (mine !== session) return;
    // A remembered input can be gone or busy. The browser's own choice may still work.
    if (id && !isSwitch) {
      forgetInput();
      void start(null);
      return;
    }
    showProblem(explainFailure(error));
    await fillInputs(id ?? '', mine);
  }
}

/** Listens to every MIDI keyboard, so a keyboard plugged in later works too. */
async function startKeys(mine: number, isSwitch: boolean) {
  try {
    const access = await navigator.requestMIDIAccess();
    if (mine !== session) return;
    keys = access;
    showButtons();
    rememberInput(MIDI);
    if (!isSwitch) restart();
    const connect = () => {
      for (const input of access.inputs.values()) {
        input.onmidimessage = ({data, timeStamp}) => {
          const pitch = data && keyOf(data);
          if (pitch === null || keys !== access) return;
          if (checking) checking.heard.push(heardAt(timeStamp));
          else if (run && !run.isOver) answer(run.along.press(pitch, heardAt(timeStamp)));
          else if (!run && mode === 'wait') react(follower.press(pitch, timeStamp / 1000));
        };
      }
      if (!access.inputs.size) showProblem('No MIDI keyboard found. Connect one and play.');
      else clearProblem();
    };
    access.onstatechange = connect;
    connect();
  } catch {
    if (mine !== session) return;
    showProblem('The browser blocks MIDI devices. Allow them for this page or choose another input.');
  }
  await fillInputs(MIDI, mine);
}

function setOn(isListening: boolean) {
  strip.hidden = !isListening;
  button.ariaPressed = `${isListening}`;
  if (isListening) void start();
  else closeMic();
  paint();
}

/** Turns listening off, for example when the setup screen opens. */
export function stopCoach() {
  if (isOn()) setOn(false);
}

/** Whether the coach checks only the notes and waits for each one */
export const isAtOwnPace = () => mode === 'wait';

/** Whether the coach keeps time with a line, so the clicks belong to it */
export const isPlayingAlong = () => mode === 'along' && !!run && !run.isOver;

/** Stops the line, for example when the tempo changes, so that the next start uses the new tempo */
export function stopPlayAlong() {
  if (run || checking) restart();
}

/**
 * `onResize` runs when the strip above the music opens or closes. `clicks` is the metronome of the page
 */
export function initCoach(onResize: () => void, clicks: Band) {
  band = clicks;
  try {
    if (localStorage.getItem(MODE) === 'wait') mode = 'wait';
  } catch {}
  pace.querySelector<HTMLInputElement>(`[value='${mode}']`)!.checked = true;
  pace.addEventListener('change', event => {
    mode = (event.target as HTMLInputElement).value === 'wait' ? 'wait' : 'along';
    try {
      localStorage.setItem(MODE, mode);
    } catch {}
    restart();
  });
  checkDelay.addEventListener('click', () => void startCheck());
  dialogAgain.addEventListener('click', () => void startCheck());
  find('#delay-close').addEventListener('click', () => dialog.close());
  // Closing ends the clicks of a check that is still going.
  dialog.addEventListener('close', () => {
    if (checking) stopRun();
  });
  find('#result-close').addEventListener('click', () => (result.hidden = true));
  button.addEventListener('click', () => setOn(!isOn()));
  // Messages can wrap onto a second line, which leaves less room for the music.
  let height = 0;
  new ResizeObserver(() => {
    if (strip.offsetHeight === height) return;
    height = strip.offsetHeight;
    onResize();
  }).observe(strip);
  again.addEventListener('click', () => {
    if (!mic && !keys) void start();
    else if (mode === 'along') void startRun();
    else restart();
  });
  inputs.addEventListener('change', () => void start(inputs.value, true));
  navigator.mediaDevices?.addEventListener('devicechange', () => {
    if (mic) void fillInputs(mic.id);
  });
}
