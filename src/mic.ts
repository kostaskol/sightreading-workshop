export interface Mic {
  /** Id of the sound input in use. */
  id: string;
  rate: number;
  /** Fills the buffer with the latest samples and returns the time of the last one in seconds. */
  read(sound: Float32Array<ArrayBuffer>): number;
  close(): void;
}

/** Opens a sound input. `onLost` runs when the input disappears, for example when its cable comes out. */
export async function openMic(id: string | null, onLost: () => void): Promise<Mic> {
  // Made before the first wait, while the click still counts, so that Safari lets it start.
  const context = new AudioContext({latencyHint: 'interactive'});
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      ...(id && {deviceId: {ideal: id}}),
      // Made for speech. They would cut off notes that ring.
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
      // An audio interface puts each of its inputs on a channel. The analyser mixes both.
      channelCount: {ideal: 2},
    },
  }).catch(error => {
    void context.close();
    throw error;
  });
  const [track] = stream.getAudioTracks();
  const analyser = new AnalyserNode(context);
  try {
    context.createMediaStreamSource(stream).connect(analyser);
    await context.resume();
  } catch (error) {
    track.stop();
    void context.close();
    throw error;
  }
  track.addEventListener('ended', onLost);
  // Phones can pause the sound, for example during a call.
  context.addEventListener('statechange', () => {
    if (context.state === 'suspended') void context.resume();
  });
  return {
    id: track.getSettings().deviceId ?? '',
    rate: context.sampleRate,
    read(sound) {
      if (analyser.fftSize !== sound.length) analyser.fftSize = sound.length;
      analyser.getFloatTimeDomainData(sound);
      return context.currentTime;
    },
    close() {
      track.removeEventListener('ended', onLost);
      track.stop();
      void context.close();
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
