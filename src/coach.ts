import {Ear} from './ear.ts';
import {Follower, keyOf, type Verdict} from './follow.ts';
import {explainFailure, listInputs, openMic, type Mic} from './mic.ts';

const find = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const button = find('#listen');
const strip = find('#coach');
const text = find('#coach-text');
const bar = find('#level div');
const inputs = find<HTMLSelectElement>('#inputs');
const again = find('#again');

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
  /** What to color for each step */
  marks: Element[][];
  useFlats: boolean;
  /** Brings a mark into view. */
  reveal(mark: Element): void;
}

let sheet: Sheet = {steps: [], marks: [], useFlats: false, reveal: () => {}};
let follower = new Follower([]);
let mic: Mic | null = null;
let keys: MIDIAccess | null = null;
/** Sound time of the latest samples, so that a new attempt ignores notes that still ring. */
let now = -Infinity;
/** Counts starts and stops, so that a slow permission prompt cannot switch on a coach that is off again. */
let session = 0;

/** Writing the same words again lets a screen reader repeat them, for example after the same wrong note twice. */
function say(message: string, isWrong = false, isAgain = false) {
  if (isAgain || text.textContent !== message) text.textContent = message;
  text.classList.toggle('wrong', isWrong);
  if (isAgain) text.animate([{opacity: 0.2}, {opacity: 1}], 300);
}

function paint() {
  const isShown = isOn();
  sheet.marks.forEach((elements, i) => {
    const isDone = i < follower.at;
    for (const {classList} of elements) {
      classList.toggle('next-note', isShown && i === follower.at);
      classList.toggle('right', isShown && isDone && !follower.missed.has(i));
      classList.toggle('missed', isShown && isDone && follower.missed.has(i));
    }
  });
}

const isOn = () => !strip.hidden;

const ready = () => (follower.notes[follower.at]?.length > 1 ? 'Play the blue notes.' : 'Play the blue note.');

function restart() {
  follower = new Follower(sheet.steps, now);
  if (mic || keys) say(ready());
  paint();
  revealNext();
}

function revealNext() {
  const mark = sheet.marks[follower.at]?.[0];
  if (isOn() && mark) sheet.reveal(mark);
}

/** Shows a new piece, or the same piece drawn again. */
export function showSheet(next: Sheet) {
  const isSame = JSON.stringify(next.steps) === JSON.stringify(sheet.steps);
  sheet = next;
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
  if (verdict.isApart) {
    say('Play the notes together.', true, true);
  } else if (!verdict.isRight) {
    const gap = verdict.pitch - notes[at][0];
    const name = (sheet.useFlats ? FLATS : SHARPS)[verdict.pitch % 12];
    const message = gap % 12 || notes[at].length > 1 ? `You played ${name}. Try again.`
      : `Right name, wrong octave. Play the ${gap > 0 ? 'lower' : 'higher'} ${name}.`;
    say(message, true, true);
  } else if (at < notes.length) {
    say(ready());
    revealNext();
  } else {
    say(`Finished. ${notes.length - missed.size} of ${notes.length} right the first time.`);
  }
  paint();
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
    const heard = ear.hear(sound, time);
    // Loudness in decibels, from -60 to 0.
    bar.style.scale = `${Math.max(0, Math.min(1, 1 + Math.log10(heard.level + 1e-9) / 3))} 1`;
    if (heard.level > FAINT) lastSound = time;
    lastSound ??= time;
    if (time - lastSound > PATIENCE && text.textContent?.startsWith('Play the blue')) {
      say('No sound yet. Check the input and turn up its volume.');
    } else if (heard.level > FAINT && text.textContent?.startsWith('No sound')) {
      say(ready());
    }
    react(heard.pluck && follower.judge(heard.pluck, time));
  };
  step();
}

async function fillInputs(current: string, mine = session) {
  const list = await listInputs().catch(() => []);
  if (mine !== session) return;
  const options = list.map(({id, name}) => new Option(name, id));
  if ('requestMIDIAccess' in navigator) options.push(new Option('MIDI keyboard', MIDI));
  inputs.replaceChildren(...options);
  inputs.value = current;
  inputs.hidden = !options.length;
}

const STORED = 'sound-input';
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
  session++;
  mic?.close();
  mic = null;
  if (keys) {
    keys.onstatechange = null;
    for (const input of keys.inputs.values()) input.onmidimessage = null;
  }
  keys = null;
  bar.style.scale = '0 1';
}

/** Opens the input. A new input keeps the place in the music. */
async function start(id = recallInput(), isSwitch = false) {
  closeMic();
  const mine = session;
  inputs.hidden = !inputs.options.length;
  if (id === MIDI) {
    await startKeys(mine, isSwitch);
    return;
  }
  if (!navigator.mediaDevices) {
    say('The browser allows the microphone only on https or localhost addresses.', true);
    return;
  }
  say('Allow the microphone. The sound stays on this device.');
  try {
    const open = await openMic(id, () => {
      closeMic();
      again.hidden = false;
      say('The sound input was disconnected. Connect it and press Start over.', true);
    });
    if (mine !== session) {
      open.close();
      return;
    }
    mic = open;
    if (id) rememberInput(id);
    if (isSwitch) say(ready());
    else restart();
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
    say(explainFailure(error), true);
    await fillInputs(id ?? '', mine);
  }
}

/** Listens to every MIDI keyboard, so a keyboard plugged in later works too. */
async function startKeys(mine: number, isSwitch: boolean) {
  say('Allow MIDI devices. The notes stay on this device.');
  try {
    const access = await navigator.requestMIDIAccess();
    if (mine !== session) return;
    keys = access;
    rememberInput(MIDI);
    if (isSwitch) say(ready());
    else restart();
    const connect = () => {
      for (const input of access.inputs.values()) {
        input.onmidimessage = ({data, timeStamp}) => {
          const pitch = data && keyOf(data);
          if (pitch !== null && keys === access) react(follower.press(pitch, timeStamp / 1000));
        };
      }
      if (!access.inputs.size) say('No MIDI keyboard found. Connect one and play.', true);
      else if (text.textContent?.startsWith('No MIDI')) say(ready());
    };
    access.onstatechange = connect;
    connect();
  } catch {
    if (mine !== session) return;
    say('The browser blocks MIDI devices. Allow them for this page or choose another input.', true);
  }
  await fillInputs(MIDI, mine);
}

function setOn(isListening: boolean) {
  strip.hidden = !isListening;
  button.ariaPressed = `${isListening}`;
  button.textContent = isListening ? 'Stop listening' : 'Listen to me';
  if (isListening) void start();
  else closeMic();
  paint();
}

/** Turns listening off, for example when the setup screen opens. */
export function stopCoach() {
  if (isOn()) setOn(false);
}

/** `onResize` runs when the strip above the music opens or closes. */
export function initCoach(onResize: () => void) {
  button.addEventListener('click', () => setOn(!isOn()));
  // Messages can wrap onto a second line, which leaves less room for the music.
  let height = 0;
  new ResizeObserver(() => {
    if (strip.offsetHeight === height) return;
    height = strip.offsetHeight;
    onResize();
  }).observe(strip);
  again.addEventListener('click', () => {
    if (mic || keys) restart();
    else void start();
  });
  inputs.addEventListener('change', () => void start(inputs.value, true));
  navigator.mediaDevices?.addEventListener('devicechange', () => {
    if (mic) void fillInputs(mic.id);
  });
}
