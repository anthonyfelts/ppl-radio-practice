/**
 * Shared building blocks for scenario templates.
 *
 * Two conventions hold across every template and are worth stating once:
 *
 * 1. A scenario's `situation`, `elements`, and `modelAnswer` are all derived from the
 *    same randomized values. They are never written independently, because the moment
 *    they can drift apart the app starts marking correct calls wrong.
 *
 * 2. Written form and spoken form are different jobs. `situation` and `modelAnswer` use
 *    the compact written form a pilot reads on a chart ("runway 17L", "7,500"), while
 *    `atcAudio` uses the spelled-out spoken form ("runway one seven left") because it is
 *    handed to a speech synthesizer that would otherwise say "seventeen L".
 *    Both forms normalize identically, so grading is unaffected either way.
 */

const DIGIT_WORDS = [
  'zero',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'niner',
];

const RUNWAY_SUFFIX_WORD = { L: 'left', R: 'right', C: 'center' };

export const PHONETIC_LETTERS = [
  'Alpha',
  'Bravo',
  'Charlie',
  'Delta',
  'Echo',
  'Foxtrot',
  'Golf',
  'Hotel',
  'India',
  'Juliett',
  'Kilo',
  'Lima',
  'Mike',
  'November',
  'Oscar',
  'Papa',
  'Quebec',
  'Romeo',
  'Sierra',
  'Tango',
  'Uniform',
  'Victor',
  'Whiskey',
  'Xray',
  'Yankee',
  'Zulu',
];

export const DIRECTIONS = [
  { written: 'north', spoken: 'north', alternates: ['north'] },
  { written: 'south', spoken: 'south', alternates: ['south'] },
  { written: 'east', spoken: 'east', alternates: ['east'] },
  { written: 'west', spoken: 'west', alternates: ['west'] },
  { written: 'northeast', spoken: 'northeast', alternates: ['northeast', 'north east'] },
  { written: 'northwest', spoken: 'northwest', alternates: ['northwest', 'north west'] },
  { written: 'southeast', spoken: 'southeast', alternates: ['southeast', 'south east'] },
  { written: 'southwest', spoken: 'southwest', alternates: ['southwest', 'south west'] },
];

export const DISTANCES = [5, 8, 10, 12, 15, 20];
export const ALTITUDES = [3500, 4500, 5500, 6500, 7500, 8500];
export const SQUAWK_DIGITS = ['0', '1', '2', '3', '4', '5', '6', '7'];

/** Spell a digit string the way a pilot says it: "12345" -> "one two three four five". */
export function digitsSpoken(digits) {
  return String(digits)
    .split('')
    .map((d) => DIGIT_WORDS[Number(d)])
    .join(' ');
}

/** "17L" -> "one seven left". Used only for text handed to speech synthesis. */
export function runwaySpoken(runway) {
  const match = /^(\d{1,2})([LRC])?$/.exec(runway);
  if (!match) return runway;
  const [, number, suffix] = match;
  const spokenNumber = digitsSpoken(number);
  return suffix ? `${spokenNumber} ${RUNWAY_SUFFIX_WORD[suffix]}` : spokenNumber;
}

/** 7500 -> "seven thousand five hundred". */
export function altitudeSpoken(feet) {
  const thousands = Math.floor(feet / 1000);
  const hundreds = Math.floor((feet % 1000) / 100);
  const thousandPart = `${digitsSpoken(String(thousands))} thousand`;
  return hundreds === 0
    ? thousandPart
    : `${thousandPart} ${digitsSpoken(String(hundreds))} hundred`;
}

/** 7500 -> "7,500". */
export function altitudeWritten(feet) {
  return feet.toLocaleString('en-US');
}

/**
 * Build a randomized aircraft identity.
 *
 * @param {import('../random.js').Rng} rng
 * @param {{spoken: string, model: string}[]} aircraftTypes
 */
export function makeCallsign(rng, aircraftTypes) {
  const type = rng.pick(aircraftTypes);
  const digits = `${rng.int(1, 9)}${rng.int(0, 9)}${rng.int(0, 9)}${rng.int(0, 9)}${rng.int(0, 9)}`;
  return {
    type: type.spoken,
    model: type.model,
    digits,
    written: `${type.spoken} ${digits}`,
    spoken: `${type.spoken} ${digitsSpoken(digits)}`,
  };
}

/**
 * The callsign element.
 *
 * Uses a regex rather than a phrase list because the tail number has more accepted forms
 * than are worth enumerating: a student may or may not prefix it with "November", and the
 * aircraft type may be the marketing name ("Skyhawk") or the manufacturer ("Cessna").
 * What actually matters — and what this checks — is that the digits were transmitted.
 */
export function callsignElement(callsign) {
  return {
    id: 'callsign',
    label: 'Your callsign',
    regex: new RegExp(`\\bn?${callsign.digits}\\b`),
    anyOf: [callsign.written],
    hint: `Identify yourself: "${callsign.written}". Every transmission needs your callsign.`,
  };
}

export function facilityElement(facilityName) {
  return {
    id: 'facility',
    label: 'Who you are calling',
    anyOf: [facilityName],
    // Facility names are proper nouns, which is exactly what a speech recognizer has no
    // language model for. Saying the right one and having it transcribed wrong is not a
    // mistake the student made.
    fuzzy: { phrases: [facilityName] },
    hint: `Open with who you are calling: "${facilityName}".`,
  };
}

export function positionElement(distance, direction, fieldName) {
  const alternates = direction.alternates.flatMap((dir) => [
    `${distance} miles ${dir}`,
    `${distance} mile ${dir}`,
    `${distance} ${dir}`,
  ]);
  return {
    id: 'position',
    label: 'Your position',
    anyOf: alternates,
    hint: `Say where you are — distance and direction, e.g. "${distance} miles ${direction.written} of ${fieldName}".`,
  };
}

export function altitudeElement(feet) {
  return {
    id: 'altitude',
    label: 'Your altitude',
    anyOf: [String(feet), altitudeWritten(feet)],
    hint: `Include your altitude (${altitudeWritten(feet)}). Controllers need it to find you.`,
  };
}

export function atisElement(letter) {
  return {
    id: 'atis',
    label: 'ATIS code',
    anyOf: [`information ${letter}`, `with ${letter}`, `have ${letter}`],
    hint: `Tell them you have the current ATIS: "with information ${letter}".`,
  };
}

export function runwayElement(runway, { id = 'runway', label = 'Runway' } = {}) {
  return {
    id,
    label,
    anyOf: [`runway ${runway}`, runway],
    hint: `Name the runway (${runway}).`,
  };
}

export function intentionsElement(phrases, hint) {
  return {
    id: 'intentions',
    label: 'Your intentions',
    anyOf: phrases,
    hint,
  };
}

/**
 * The self-announce bookend: at a non-towered field you say the airport name at the
 * START and again at the END of every call.
 *
 * The reason is that several airports share a CTAF frequency, so "turning final runway 26"
 * on its own tells nobody which airport you mean. It is the single most commonly dropped
 * habit in early training, so it is graded as its own element rather than folded into the
 * opening call.
 *
 * Checking for it needs a regex, not a phrase: the opening "Boulder traffic" already
 * contains the name, so a phrase matcher would pass a student who never closed with it.
 * Requiring two occurrences is what actually tests the habit.
 */
export function airportBookendElement(airport, normalizeFn) {
  const name = normalizeFn(airport.spoken);
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return {
    id: 'bookend',
    label: `Airport name at the end`,
    regex: new RegExp(`\\b${escaped}\\b.*\\b${escaped}\\b`),
    // Same allowance as the facility element, and it has to require two occurrences for
    // the same reason the regex does — the habit being graded is saying it at both ends.
    fuzzy: { phrases: [airport.spoken], minOccurrences: 2 },
    hint: `Non-towered calls start AND end with the airport name — "...runway 26, ${airport.spoken}." Several fields share a CTAF frequency, so without it nobody knows which airport you mean.`,
  };
}

/** Pick a runway and remember both spellings so ATC audio can pronounce it. */
export function pickRunway(rng, airport) {
  const runway = rng.pick(airport.runways);
  return { written: runway, spoken: runwaySpoken(runway) };
}

export function pickDirection(rng) {
  return rng.pick(DIRECTIONS);
}

export function pickAtisLetter(rng) {
  return rng.pick(PHONETIC_LETTERS);
}

/** A VFR squawk code: four octal digits. */
export function makeSquawk(rng) {
  const digits = Array.from({ length: 4 }, () => rng.pick(SQUAWK_DIGITS)).join('');
  return { written: digits, spoken: digitsSpoken(digits) };
}
