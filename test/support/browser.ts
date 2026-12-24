import {readFileSync} from 'node:fs';
import {mock} from 'node:test';
import {JSDOM} from 'jsdom';

/**
 * Opens the real page in jsdom, with stand-ins for what jsdom lacks: layout, popovers, sound and MIDI.
 * Time moves only through `wait`, so the tests are fast and exact
 */
export async function openApp(hash: string) {
  const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
  const {window} = new JSDOM(html, {url: `http://localhost/${hash}`, pretendToBeVisual: false});
  const {document} = window;
  let clock = 0;
  let frames: (() => void)[] = [];
  const clicks: number[] = [];
  /** Piano notes, which are longer than a click */
  const tones: {time: number; stopped: number}[] = [];
  const key: {onmidimessage: ((event: object) => void) | null} = {onmidimessage: null};

  class Sound {
    connect(next: unknown) {
      return next;
    }
  }
  const audio = {
    AudioContext: class {
      sampleRate = 48000;
      state = 'running';
      destination = {};
      baseLatency = 0;
      get currentTime() {
        return clock;
      }
      addEventListener() {}
      async resume() {}
      getOutputTimestamp = () => ({contextTime: clock, performanceTime: 1});
      createBuffer = (_: number, length: number) => ({length, getChannelData: () => new Float32Array(length)});
    },
    AudioBufferSourceNode: class extends Sound {
      private readonly length: number;
      private readonly tone = {time: 0, stopped: Infinity};
      constructor(_: object, {buffer}: {buffer: {length: number}}) {
        super();
        this.length = buffer.length;
      }
      start(time: number) {
        this.tone.time = time;
        if (this.length > 48000) tones.push(this.tone);
        else clicks.push(time);
      }
      stop(time: number) {
        this.tone.stopped = time;
      }
    },
    BiquadFilterNode: Sound,
    GainNode: class extends Sound {
      gain = {setTargetAtTime() {}};
    },
  };

  const toggle = (element: HTMLElement, newState: string) => {
    element.dispatchEvent(Object.assign(new window.Event('beforetoggle'), {newState}));
  };
  Object.assign(window.HTMLElement.prototype, {
    showPopover() {
      toggle(this as unknown as HTMLElement, 'open');
    },
    hidePopover() {
      toggle(this as unknown as HTMLElement, 'closed');
    },
  });
  const box = {x: 0, y: 0, left: 0, top: 0, right: 100, bottom: 20, width: 100, height: 20};
  Object.assign(window.Element.prototype, {
    animate() {}, scrollBy() {}, scrollTo() {}, scrollIntoView() {}, getBoundingClientRect: () => box,
  });
  Object.assign(window.SVGElement.prototype, {getBBox: () => box});
  Object.defineProperty(window.HTMLElement.prototype, 'clientWidth', {value: 1100});
  Object.defineProperty(window.SVGSVGElement.prototype, 'viewBox', {value: {baseVal: box}});
  Object.defineProperty(window.document, 'scrollingElement', {value: document.documentElement});

  const {navigator} = window;
  Object.defineProperty(navigator, 'requestMIDIAccess', {value: async () => ({inputs: new Map([['keys', key]])})});
  const globals = {
    window, document, navigator, location: window.location, history: window.history, localStorage: window.localStorage,
    Option: window.Option, HTMLElement: window.HTMLElement, getComputedStyle: window.getComputedStyle,
    innerWidth: 1180, innerHeight: 820, scrollY: 0, scrollTo: () => {},
    addEventListener: window.addEventListener.bind(window),
    matchMedia: () => ({matches: false}),
    ResizeObserver: class {
      observe() {}
    },
    requestAnimationFrame: (run: () => void) => frames.push(run),
    cancelAnimationFrame: (id: number) => (frames[id - 1] = () => {}),
    ...audio,
  };
  for (const [name, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, name, {value, configurable: true, writable: true});
  }
  const settle = () => new Promise(resolve => setImmediate(resolve));
  mock.timers.enable({apis: ['setInterval', 'setTimeout']});
  await import('../../src/main.ts');

  const find = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
  return {
    find, clicks, tones, settle,
    all: (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)],
    now: () => clock,
    text: (selector: string) => find(selector).textContent!.replace(/\s+/g, ' ').trim(),
    async press(selector: string) {
      find(selector).click();
      await wait(0);
    },
    /** Opens a list in the top bar, presses some of its choices and closes it */
    async choose(menu: string, ...values: string[]) {
      find(menu).showPopover();
      for (const value of values) find(`${menu} input[value='${value}']`).click();
      const chosen = [...document.querySelectorAll<HTMLInputElement>(`${menu} :checked`)].map(input => input.value);
      const help = find(`${menu} p`).textContent!;
      find(menu).hidePopover();
      await wait(0);
      return {chosen, help};
    },
    play(pitch: number) {
      key.onmidimessage!({data: new Uint8Array([144, pitch, 80]), timeStamp: 1});
    },
    wait,
  };

  async function wait(seconds: number) {
    for (let left = Math.round(seconds * 40); left >= 0; left--) {
      mock.timers.tick(left ? 25 : 1);
      if (left) clock += 0.025;
      await settle();
      const due = frames;
      frames = [];
      for (const run of due) run();
    }
  }
}
