/**
 * Seeded pseudo-random number generator.
 *
 * Math.random() would work fine for the app, but scenario generation needs to be
 * reproducible so tests can assert on concrete output. Every scenario template takes
 * an Rng rather than reaching for Math.random() directly.
 *
 * mulberry32: small, fast, good enough distribution for picking runway numbers.
 */

/**
 * @typedef {object} Rng
 * @property {() => number} next Float in [0, 1).
 * @property {(min: number, max: number) => number} int Integer in [min, max] inclusive.
 * @property {<T>(items: readonly T[]) => T} pick One element from a non-empty array.
 * @property {(probability: number) => boolean} chance True with the given probability.
 */

/**
 * Create a seeded RNG.
 *
 * @param {number} [seed] Any integer. Omit for a time-based seed.
 * @returns {Rng}
 */
export function createRng(seed = Date.now()) {
  let state = seed >>> 0;

  function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  function int(min, max) {
    if (max < min) throw new RangeError(`int(${min}, ${max}): max is below min`);
    return min + Math.floor(next() * (max - min + 1));
  }

  function pick(items) {
    if (!items || items.length === 0) throw new RangeError('pick(): empty array');
    return items[int(0, items.length - 1)];
  }

  function chance(probability) {
    return next() < probability;
  }

  return { next, int, pick, chance };
}
