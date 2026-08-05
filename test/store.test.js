import { describe, it, expect } from 'vitest';
import {
  createStore,
  createMemoryStorage,
  emptyProgress,
  resolveStorage,
  weakestElements,
} from '../src/store.js';

const grade = (score, total, results, perfect = score === total) => ({
  score,
  total,
  perfect,
  results,
  advisories: [],
});

const result = (id, label, matched) => ({ id, label, matched, hint: '' });

describe('resolveStorage', () => {
  it('falls back to memory when storage throws on write', () => {
    const hostile = {
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
      removeItem: () => {},
    };
    const storage = resolveStorage(hostile);
    // The fallback must be usable, not just non-throwing.
    storage.setItem('k', 'v');
    expect(storage.getItem('k')).toBe('v');
  });

  it('falls back to memory when no storage is provided at all', () => {
    const storage = resolveStorage(undefined);
    storage.setItem('k', 'v');
    expect(storage.getItem('k')).toBe('v');
  });

  it('uses the real backend when it works', () => {
    const real = createMemoryStorage();
    expect(resolveStorage(real)).toBe(real);
  });
});

describe('createStore', () => {
  it('starts empty', () => {
    const store = createStore(createMemoryStorage());
    expect(store.read()).toEqual(emptyProgress());
  });

  it('accumulates attempts and element totals', () => {
    const store = createStore(createMemoryStorage());
    store.recordAttempt(
      { category: 'towered' },
      grade(4, 5, [
        result('facility', 'Facility', true),
        result('callsign', 'Callsign', true),
        result('position', 'Position', true),
        result('altitude', 'Altitude', false),
        result('atis', 'ATIS', true),
      ]),
    );
    const progress = store.read();
    expect(progress.attempts).toBe(1);
    expect(progress.elementsMatched).toBe(4);
    expect(progress.elementsTotal).toBe(5);
    expect(progress.categories.towered).toEqual({ attempts: 1, matched: 4, total: 5 });
    expect(progress.elements.altitude).toEqual({ label: 'Altitude', missed: 1, seen: 1 });
  });

  it('tracks a streak of perfect calls and resets it on a miss', () => {
    const store = createStore(createMemoryStorage());
    const perfect = () =>
      store.recordAttempt({ category: 'ctaf' }, grade(2, 2, [result('a', 'A', true)]));
    const flawed = () =>
      store.recordAttempt({ category: 'ctaf' }, grade(1, 2, [result('a', 'A', false)]));

    perfect();
    perfect();
    perfect();
    expect(store.read().streak).toBe(3);
    expect(store.read().bestStreak).toBe(3);

    flawed();
    expect(store.read().streak).toBe(0);
    expect(store.read().bestStreak).toBe(3);

    perfect();
    expect(store.read().streak).toBe(1);
    expect(store.read().bestStreak).toBe(3);
  });

  it('persists across store instances sharing a backend', () => {
    const backing = createMemoryStorage();
    createStore(backing).recordAttempt(
      { category: 'towered' },
      grade(1, 1, [result('a', 'A', true)]),
    );
    expect(createStore(backing).read().attempts).toBe(1);
  });

  it('discards a record written by a different version', () => {
    const backing = createMemoryStorage();
    backing.setItem(
      'ppl-radio-practice/progress',
      JSON.stringify({ version: 999, attempts: 42 }),
    );
    expect(createStore(backing).read().attempts).toBe(0);
  });

  it('survives corrupted JSON', () => {
    const backing = createMemoryStorage();
    backing.setItem('ppl-radio-practice/progress', '{not json');
    expect(createStore(backing).read()).toEqual(emptyProgress());
  });

  it('reset clears everything', () => {
    const store = createStore(createMemoryStorage());
    store.recordAttempt({ category: 'towered' }, grade(1, 1, [result('a', 'A', true)]));
    store.reset();
    expect(store.read()).toEqual(emptyProgress());
  });
});

describe('weakestElements', () => {
  it('ranks the most-missed elements first', () => {
    const store = createStore(createMemoryStorage());
    for (let i = 0; i < 5; i += 1) {
      store.recordAttempt(
        { category: 'towered' },
        grade(1, 3, [
          result('altitude', 'Your altitude', false),
          result('atis', 'ATIS code', i < 2 ? false : true),
          result('callsign', 'Your callsign', true),
        ]),
      );
    }
    const weakest = weakestElements(store.read());
    expect(weakest.map((e) => e.id)).toEqual(['altitude', 'atis']);
    expect(weakest[0].missed).toBe(5);
    expect(weakest[0].rate).toBe(1);
  });

  it('ignores an element missed only once, to avoid noise from a single bad attempt', () => {
    const store = createStore(createMemoryStorage());
    store.recordAttempt(
      { category: 'towered' },
      grade(0, 1, [result('atis', 'ATIS code', false)]),
    );
    expect(weakestElements(store.read())).toEqual([]);
  });

  it('returns nothing for a fresh student', () => {
    expect(weakestElements(emptyProgress())).toEqual([]);
  });
});
