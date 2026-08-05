import { describe, it, expect } from 'vitest';
import { createRng } from '../src/random.js';

describe('createRng', () => {
  it('is deterministic for a given seed', () => {
    const a = createRng(42);
    const b = createRng(42);
    const drawsA = Array.from({ length: 20 }, () => a.next());
    const drawsB = Array.from({ length: 20 }, () => b.next());
    expect(drawsA).toEqual(drawsB);
  });

  it('produces different sequences for different seeds', () => {
    const a = Array.from({ length: 10 }, createRng(1).next);
    const b = createRng(2);
    expect(a).not.toEqual(Array.from({ length: 10 }, () => b.next()));
  });

  it('returns floats in [0, 1)', () => {
    const rng = createRng(7);
    for (let i = 0; i < 500; i += 1) {
      const value = rng.next();
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });

  it('int() stays within the inclusive range and can reach both ends', () => {
    const rng = createRng(99);
    const seen = new Set();
    for (let i = 0; i < 500; i += 1) {
      const value = rng.int(1, 4);
      expect(Number.isInteger(value)).toBe(true);
      expect(value).toBeGreaterThanOrEqual(1);
      expect(value).toBeLessThanOrEqual(4);
      seen.add(value);
    }
    expect(seen).toEqual(new Set([1, 2, 3, 4]));
  });

  it('int() with an equal min and max returns that value', () => {
    expect(createRng(3).int(5, 5)).toBe(5);
  });

  it('int() rejects an inverted range rather than silently misbehaving', () => {
    expect(() => createRng(3).int(9, 2)).toThrow(RangeError);
  });

  it('pick() only ever returns members of the array', () => {
    const rng = createRng(11);
    const items = ['a', 'b', 'c'];
    for (let i = 0; i < 200; i += 1) {
      expect(items).toContain(rng.pick(items));
    }
  });

  it('pick() rejects an empty array', () => {
    expect(() => createRng(1).pick([])).toThrow(RangeError);
  });

  it('chance() honours the extremes', () => {
    const rng = createRng(5);
    for (let i = 0; i < 100; i += 1) {
      expect(rng.chance(1)).toBe(true);
      expect(rng.chance(0)).toBe(false);
    }
  });
});
