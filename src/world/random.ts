/** Seeded random helpers. Same seed → same city, on every device. */

export type Random = () => number;

/** mulberry32: tiny, fast, good enough for level generation. Returns [0, 1). */
export function createRandom(seed: number): Random {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Mixes integers into one well-distributed 32-bit seed (for per-row / per-segment streams). */
export function hashSeed(...values: number[]): number {
  let h = 0x811c9dc5;
  for (const v of values) {
    h = Math.imul(h ^ (v | 0), 0x01000193);
    h ^= h >>> 13;
  }
  return h >>> 0;
}

/** Integer in [min, max] inclusive. */
export function randomInt(random: Random, min: number, max: number): number {
  return min + Math.floor(random() * (max - min + 1));
}

/** Picks a key from a weight table. Keys with weight 0 (or excluded) are never chosen. */
export function pickWeighted<K extends string | number>(
  random: Random,
  weights: Readonly<Record<K, number>>,
  exclude?: (key: K) => boolean,
): K {
  const keys = Object.keys(weights) as K[];
  let total = 0;
  for (const key of keys) if (!exclude?.(key)) total += weights[key];
  let roll = random() * total;
  for (const key of keys) {
    if (exclude?.(key)) continue;
    roll -= weights[key];
    if (roll < 0) return key;
  }
  return keys.find((key) => !exclude?.(key)) ?? keys[0];
}
