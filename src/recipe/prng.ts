/**
 * Deterministic integer PRNG/hash used for procedural recipe initialization.
 * A recipe always carries an integer seed; the same seed and recipe produce
 * the same initialization sequence on every browser and GPU.
 *
 * Math.random() must never be used for recipe initialization.
 */

/** SplitMix32 — a small, well-distributed 32-bit integer generator. */
export class SplitMix32 {
  private state: number;

  constructor(seed: number) {
    this.state = seed >>> 0;
  }

  /** Next 32-bit unsigned integer. */
  nextUint32(): number {
    this.state = (this.state + 0x9e3779b9) >>> 0;
    let z = this.state;
    z = Math.imul(z ^ (z >>> 16), 0x21f0aaad);
    z = Math.imul(z ^ (z >>> 15), 0x735a2d97);
    z = (z ^ (z >>> 15)) >>> 0;
    return z;
  }

  /** Next float in [0, 1). */
  nextFloat(): number {
    return this.nextUint32() / 0x1_0000_0000;
  }
}

/** FNV-1a 32-bit hash of a string, for textual seed material. */
export const hashSeedString = (value: string): number => {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
};

/**
 * Derives a deterministic integer seed from an arbitrary input. Non-integer
 * inputs (URL query values, user text) are hashed; integers pass through
 * unchanged (zero-extended to 32 bits).
 */
export const integerSeedFrom = (value: string): number => {
  const trimmed = value.trim();
  if (/^(0|[1-9][0-9]*)$/.test(trimmed)) {
    const numeric = Number(trimmed);
    if (Number.isSafeInteger(numeric)) return numeric >>> 0;
  }
  return hashSeedString(trimmed);
};

/**
 * Strict decimal unsigned-32-bit parser for the seed UI. Returns `null` for
 * anything that is not a plain non-negative decimal integer in
 * `0..4294967295` (surrounding whitespace is tolerated). Unlike
 * `integerSeedFrom`, it never wraps, hashes, or remaps the input to a
 * different seed, so a rejected value must not be committed.
 */
export const strictUint32SeedFrom = (value: string): number | null => {
  const trimmed = value.trim();
  if (!/^[0-9]+$/.test(trimmed)) return null;
  const numeric = Number(trimmed);
  if (!Number.isSafeInteger(numeric) || numeric > 0xffffffff) return null;
  return numeric;
};

export const DEFAULT_SEED = 1;
