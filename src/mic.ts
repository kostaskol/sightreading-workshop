import {audioContext} from './audio.ts';

export interface Mic {
  /** Id of the sound input in use. */
  id: string;
  rate: number;
  /** Fills the buffer with the latest samples and returns the time of the last one in seconds. */
  read(sound: Float32Array<ArrayBuffer>): number;
  close(): void;
}

/**
 * Opens a sound input. `onLost` runs when the input disappears, for example when its cable comes out.
 * For a voice, the browser takes out the piano chords that the page plays
 */
export async function openMic(id: string | null, isVoice: boolean, onLost: () => void): Promise<Mic> {
  // Made before the first wait, while the click still counts, so that Safari lets it start.
  const context = audioContext();
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      ...(id && {deviceId: {ideal: id}}),
      // Made for speech. They would cut off notes that ring.
      echoCancellation: isVoice,
      noiseSuppression: false,
      autoGainControl: false,
      // An audio interface puts each of its inputs on a channel. The analyser mixes both.
      channelCount: {ideal: 2},
    },
  });
  const [track] = stream.getAudioTracks();
  const analyser = new AnalyserNode(context);
  let source: MediaStreamAudioSourceNode | undefined;
  try {
    source = context.createMediaStreamSource(stream);
    source.connect(analyser);
    await context.resume();
  } catch (error) {
    track.stop();
    source?.disconnect();
    throw error;
  }
  track.addEventListener('ended', onLost);
  return {
    id: track.getSettings().deviceId ?? '',
    rate: context.sampleRate,
    read(sound) {
      if (analyser.fftSize !== sound.length) analyser.fftSize = sound.length;
      analyser.getFloatTimeDomainData(sound);
      return context.currentTime;
    },
    // The clock stays, since the clicks run on it too.
    close() {
      track.removeEventListener('ended', onLost);
      track.stop();
      source.disconnect();
    },
  };
}

/** Sound inputs by id. Their names are known only after the player allows the microphone. */
export async function listInputs(): Promise<{id: string; name: string}[]> {
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices.filter(d => d.kind === 'audioinput' && d.label).map(d => ({id: d.deviceId, name: d.label}));
}

export function explainFailure(error: unknown): string {
  const name = error instanceof DOMException ? error.name : '';
  if (name === 'NotAllowedError') return 'The browser blocks the microphone. Allow it for this page and try again.';
  if (name === 'NotFoundError') return 'No sound input found. Connect a microphone or an audio interface.';
  if (name === 'NotReadableError') return 'Another program is using this sound input. Close it and try again.';
  return 'The sound input did not open. Try again or choose another one.';
}
