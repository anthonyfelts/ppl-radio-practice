/**
 * Progress tracking.
 *
 * The stat worth keeping is not the running score — it's which elements the student keeps
 * dropping. "You have missed the ATIS code on 6 of your last 9 towered calls" is
 * actionable in a way that "72%" is not, so that is what this module is built to produce.
 *
 * Storage is injected rather than reached for directly: it keeps the module testable, and
 * it makes the private-browsing fallback a single obvious code path instead of a
 * try/catch scattered through the UI.
 */

const STORAGE_KEY = 'ppl-radio-practice/progress';
const VERSION = 1;

/** @returns {object} A progress record with every field present. */
export function emptyProgress() {
  return {
    version: VERSION,
    attempts: 0,
    perfectCalls: 0,
    elementsMatched: 0,
    elementsTotal: 0,
    streak: 0,
    bestStreak: 0,
    /** @type {Record<string, {attempts: number, matched: number, total: number}>} */
    categories: {},
    /** @type {Record<string, {label: string, missed: number, seen: number}>} */
    elements: {},
  };
}

/**
 * A storage backend that satisfies the same shape as localStorage but lives in memory.
 * Used when localStorage throws, which it does in Safari private browsing and whenever a
 * user has blocked site data.
 */
export function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
  };
}

/**
 * Pick a storage backend, preferring the real one but never letting it break the app.
 *
 * The availability probe writes and removes a key rather than just checking for the
 * object's existence, because in private browsing `localStorage` exists and only throws
 * on write.
 *
 * @param {Storage} [candidate]
 */
export function resolveStorage(candidate) {
  try {
    if (!candidate) return createMemoryStorage();
    const probe = `${STORAGE_KEY}/probe`;
    candidate.setItem(probe, '1');
    candidate.removeItem(probe);
    return candidate;
  } catch {
    return createMemoryStorage();
  }
}

/**
 * @param {Storage} [backing] Usually window.localStorage.
 */
export function createStore(backing) {
  const storage = resolveStorage(backing);

  function read() {
    try {
      const raw = storage.getItem(STORAGE_KEY);
      if (!raw) return emptyProgress();
      const parsed = JSON.parse(raw);
      // A record from a future or unrecognised version is discarded rather than
      // migrated — there is no user data here worth the complexity of migrating.
      if (!parsed || parsed.version !== VERSION) return emptyProgress();
      return { ...emptyProgress(), ...parsed };
    } catch {
      return emptyProgress();
    }
  }

  function write(progress) {
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(progress));
    } catch {
      // Out of quota or storage disabled mid-session. Losing stats is not worth
      // interrupting a practice session over.
    }
  }

  /**
   * @param {{category: string}} scenario
   * @param {import('./grading.js').Grade} grade
   */
  function recordAttempt(scenario, grade) {
    const progress = read();

    progress.attempts += 1;
    progress.elementsMatched += grade.score;
    progress.elementsTotal += grade.total;

    if (grade.perfect) {
      progress.perfectCalls += 1;
      progress.streak += 1;
      progress.bestStreak = Math.max(progress.bestStreak, progress.streak);
    } else {
      progress.streak = 0;
    }

    const category = (progress.categories[scenario.category] ??= {
      attempts: 0,
      matched: 0,
      total: 0,
    });
    category.attempts += 1;
    category.matched += grade.score;
    category.total += grade.total;

    for (const result of grade.results) {
      const element = (progress.elements[result.id] ??= {
        label: result.label,
        missed: 0,
        seen: 0,
      });
      element.label = result.label;
      element.seen += 1;
      if (!result.matched) element.missed += 1;
    }

    write(progress);
    return progress;
  }

  function reset() {
    const fresh = emptyProgress();
    write(fresh);
    return fresh;
  }

  return { read, recordAttempt, reset };
}

/**
 * The elements this student drops most often.
 *
 * Ranked by miss count rather than miss rate, and requiring more than one miss, so a
 * single unlucky attempt on a rarely-seen element doesn't top the list.
 *
 * @param {ReturnType<typeof emptyProgress>} progress
 * @param {number} [limit]
 */
export function weakestElements(progress, limit = 3) {
  return Object.entries(progress.elements)
    .map(([id, stats]) => ({
      id,
      label: stats.label,
      missed: stats.missed,
      seen: stats.seen,
      rate: stats.seen === 0 ? 0 : stats.missed / stats.seen,
    }))
    .filter((element) => element.missed > 1)
    .sort((a, b) => b.missed - a.missed || b.rate - a.rate)
    .slice(0, limit);
}
