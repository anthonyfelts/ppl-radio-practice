/**
 * Text normalization for radio calls.
 *
 * The problem this module exists to solve: a student saying one thing produces wildly
 * different text depending on whether they typed it or spoke it, and on what the speech
 * recognizer decided to do with the numbers.
 *
 *   "Cessna one two three four five"  ->  "Cessna 12345" | "Cessna 1 2 3 4 5" | as spoken
 *   "runway one seven left"           ->  "runway 17L"   | "runway 17 left"
 *   "seven thousand five hundred"     ->  "7,500"        | "seventy five hundred"
 *   "one one niner point three"       ->  "119.3"        | "one one nine point three"
 *
 * The strategy is not to guess which form we'll get. It's to push BOTH the student's
 * utterance and the expected matcher phrases through this same pipeline, so they meet in
 * the middle. That's what lets scenario authors write matchers in plain English.
 *
 * Every function here is pure and individually testable. Stage order is load-bearing and
 * documented at each step.
 */

/** ICAO phonetic alphabet, plus the aviation digit words that aren't standard English. */
const PHONETIC = {
  alfa: 'a',
  alpha: 'a',
  bravo: 'b',
  charlie: 'c',
  delta: 'd',
  echo: 'e',
  foxtrot: 'f',
  golf: 'g',
  hotel: 'h',
  india: 'i',
  juliet: 'j',
  juliett: 'j',
  kilo: 'k',
  lima: 'l',
  mike: 'm',
  november: 'n',
  oscar: 'o',
  papa: 'p',
  quebec: 'q',
  romeo: 'r',
  sierra: 's',
  tango: 't',
  uniform: 'u',
  victor: 'v',
  whiskey: 'w',
  xray: 'x',
  yankee: 'y',
  zulu: 'z',
};

/** Aviation pronunciations that map to a digit rather than a letter. */
const AVIATION_DIGITS = {
  niner: '9',
  fife: '5',
  tree: '3',
  fower: '4',
};

const NUMBER_WORDS = {
  zero: '0',
  oh: '0',
  one: '1',
  two: '2',
  three: '3',
  four: '4',
  five: '5',
  six: '6',
  seven: '7',
  eight: '8',
  nine: '9',
  ten: '10',
  eleven: '11',
  twelve: '12',
  thirteen: '13',
  fourteen: '14',
  fifteen: '15',
  sixteen: '16',
  seventeen: '17',
  eighteen: '18',
  nineteen: '19',
  twenty: '20',
  thirty: '30',
  forty: '40',
  fifty: '50',
  sixty: '60',
  seventy: '70',
  eighty: '80',
  ninety: '90',
};

const RUNWAY_SUFFIX = { l: 'left', r: 'right', c: 'center' };

/**
 * Stage 1. Lowercase and strip punctuation.
 *
 * Two characters carry meaning inside numbers and can't be blanket-stripped: a comma
 * between digits is a thousands separator and is deleted ("7,500" -> "7500"), and a
 * period between digits is a decimal point and is kept ("119.3"). A period anywhere else
 * becomes a space, so a sentence-ending period doesn't glue two words together.
 *
 * @param {string} text
 * @returns {string}
 */
export function toLowerPunctuationless(text) {
  return (
    String(text)
      .toLowerCase()
      .replace(/(\d),(\d)/g, '$1$2')
      .replace(/[^a-z0-9.\s]/g, ' ')
      // Drop every period that isn't flanked by digits on both sides.
      .replace(/\.(?![0-9])|(?<![0-9])\./g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  );
}

/**
 * Stage 2. Phonetic alphabet to plain letters, and aviation digit words to digits.
 *
 * This runs before digit merging so that "niner" has become "9" in time to be merged
 * into a run with its neighbours.
 *
 * Collapsing "bravo" to "b" is safe precisely because it happens on both sides of the
 * comparison: a student's "information Bravo" and a matcher's "information B" both land
 * on "information b". The same goes for "Class Delta" / "Class D".
 *
 * "decimal" is folded into "point" here so the two spoken forms of a frequency converge.
 *
 * @param {string} text
 * @returns {string}
 */
export function phoneticsToLetters(text) {
  return text
    .split(' ')
    .map((token) => {
      if (AVIATION_DIGITS[token]) return AVIATION_DIGITS[token];
      if (PHONETIC[token]) return PHONETIC[token];
      if (token === 'decimal') return 'point';
      return token;
    })
    .join(' ');
}

/**
 * Stage 3. Number words to digits, then merge adjacent single digits into runs.
 *
 * The merge is what makes a spoken callsign match a typed one: "one two three four five"
 * becomes five separate digit tokens, which then join into "12345". Only single-character
 * digit tokens merge, which is why "one seven left" correctly yields "17 left" while
 * "ten miles" stays "10 miles" rather than being absorbed into a neighbouring number.
 *
 * @param {string} text
 * @returns {string}
 */
export function numberWordsToDigits(text) {
  const tokens = text.split(' ').map((token) => NUMBER_WORDS[token] ?? token);

  /** @type {string[]} */
  const merged = [];
  /** Whether merged[i] was built purely from digits spoken one at a time. */
  const spelledOut = [];

  for (const token of tokens) {
    const last = merged.length - 1;
    const isSingleDigit = /^\d$/.test(token);

    // Two guards, each earning its place:
    //
    // 1. Only a run that was itself spelled out digit-by-digit accepts another digit.
    //    "seventy" and "ten" arrive as complete numbers ("70", "10"), not as digits
    //    being recited, so "seventy five hundred" must stay "70 5 hundred" for the
    //    altitude stage to recognise it — merging to "705" would yield 70,500 ft.
    //
    // 2. A run stops at five digits, the length of an N-number's numeric part and
    //    longer than a squawk or a runway. Speech input has no punctuation, so
    //    "cessna one two three four five one zero miles south" is one unbroken stream
    //    of digits; the cap is the only thing that tells the callsign from the
    //    distance that follows it.
    const canExtend =
      isSingleDigit && last >= 0 && spelledOut[last] === true && merged[last].length < 5;

    if (canExtend) {
      merged[last] += token;
    } else {
      merged.push(token);
      spelledOut.push(isSingleDigit);
    }
  }
  return merged.join(' ');
}

/**
 * Stage 4. Rejoin decimal points spoken as words.
 *
 * Runs after digit merging so the digits either side of "point" have already collapsed:
 * "one one niner point three" is "119 point 3" by now, and becomes "119.3" — which is
 * exactly what the recognizer returns when it decides to write the number numerically.
 *
 * @param {string} text
 * @returns {string}
 */
export function joinDecimalPoints(text) {
  return text.replace(/(\d) point (\d)/g, '$1.$2');
}

/**
 * Stage 5. Expand spoken altitudes to plain numbers.
 *
 * Pilots say the same altitude several ways and all of them must converge:
 *
 *   "three thousand five hundred" -> "3 thousand 5 hundred" -> 3500
 *   "thirty five hundred"         -> "35 hundred"           -> 3500
 *   "3,500"                       -> "3500"                 (stage 1 did it)
 *   "seventy five hundred"        -> "70 5 hundred"         -> 7500
 *
 * Pattern order matters: the "X0 Y hundred" rule must be tried before the bare
 * "N hundred" rule, or "70 5 hundred" would reduce to "70 500" and never recover.
 *
 * @param {string} text
 * @returns {string}
 */
export function expandAltitudes(text) {
  return (
    text
      // "7 thousand 5 hundred" -> 7500
      .replace(/\b(\d+) thousand (\d+) hundred\b/g, (_m, k, h) =>
        String(Number(k) * 1000 + Number(h) * 100),
      )
      // "3 thousand" -> 3000
      .replace(/\b(\d+) thousand\b/g, (_m, k) => String(Number(k) * 1000))
      // "70 5 hundred" -> 7500. Only for a round tens value, which is the only way this
      // shape arises (it comes from "seventy five hundred").
      .replace(/\b(\d+) (\d) hundred\b/g, (match, tens, ones) => {
        const t = Number(tens);
        if (t % 10 !== 0 || t < 20 || t > 90) return match;
        return String((t / 10) * 1000 + Number(ones) * 100);
      })
      // "35 hundred" -> 3500, "5 hundred" -> 500
      .replace(/\b(\d+) hundred\b/g, (_m, h) => String(Number(h) * 100))
  );
}

/**
 * Stage 6. Expand runway designator suffixes.
 *
 * The recognizer writes a parallel runway as "17L"; a pilot says "one seven left".
 * Expanding the letter form to words converges the two, and is done in that direction
 * because "left" is unambiguous whereas a bare "l" is not.
 *
 * @param {string} text
 * @returns {string}
 */
export function expandRunwayDesignators(text) {
  return text.replace(
    /\b(\d{1,2})([lrc])\b/g,
    (_m, number, suffix) => `${number} ${RUNWAY_SUFFIX[suffix]}`,
  );
}

/**
 * Run the full pipeline. This is the only function other modules need.
 *
 * @param {string} text
 * @returns {string} Normalized text, safe to compare against another normalized string.
 */
export function normalize(text) {
  if (text === null || text === undefined) return '';
  let out = toLowerPunctuationless(text);
  out = phoneticsToLetters(out);
  out = numberWordsToDigits(out);
  out = joinDecimalPoints(out);
  out = expandAltitudes(out);
  out = expandRunwayDesignators(out);
  return out.replace(/\s+/g, ' ').trim();
}

/**
 * Normalize and split into tokens. Grading works on tokens rather than raw substrings so
 * that filler words between the parts of a phrase don't cause a false failure.
 *
 * @param {string} text
 * @returns {string[]}
 */
export function tokenize(text) {
  const normalized = normalize(text);
  return normalized.length === 0 ? [] : normalized.split(' ');
}
