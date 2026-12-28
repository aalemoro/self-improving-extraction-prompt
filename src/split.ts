/** The same shuffle on every machine: 20 releases to learn from, 20 held out. */
function mulberry32(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function split<T extends { id: string }>(items: T[], seed = 2026): { train: T[]; heldOut: T[] } {
  const random = mulberry32(seed);
  const shuffled = [...items].sort((a, b) => a.id.localeCompare(b.id, "en"));
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j]!, shuffled[i]!];
  }
  const half = Math.floor(shuffled.length / 2);
  return { train: shuffled.slice(0, half), heldOut: shuffled.slice(half) };
}
