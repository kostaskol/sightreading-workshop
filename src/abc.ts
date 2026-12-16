import type {Event, Piece, Position} from './generate.ts';
import {barLength, signature, sum, type Key, type Meter, type Note} from './theory.ts';

const LETTERS = 'CDEFGAB';
const ACCIDENTALS: Record<number, string> = {[-2]: '__', [-1]: '_', 0: '=', 1: '^', 2: '^^'};
/** Lengths one note symbol can show, longest first. */
const WRITABLE = [72, 48, 36, 24, 18, 12, 9, 6, 4, 3];

export interface Layout {
  barsPerLine: number;
  fingers: boolean;
}

/** Writes a piece in ABC notation, one ABC unit per sixteenth. */
export function toAbc({key, meter, bars}: Piece, name: string, meterName: string, layout: Layout): string {
  const shown: Record<'right' | 'left', Position | null> = {right: null, left: null};
  const writeBar = (events: Event[], hand: 'right' | 'left') => {
    if (!events.some(e => e.notes.length)) return `z${barLength(meter) / 3}`;
    const accidentals = new Map<number, number>();
    const starts = new Set(meter.beats.map((_, i) => sum(meter.beats.slice(0, i))));
    let tripletLeft = 0;
    return events.map(event => {
      let prefix = starts.has(event.t) ? ' ' : '';
      if (event.triplet && tripletLeft-- === 0) {
        prefix += '(3';
        tripletLeft = 2;
      }
      if (layout.fingers && event.notes.length && !samePosition(shown[hand], event.position)) {
        shown[hand] = event.position;
        prefix += fingering(event.notes.map(n => n.step), event.position, hand).map(f => `!${f}!`).join('');
      }
      return prefix + writeEvent(event, key, meter, accidentals);
    }).join('');
  };

  const lines = [
    'X:1', `M:${meterName}`, 'L:1/16', `K:${name}`,
    '%%score {RH | LH}', '%%stretchlast 1', 'V:RH clef=treble', 'V:LH clef=bass',
  ];
  for (let i = 0; i < bars.length; i += layout.barsPerLine) {
    const row = bars.slice(i, i + layout.barsPerLine);
    const end = i + layout.barsPerLine >= bars.length ? '|]' : '|';
    lines.push(`[V:RH]${row.map(b => writeBar(b.right, 'right')).join('|')}${end}`);
    lines.push(`[V:LH]${row.map(b => writeBar(b.left, 'left')).join('|')}${end}`);
  }
  return lines.join('\n');
}

const samePosition = (a: Position | null, b: Position) => a?.[0] === b[0] && a[1] === b[1];

/** Fingers for notes played together, lowest note first. No finger plays two notes. */
export function fingering(steps: number[], position: Position, hand: 'right' | 'left'): number[] {
  const span: Position = [steps[0], steps.at(-1)!];
  const grip = span[1] - span[0] >= 4 ? span : position;
  // Counted from the lowest finger of the hand, so both hands follow the same rule.
  const places = steps.map(s => finger(s, grip, 'right'));
  for (let i = 1; i < places.length; i++) places[i] = Math.max(places[i], places[i - 1] + 1);
  for (let i = places.length - 1, most = 5; i >= 0; i--, most--) places[i] = Math.min(places[i], most);
  return places.map(p => (hand === 'right' ? p : 6 - p));
}

/** Thumb is 1. Positions wider than five keys spread the fingers evenly. */
export function finger(step: number, [low, high]: Position, hand: 'right' | 'left'): number {
  const reach = Math.max(high - low, 4);
  const fromLow = Math.round(((step - low) * 4) / reach);
  return hand === 'right' ? 1 + fromLow : 5 - fromLow;
}

function writeEvent(event: Event, key: Key, meter: Meter, accidentals: Map<number, number>): string {
  const notes = event.notes.map(n => writeNote(n, key, accidentals));
  const plain = event.notes.map(n => writePitch(n.step));
  const chord = (ns: string[]) => (ns.length > 1 ? `[${ns.join('')}]` : ns[0]);
  const parts = event.triplet ? [event.dur * 1.5] : splitLength(event.t, event.dur, meter);
  return parts.map((dur, i) => {
    const length = dur % 3 ? `${dur}/3` : `${dur / 3}`;
    if (!notes.length) return `z${length}`;
    const isLast = i === parts.length - 1;
    return chord(i ? plain : notes) + length + (!isLast || event.tie ? '-' : '');
  }).join('');
}

/** Breaks a length no single note can show, at the middle of the bar when possible. */
export function splitLength(t: number, dur: number, meter: Meter): number[] {
  if (WRITABLE.includes(dur)) return [dur];
  const middle = sum(meter.beats.slice(0, meter.split)) - t;
  const cut = middle > 0 && middle < dur ? middle : WRITABLE.find(w => w < dur)!;
  return [...splitLength(t, cut, meter), ...splitLength(t + cut, dur - cut, meter)];
}

function writePitch(step: number): string {
  const octave = Math.floor(step / 7) - 4;
  const letter = LETTERS[step % 7];
  if (octave > 0) return letter.toLowerCase() + "'".repeat(octave - 1);
  return letter + ','.repeat(-octave);
}

function writeNote(note: Note, key: Key, accidentals: Map<number, number>): string {
  const usual = signature(key, note.step % 7);
  const wanted = usual + note.alt;
  const current = accidentals.get(note.step) ?? usual;
  accidentals.set(note.step, wanted);
  return (wanted === current ? '' : ACCIDENTALS[wanted]) + writePitch(note.step);
}

/** Below this scale the staff is too small to read from the keyboard. */
const READABLE = 0.8;
const LARGEST = 2;
const LINE_HEIGHT = 175;

/**
 * Picks how many bars go on a line and how large to draw them, for a space in pixels.
 * The whole piece fits when it stays readable. Otherwise it fills the width and runs on below.
 */
export function fitSheet(piece: Piece, width: number, height: number): {barsPerLine: number; scale: number} {
  const barWidths = piece.bars.map(b => Math.max(150, 40 + Math.max(b.right.length, b.left.length) * 26));
  const options = [4, 2, 1].map(barsPerLine => {
    const lineCount = Math.ceil(barWidths.length / barsPerLine);
    const lines = Array.from({length: lineCount}, (_, i) => {
      return sum(barWidths.slice(i * barsPerLine, (i + 1) * barsPerLine));
    });
    const acrossScale = width / (110 + Math.max(...lines));
    const downScale = height / (lineCount * LINE_HEIGHT);
    return {barsPerLine, acrossScale, scale: Math.min(acrossScale, downScale, LARGEST)};
  });
  const largest = options.reduce((best, o) => (o.scale > best.scale ? o : best));
  if (largest.scale >= READABLE) return largest;
  const {barsPerLine, acrossScale} = options.find(o => o.acrossScale >= READABLE) ?? options.at(-1)!;
  return {barsPerLine, scale: Math.min(acrossScale, 1)};
}
