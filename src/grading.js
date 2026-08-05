/**
 * Element-checklist grading.
 *
 * The design goal is to be strict about *content* and forgiving about *phrasing*. A
 * student who says everything a call requires should score full marks even if their
 * wording differs from the model answer; a student who drops their altitude should be
 * told exactly that, and not left to diff two strings by eye.
 *
 * So grading is not string comparison. Each scenario declares the elements its call must
 * contain, and each element is satisfied independently. Element order is not graded and
 * extra words are not penalised — real radio calls vary in both.
 */

import { normalize, tokenize } from './normalize.js';

/**
 * @typedef {object} Element
 * @property {string} id Stable identifier, used for progress stats.
 * @property {string} label Human-readable name shown in the results list.
 * @property {string[]} [anyOf] Phrases, any one of which satisfies the element.
 * @property {RegExp} [regex] Alternative matcher, applied to the normalized transcript.
 * @property {FuzzyName} [fuzzy] Opt in to garbled-name matching. Proper nouns only.
 * @property {string} hint Shown when the element is missing. Teaches, not scolds.
 */

/**
 * @typedef {object} FuzzyName
 * @property {string[]} phrases Names, any one of which satisfies the element.
 * @property {number} [minOccurrences] Times the name must appear. Defaults to 1.
 */

/**
 * @typedef {object} ElementResult
 * @property {string} id
 * @property {string} label
 * @property {boolean} matched
 * @property {string} hint
 */

/**
 * @typedef {object} Advisory
 * @property {string} phrase The non-standard phrase that was detected.
 * @property {string} note What to say instead, and why.
 */

/**
 * @typedef {object} Grade
 * @property {number} score Elements matched.
 * @property {number} total Elements required.
 * @property {boolean} perfect True when every element matched.
 * @property {ElementResult[]} results One entry per element, in declaration order.
 * @property {Advisory[]} advisories Phraseology notes. Deliberately not part of the score.
 */

/**
 * How many unmatched tokens may sit between two consecutive tokens of a matcher phrase.
 *
 * This is the knob that makes matching forgiving without making it meaningless. A pilot
 * saying "ten miles to the south" should satisfy a "ten miles south" matcher — the gap is
 * the filler "to the". Allowing an unbounded gap would let the tokens of a phrase match
 * across an entire call, which would hand out credit the student didn't earn.
 */
const MAX_GAP = 2;

/**
 * Does `needle` appear within `haystack` as an in-order token sequence, allowing at most
 * `maxGap` intervening tokens between consecutive needle tokens?
 *
 * Scanning for the *earliest* candidate at each step is optimal here: an earlier match
 * leaves at least as much room for the remaining tokens as a later one would, so greedy
 * matching never rejects a sequence that some other alignment would have accepted.
 *
 * @param {string[]} haystack
 * @param {string[]} needle
 * @param {number} [maxGap]
 * @returns {boolean}
 */
export function containsSequence(haystack, needle, maxGap = MAX_GAP) {
  if (needle.length === 0) return false;
  if (needle.length > haystack.length) return false;

  for (let start = 0; start <= haystack.length - needle.length; start += 1) {
    if (haystack[start] !== needle[0]) continue;

    let cursor = start;
    let matchedAll = true;

    for (let n = 1; n < needle.length; n += 1) {
      const limit = Math.min(haystack.length - 1, cursor + maxGap + 1);
      let found = -1;
      for (let h = cursor + 1; h <= limit; h += 1) {
        if (haystack[h] === needle[n]) {
          found = h;
          break;
        }
      }
      if (found === -1) {
        matchedAll = false;
        break;
      }
      cursor = found;
    }

    if (matchedAll) return true;
  }
  return false;
}

/**
 * Levenshtein distance, two rows at a time.
 *
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
export function editDistance(a, b) {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const substitution = previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1);
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, substitution);
    }
    previous = current;
  }
  return previous[b.length];
}

/**
 * How far a name may be from what was actually said, as a fraction of its length.
 *
 * Speech recognizers garble proper nouns in ways ordinary vocabulary escapes: they have a
 * language model for "cleared to land" and none for "Reid-Hillview". A student who said
 * the right facility should not be marked down because the transcript spelled it wrong.
 *
 * The ceiling is set by the closest pair of *distinct* facilities in the data —
 * "Centennial Ground" and "Centennial Tower", which differ by 0.31 of their length.
 * Calling Ground when the call needed Tower is a real mistake and has to keep failing, so
 * this sits well below that, while the mishearings worth catching land at 0.14 or less.
 * `test/grading.test.js` holds that margin against the real data.
 */
const FUZZY_MAX_DISTANCE_RATIO = 0.2;

/**
 * How many times `phrase` appears in `tokens`, tolerating a garbled transcription.
 *
 * Tokens are compared with the spaces squashed out, which is what lets a name survive the
 * recognizer splitting or joining it: "Reid-Hillview" against a transcribed "reid hill
 * view" is an exact match once both are "reidhillview", where a token-by-token comparison
 * would see two words against one and give up.
 *
 * Two things are never fuzzed. A span containing a digit is skipped outright — numbers
 * are the content of a radio call and a near-miss altitude is a wrong altitude. And the
 * first character must agree, which costs nothing and keeps unrelated facilities apart.
 *
 * @param {string[]} tokens Normalized transcript tokens.
 * @param {string} phrase The canonical name.
 * @returns {number}
 */
export function countFuzzyNameMatches(tokens, phrase) {
  const needle = tokenize(phrase);
  if (needle.length === 0) return 0;

  const key = needle.join('');
  if (/\d/.test(key)) return 0;

  // Rounding down is what keeps short names strict: below five characters the budget is
  // zero, and a name that short has no room to differ without becoming another word.
  const budget = Math.floor(key.length * FUZZY_MAX_DISTANCE_RATIO);
  if (budget === 0) return 0;

  // A garbled name may arrive as one token more or fewer than the canonical form.
  const shortest = Math.max(1, needle.length - 1);
  const longest = needle.length + 1;

  let count = 0;
  let index = 0;
  while (index < tokens.length) {
    let consumed = 0;
    for (
      let length = shortest;
      length <= longest && index + length <= tokens.length;
      length += 1
    ) {
      const span = tokens.slice(index, index + length);
      if (span.some((token) => /\d/.test(token))) continue;
      const spanKey = span.join('');
      if (spanKey[0] !== key[0]) continue;
      if (editDistance(spanKey, key) <= budget) {
        consumed = length;
        break;
      }
    }
    // Occurrences must not overlap, or one long garbled name would satisfy a bookend that
    // requires the student to say it twice.
    if (consumed > 0) {
      count += 1;
      index += consumed;
    } else {
      index += 1;
    }
  }
  return count;
}

/**
 * Is a single element satisfied by this transcript?
 *
 * @param {Element} element
 * @param {string} normalizedText
 * @param {string[]} transcriptTokens
 * @returns {boolean}
 */
export function matchesElement(element, normalizedText, transcriptTokens) {
  if (element.regex && element.regex.test(normalizedText)) return true;

  for (const phrase of element.anyOf ?? []) {
    const phraseTokens = tokenize(phrase);
    if (phraseTokens.length === 0) continue;
    if (containsSequence(transcriptTokens, phraseTokens)) return true;
  }

  // Tried last, and only where an element opted in. Everything a strict matcher accepted
  // it still accepts; this only adds names the recognizer mangled on the way in.
  if (element.fuzzy) {
    const { phrases, minOccurrences = 1 } = element.fuzzy;
    for (const phrase of phrases) {
      if (countFuzzyNameMatches(transcriptTokens, phrase) >= minOccurrences) return true;
    }
  }
  return false;
}

/**
 * Find non-standard phrases in the transcript.
 *
 * Matched with no gap allowed: these are fixed idioms ("with you", "any traffic please
 * advise"), and a loose match would flag calls that never contained them.
 *
 * @param {string[]} transcriptTokens
 * @param {{phrase: string, note: string}[]} [notes]
 * @returns {Advisory[]}
 */
export function findAdvisories(transcriptTokens, notes = []) {
  const found = [];
  for (const note of notes) {
    const phraseTokens = tokenize(note.phrase);
    if (phraseTokens.length === 0) continue;
    if (containsSequence(transcriptTokens, phraseTokens, 0)) {
      found.push({ phrase: note.phrase, note: note.note });
    }
  }
  return found;
}

/**
 * Grade a spoken or typed radio call against a scenario's required elements.
 *
 * @param {string} transcript What the student said or typed.
 * @param {Element[]} elements The elements this call is required to contain.
 * @param {{phrase: string, note: string}[]} [phraseologyNotes]
 * @returns {Grade}
 */
export function gradeCall(transcript, elements, phraseologyNotes = []) {
  const normalizedText = normalize(transcript);
  const transcriptTokens = normalizedText.length === 0 ? [] : normalizedText.split(' ');

  const results = elements.map((element) => ({
    id: element.id,
    label: element.label,
    matched: matchesElement(element, normalizedText, transcriptTokens),
    hint: element.hint,
  }));

  const score = results.filter((result) => result.matched).length;

  return {
    score,
    total: elements.length,
    perfect: elements.length > 0 && score === elements.length,
    results,
    advisories: findAdvisories(transcriptTokens, phraseologyNotes),
  };
}
