/** Sounding pitch of each open string, lowest first. Guitar music is written an octave higher than it sounds. */
export const STRINGS = [40, 45, 50, 55, 59, 64];
/** Neck positions in use. A position is named after the fret under the first finger. */
export const NECK = [1, 2, 3, 5, 7, 9];

export interface Spot {
  string: number;
  fret: number;
}

const SPAN = 3;

/** Every place to play one pitch with the hand in a position. The first and last fingers can stretch one fret. */
export function spots(pitch: number, position: number): Spot[] {
  return STRINGS.map((open, string) => ({string, fret: pitch - open})).filter(({fret}) => {
    return fret === 0 || (fret >= Math.max(position - 1, 1) && fret <= position + 4);
  });
}

function effort({fret}: Spot, position: number): number {
  if (fret === 0) return position === 1 ? 0 : 3;
  return fret < position || fret > position + SPAN ? 2 : 0.1;
}

/** The easiest way to play pitches at the same time, lowest first, over a bass note that may already be held. */
export function place(pitches: number[], position: number, held?: Spot): Spot[] | null {
  let best: Spot[] | null = null;
  let least = Infinity;
  const search = (chosen: Spot[], cost: number) => {
    if (cost >= least) return;
    if (chosen.length === pitches.length) {
      best = chosen;
      least = cost;
      return;
    }
    const below = chosen.at(-1) ?? held;
    for (const spot of spots(pitches[chosen.length], position)) {
      if (below && spot.string <= below.string) continue;
      const frets = [held, ...chosen, spot].flatMap(s => (s?.fret ? [s.fret] : []));
      if (Math.max(...frets) - Math.min(...frets) > SPAN) continue;
      search([...chosen, spot], cost + effort(spot, position));
    }
  };
  search([], 0);
  return best;
}

/** Fretting fingers for notes played together. The index finger is 1 and an open string is 0. */
export function fretFingers(played: Spot[], position: number): number[] {
  const fretted = played.filter(s => s.fret).sort((a, b) => a.fret - b.fret || a.string - b.string);
  const fingers = fretted.map(s => Math.min(Math.max(s.fret - position + 1, 1), 4));
  for (let i = 1; i < fingers.length; i++) fingers[i] = Math.max(fingers[i], fingers[i - 1] + 1);
  for (let i = fingers.length - 1, most = 4; i >= 0; i--, most--) fingers[i] = Math.min(fingers[i], most);
  return played.map(s => (s.fret ? fingers[fretted.indexOf(s)] : 0));
}
