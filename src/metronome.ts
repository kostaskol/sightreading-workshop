import {QUARTER, type Meter} from './theory.ts';

/** Common metronome markings, in quarter notes per minute. */
export const TEMPOS = [
  40, 44, 48, 52, 56, 60, 63, 66, 69, 72, 76, 80, 84, 88, 92, 96, 100, 104, 108, 112, 116, 120, 126, 132, 138, 144,
  152, 160,
];

/** Seconds from each click to the next, through one bar. The tempo counts quarter notes in every meter. */
export const clickGaps = ({beats}: Meter, tempo: number) => beats.map(ticks => (ticks / QUARTER) * (60 / tempo));

/** How far ahead the clicks go to the audio clock. Timers in a busy page can run late by this much. */
const AHEAD = 0.1;

/**
 * Clicks on every beat, louder on the first beat of the bar. The first bar is a count-in.
 * `onBeat` runs as each click sounds.
 */
export class Metronome {
  private context?: AudioContext;
  private noise?: AudioBuffer;
  private timer = 0;
  private run = 0;
  private gaps: number[] = [];
  private next = 0;
  private beat = 0;
  private isCountIn = true;
  private onBeat: (beat: number, isCountIn: boolean) => void;

  constructor(onBeat: (beat: number, isCountIn: boolean) => void) {
    this.onBeat = onBeat;
  }

  isOn = false;

  start(gaps: number[]) {
    this.stop();
    this.isOn = true;
    const context = (this.context ??= new AudioContext({latencyHint: 'interactive'}));
    this.noise ??= makeNoise(context);
    this.gaps = gaps;
    this.beat = 0;
    this.isCountIn = true;
    const run = this.run;
    // The audio clock jumps forward once the sound starts.
    void context.resume().then(() => {
      if (run !== this.run) return;
      this.next = context.currentTime + 0.1;
      this.timer = setInterval(() => this.schedule(), 25);
      this.schedule();
    });
  }

  /** Changes the tempo from the next click, without a new count-in. */
  set(gaps: number[]) {
    this.gaps = gaps;
    this.beat %= gaps.length;
  }

  stop() {
    clearInterval(this.timer);
    this.isOn = false;
    this.run++;
  }

  private schedule() {
    const context = this.context!;
    while (this.next < context.currentTime + AHEAD) {
      const {beat, isCountIn, run} = this;
      this.click(this.next, beat === 0);
      setTimeout(() => run === this.run && this.onBeat(beat, isCountIn), (this.next - context.currentTime) * 1000);
      this.next += this.gaps[beat];
      this.beat = (beat + 1) % this.gaps.length;
      if (this.beat === 0) this.isCountIn = false;
    }
  }

  // Noise has no pitch, so a microphone that listens to the player does not hear the clicks as notes.
  private click(time: number, isAccent: boolean) {
    const context = this.context!;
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
