let shared: AudioContext | null = null;

/**
 * One audio clock for the input, the clicks and the line that plays along, so that their times compare.
 * Make it first from a click, so that Safari lets it start
 */
export function audioContext(): AudioContext {
  if (shared) return shared;
  const context = new AudioContext({latencyHint: 'interactive'});
  // Phones can pause the sound, for example during a call.
  context.addEventListener('statechange', () => {
    if (context.state === 'suspended') void context.resume().catch(() => {});
  });
  shared = context;
  return context;
}

/** The time on the audio clock that was being heard at a moment of `performance.now()`, such as a MIDI key press */
export function heardAt(milliseconds: number): number {
  const context = audioContext();
  const {contextTime, performanceTime} = context.getOutputTimestamp();
  if (contextTime === undefined || performanceTime === undefined || !performanceTime) {
    return context.currentTime - (performance.now() - milliseconds) / 1000;
  }
  return contextTime + (milliseconds - performanceTime) / 1000;
}

/** Seconds from a sound leaving the page to it coming back through an input, as far as the browser knows */
export function knownDelay(): number {
  const context = audioContext();
  return context.baseLatency + (context.outputLatency || 0);
}
