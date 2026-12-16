/** mulberry32: the same seed always gives the same piece. */
export class Random {
  private state: number;

  constructor(seed: number) {
    this.state = seed >>> 0;
  }

  next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  }

  chance(p: number): boolean {
    return this.next() < p;
  }

  pick<T>(items: readonly T[], weight: (item: T, index: number) => number = () => 1): T {
    const weights = items.map(weight);
    let left = this.next() * weights.reduce((a, b) => a + b, 0);
    const i = weights.findIndex(w => (left -= w) < 0);
    return items[i < 0 ? items.length - 1 : i];
  }
}
