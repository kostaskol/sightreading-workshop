let wakeLock: WakeLockSentinel | null = null;
let isWanted = false;

/** Keeps the screen on or lets it sleep. The player reads the music for minutes without a touch */
export function keepAwake(isOn: boolean) {
  isWanted = isOn;
  void update();
}

async function update() {
  if (!isWanted) {
    void wakeLock?.release();
    wakeLock = null;
    return;
  }
  if (document.hidden || (wakeLock && !wakeLock.released)) return;
  try {
    const lock = await navigator.wakeLock.request('screen');
    // The music can close, or another request can win, while this one waits.
    if (!isWanted || (wakeLock && !wakeLock.released)) void lock.release();
    else wakeLock = lock;
  } catch {
    // Old browsers, plain http and low battery refuse. The screen then sleeps as usual.
  }
}

// The browser drops the lock when the page is hidden.
document.addEventListener('visibilitychange', () => void update());
