const SVG = 'http://www.w3.org/2000/svg';
/** Room above and below the notes of a line of music, in units of the drawing */
const MARGIN = 10;

interface Box {
  svg: SVGSVGElement;
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/**
 * Where drawn shapes are, in the units of the drawing that holds them.
 * Measured on the screen, so that it does not matter how the drawing library nests them. Null while hidden
 */
function boxOf(shapes: Element[]): Box | null {
  const svg = shapes[0]?.closest('svg');
  if (!svg) return null;
  const frame = svg.getBoundingClientRect();
  const view = svg.viewBox.baseVal;
  if (!frame.width || !view?.width) return null;
  const scale = view.width / frame.width;
  const rects = shapes.map(shape => shape.getBoundingClientRect()).filter(r => r.width || r.height);
  if (!rects.length) return null;
  return {
    svg,
    left: (Math.min(...rects.map(r => r.left)) - frame.left) * scale + view.x,
    right: (Math.max(...rects.map(r => r.right)) - frame.left) * scale + view.x,
    top: (Math.min(...rects.map(r => r.top)) - frame.top) * scale + view.y,
    bottom: (Math.max(...rects.map(r => r.bottom)) - frame.top) * scale + view.y,
  };
}

/** A line across the music that moves with the clock, through the notes of the piece */
export class Playhead {
  private readonly marks: Element[][];
  private readonly rows: number[];
  private readonly line = document.createElementNS(SVG, 'line');
  /** Height and right end of each line of music, measured once it shows */
  private readonly extents = new Map<number, Box>();

  /**
   * @param marks the drawn shapes of each step
   * @param rows the line of music that each step is on
   */
  constructor(marks: Element[][], rows: number[]) {
    this.marks = marks;
    this.rows = rows;
    this.line.classList.add('playhead');
    this.line.ariaHidden = 'true';
  }

  /**
   * Moves the line
   * @param step the step it is at
   * @param share how far it is on the way to the next step, from 0 to 1
   * @param isGuide the line only keeps time, and the notes are not judged by it
   */
  show(step: number, share: number, isGuide = false) {
    this.line.classList.toggle('guide', isGuide);
    const here = boxOf(this.marks[step] ?? []);
    const row = this.extentOf(step);
    if (!here || !row) return;
    const next = this.rows[step + 1] === this.rows[step] ? boxOf(this.marks[step + 1]) : null;
    const from = (here.left + here.right) / 2;
    const to = next ? (next.left + next.right) / 2 : row.right + MARGIN;
    const x = from + (to - from) * Math.max(0, Math.min(1, share));
    if (this.line.ownerSVGElement !== here.svg) here.svg.append(this.line);
    const attributes = {x1: x, x2: x, y1: row.top - MARGIN, y2: row.bottom + MARGIN};
    for (const [name, value] of Object.entries(attributes)) this.line.setAttribute(name, value.toFixed(1));
  }

  hide() {
    this.line.remove();
  }

  /** The space that all the notes of the line of music of a step take */
  private extentOf(step: number): Box | null {
    const row = this.rows[step];
    const known = this.extents.get(row);
    if (known) return known;
    const box = boxOf(this.marks.filter((_, i) => this.rows[i] === row).flat());
    if (box) this.extents.set(row, box);
    return box;
  }
}

/** A small sign above a note: a triangle that points left when early and right when late, or a cross when missed */
export function signAbove(shapes: Element[], kind: 'early' | 'late' | 'missed'): SVGPathElement | null {
  const box = boxOf(shapes);
  if (!box) return null;
  const x = (box.left + box.right) / 2;
  // Never over the top edge, where the drawing is cut off.
  const y = Math.max(box.top - 7, box.svg.viewBox.baseVal.y + 5);
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('d', {
    early: `M${x - 4} ${y}l6 -3.5v7z`,
    late: `M${x + 4} ${y}l-6 -3.5v7z`,
    missed: `M${x - 3.5} ${y - 3.5}l7 7m0 -7l-7 7`,
  }[kind]);
  path.classList.add('sign', kind);
  path.ariaHidden = 'true';
  box.svg.append(path);
  return path;
}
