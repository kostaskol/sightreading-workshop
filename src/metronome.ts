import {audioContext} from './audio.ts';
import {QUARTER, type Meter} from './theory.ts';

/** In quarter notes per minute. Starts below the 40 of a mechanical metronome, for beginners */
export const TEMPO = {min: 20, max: 208};

/**
 * A whole tempo within the range, or null when the text is not a number
 * @param rate how many of the counted notes fill a quarter note
 */
export function toTempo(text: string | null, rate = 1): number | null {
  const value = Math.round(Number(text) / rate);
  if (!text?.trim() || !Number.isFinite(value)) return null;
  return Math.min(TEMPO.max, Math.max(TEMPO.min, value));
}

/** Where a bar has only one beat, the clicks count its eighth notes. One click does not give a tempo. */
export const clicksOf = ({beats}: Meter) => (beats.length > 1 ? beats : [6, 6, 6]);

/** Seconds from each click to the next, through one bar. The tempo counts quarter notes in every meter. */
export const clickGaps = (meter: Meter, tempo: number) => clicksOf(meter).map(t => (t / QUARTER) * (60 / tempo));

/** The note that a click stands for, and how many of them fill a quarter note. Uneven beats count in quarter notes. */
export function clickNote(meter: Meter): {sign: string; rate: number} {
  const clicks = clicksOf(meter);
  if (clicks.every(ticks => ticks === 6)) return {sign: '♪', rate: 2};
  if (clicks.every(ticks => ticks === 18)) return {sign: '♩.', rate: 2 / 3};
  return {sign: '♩', rate: 1};
}

/** How far ahead the clicks go to the audio clock. Timers in a busy page can run late by this much. */
const AHEAD = 0.1;

export interface Run {
  /** Bars to count in, 1 if not given */
  countIn?: number;
  /** Clicks only during the count-in, and goes on counting the beats without a sound. It can change at any time */
  isQuiet?: boolean;
  /** Stops after this many clicks, the count-in included */
  clicks?: number;
  /** Runs one beat after the last of those clicks */
  onEnd?: () => void;
}

/**
 * Clicks on every beat, louder on the first beat of the bar, after a count-in.
 * `onBeat` runs as each click sounds.
 */
export class Metronome {
  private noise?: AudioBuffer;
  private timer = 0;
  private run = 0;
  private gaps: number[] = [];
  private next = 0;
  private beat = 0;
  /** Bars of the count-in still to come */
  private countIn = 1;
  private onBeat: (beat: number, isCountIn: boolean) => void;

  constructor(onBeat: (beat: number, isCountIn: boolean) => void) {
    this.onBeat = onBeat;
  }

  isOn = false;
  isQuiet = false;
  /** Clicks still to come. It can change at any time */
  left = Infinity;
  private onEnd?: () => void;

  /**
   * Starts with a count-in
   * @returns the time of the first click on the audio clock, or null when another start or a stop came first
   */
  async start(
    gaps: number[], {countIn = 1, isQuiet = false, clicks = Infinity, onEnd}: Run = {},
  ): Promise<number | null> {
    this.stop();
    this.isOn = true;
    this.isQuiet = isQuiet;
    this.left = clicks;
    this.onEnd = onEnd;
    const context = audioContext();
    this.noise ??= makeNoise(context);
    this.gaps = gaps;
    this.beat = 0;
    this.countIn = countIn;
    const run = this.run;
    // The audio clock jumps forward once the sound starts.
    await context.resume();
    if (run !== this.run) return null;
    this.next = context.currentTime + 0.1;
    const first = this.next;
    this.timer = setInterval(() => this.schedule(), 25);
    this.schedule();
    return first;
  }

  stop() {
    clearInterval(this.timer);
    this.isOn = false;
    this.run++;
  }

  private schedule() {
    const context = audioContext();
    while (this.next < context.currentTime + AHEAD) {
      if (this.left-- <= 0) {
        this.stop();
        const {run} = this;
        setTimeout(() => run === this.run && this.onEnd?.(), (this.next - context.currentTime) * 1000);
        return;
      }
      const {beat, run} = this;
      const isCountIn = this.countIn > 0;
      if (isCountIn || !this.isQuiet) this.click(this.next, beat === 0);
      setTimeout(() => run === this.run && this.onBeat(beat, isCountIn), (this.next - context.currentTime) * 1000);
      this.next += this.gaps[beat];
      this.beat = (beat + 1) % this.gaps.length;
      if (this.beat === 0) this.countIn--;
    }
  }

  // Noise has no pitch, so a microphone that listens to the player does not hear the clicks as notes.
  private click(time: number, isAccent: boolean) {
    const context = audioContext();
    const source = new AudioBufferSourceNode(context, {buffer: this.noise});
    const filter = new BiquadFilterNode(context, {type: 'bandpass', frequency: isAccent ? 3000 : 1800, Q: 0.8});
    const gain = new GainNode(context, {gain: isAccent ? 1 : 0.55});
    source.connect(filter).connect(gain).connect(context.destination);
    source.start(time);
  }
}

/** A short burst of noise that fades out fast. */
function makeNoise(context: AudioContext): AudioBuffer {
  const buffer = context.createBuffer(1, Math.round(context.sampleRate * 0.03), context.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 4;
  return buffer;
}
