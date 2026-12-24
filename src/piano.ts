import {audioContext} from './audio.ts';
import type {Chime} from './backing.ts';

const RATE = 24000;
const SECONDS = 4;
const PARTIALS = 10;
/** How far stiff strings push the partials sharp */
const STIFF = 0.0004;
/** Loudness of one note, low enough for five at once and a click */
const LOUDNESS = 0.1;

const tones = new Map<number, AudioBuffer>();

/** One piano-like note: partials that fade, the high ones first, with two strings slightly apart. */
function tone(pitch: number): AudioBuffer {
  const known = tones.get(pitch);
  if (known) return known;
  const buffer = audioContext().createBuffer(1, RATE * SECONDS, RATE);
  const data = buffer.getChannelData(0);
  const base = 440 * 2 ** ((pitch - 69) / 12);
  for (let n = 1; n <= PARTIALS; n++) {
    for (const apart of [0.9998, 1.0002]) {
      const turn = 2 * Math.PI * n * base * apart * Math.sqrt(1 + STIFF * n * n) / RATE;
      const fade = Math.exp(-(0.7 + n * 0.45) / RATE);
      // Each sample follows from the two before it, which is much faster than a sine for each.
      let [before, last] = [0, (0.5 / n ** 1.4) * Math.sin(turn)];
      for (let i = 1; i < data.length; i++) {
        data[i] += last;
        [before, last] = [last, 2 * Math.cos(turn) * fade * last - fade * fade * before];
      }
    }
  }
  tones.set(pitch, buffer);
  return buffer;
}

/** Makes the notes ready, so that the first chord is not late */
export function prepare(chimes: Chime[]) {
  for (const {pitches} of chimes) pitches.forEach(tone);
}

/**
 * Plays chords on the audio clock
 * @param start when tick 0 sounds
 * @param tick seconds
 * @returns stops the chords
 */
export function playChords(chimes: Chime[], start: number, tick: number): () => void {
  const context = audioContext();
  const all = new GainNode(context, {gain: LOUDNESS});
  all.connect(context.destination);
  const sources = chimes.flatMap(({t, dur, pitches}) => {
    // A note alone sounds much softer than a chord.
    const damper = new GainNode(context, {gain: pitches.length > 1 ? 1 : 2});
    damper.connect(all);
    damper.gain.setTargetAtTime(0, start + (t + dur) * tick, 0.06);
    return pitches.map(pitch => {
      const source = new AudioBufferSourceNode(context, {buffer: tone(pitch)});
      source.connect(damper);
      source.start(start + t * tick);
      return source;
    });
  });
  return () => {
    all.gain.setTargetAtTime(0, context.currentTime, 0.06);
    for (const source of sources) source.stop(context.currentTime + 0.4);
  };
}
