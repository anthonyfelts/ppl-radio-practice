import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import {
  gradeCall,
  containsSequence,
  matchesElement,
  findAdvisories,
  countFuzzyNameMatches,
} from '../src/grading.js';
import { tokenize, normalize } from '../src/normalize.js';

const elements = [
  {
    id: 'facility',
    label: 'Facility you are calling',
    anyOf: ['centennial tower'],
    hint: 'Start with who you are calling.',
  },
  {
    id: 'callsign',
    label: 'Your callsign',
    anyOf: ['cessna 12345'],
    regex: /\bn?12345\b/,
    hint: 'Say your aircraft type and N-number.',
  },
  {
    id: 'position',
    label: 'Your position',
    anyOf: ['ten miles south', '10 south'],
    hint: 'Tell them where you are — distance and direction.',
  },
  {
    id: 'altitude',
    label: 'Your altitude',
    anyOf: ['7500'],
    hint: 'Include your altitude.',
  },
  {
    id: 'intentions',
    label: 'Your intentions',
    anyOf: ['inbound for landing', 'inbound landing'],
    hint: 'Say what you want to do.',
  },
];

const notes = [
  {
    phrase: 'with you',
    note: '"With you" is non-standard — state your position and intentions instead.',
  },
  {
    phrase: 'any traffic please advise',
    note: 'Discouraged by the AIM — listen and announce instead.',
  },
];

describe('containsSequence', () => {
  it('matches a contiguous sequence', () => {
    expect(containsSequence(['a', 'b', 'c'], ['b', 'c'])).toBe(true);
  });

  it('matches across a small gap of filler words', () => {
    expect(
      containsSequence(tokenize('ten miles to the south'), tokenize('ten miles south')),
    ).toBe(true);
  });

  it('refuses a gap larger than the limit', () => {
    const haystack = ['left', 'x', 'x', 'x', 'x', 'downwind'];
    expect(containsSequence(haystack, ['left', 'downwind'])).toBe(false);
  });

  it('requires the tokens to appear in order', () => {
    expect(containsSequence(['south', 'miles', 'ten'], ['ten', 'miles', 'south'])).toBe(
      false,
    );
  });

  it('returns false for an empty needle or an oversized one', () => {
    expect(containsSequence(['a'], [])).toBe(false);
    expect(containsSequence(['a'], ['a', 'b'])).toBe(false);
  });

  it('honours a zero gap when asked for a literal match', () => {
    expect(containsSequence(tokenize('tower with you'), tokenize('with you'), 0)).toBe(
      true,
    );
    expect(
      containsSequence(tokenize('with the tower you'), tokenize('with you'), 0),
    ).toBe(false);
  });

  it('backtracks to a later start when the first candidate cannot complete', () => {
    // The first "a" is too far from the only "b"; the second "a" is adjacent to it.
    const haystack = ['a', 'x', 'x', 'x', 'a', 'b'];
    expect(containsSequence(haystack, ['a', 'b'])).toBe(true);
  });
});

describe('matchesElement', () => {
  const element = elements[1];

  it('matches via regex when the phrase form differs', () => {
    const text = 'skyhawk n12345 inbound';
    expect(matchesElement(element, text, text.split(' '))).toBe(true);
  });

  it('matches via anyOf when the regex does not apply', () => {
    const positional = elements[2];
    const text = '10 south of the field';
    expect(matchesElement(positional, text, text.split(' '))).toBe(true);
  });

  it('returns false when nothing matches', () => {
    const text = 'centennial tower good morning';
    expect(matchesElement(element, text, text.split(' '))).toBe(false);
  });
});

describe('gradeCall', () => {
  it('gives full marks to a complete call', () => {
    const grade = gradeCall(
      'Centennial Tower, Cessna 12345, ten miles south, 7,500, inbound for landing.',
      elements,
    );
    expect(grade.score).toBe(5);
    expect(grade.total).toBe(5);
    expect(grade.perfect).toBe(true);
    expect(grade.results.every((r) => r.matched)).toBe(true);
  });

  it('gives full marks to the same call spoken digit-by-digit', () => {
    const grade = gradeCall(
      'Centennial Tower, Cessna one two three four five, one zero miles south, ' +
        'seven thousand five hundred, inbound for landing',
      elements,
    );
    expect(grade.perfect).toBe(true);
  });

  it('flags exactly the missing element', () => {
    const grade = gradeCall(
      'Centennial Tower, Cessna 12345, ten miles south, inbound for landing.',
      elements,
    );
    expect(grade.score).toBe(4);
    expect(grade.perfect).toBe(false);
    const missing = grade.results.filter((r) => !r.matched).map((r) => r.id);
    expect(missing).toEqual(['altitude']);
  });

  it('does not grade element order', () => {
    const grade = gradeCall(
      'Cessna 12345, inbound for landing, 7,500, ten miles south, Centennial Tower',
      elements,
    );
    expect(grade.perfect).toBe(true);
  });

  it('does not penalise extra words', () => {
    const grade = gradeCall(
      'Good afternoon Centennial Tower, this is Cessna 12345, currently ten miles south ' +
        'of the field at 7,500, and we are inbound for landing, thanks.',
      elements,
    );
    expect(grade.perfect).toBe(true);
  });

  it('scores zero on an empty transcript without throwing', () => {
    const grade = gradeCall('', elements);
    expect(grade.score).toBe(0);
    expect(grade.perfect).toBe(false);
    expect(grade.results).toHaveLength(5);
  });

  it('reports each element with its hint so the UI can teach', () => {
    const grade = gradeCall('Centennial Tower', elements);
    const altitude = grade.results.find((r) => r.id === 'altitude');
    expect(altitude.matched).toBe(false);
    expect(altitude.hint).toBe('Include your altitude.');
    expect(altitude.label).toBe('Your altitude');
  });
});

describe('advisories', () => {
  it('detects a non-standard phrase', () => {
    const found = findAdvisories(
      tokenize('Centennial Tower, Cessna 12345 with you'),
      notes,
    );
    expect(found).toHaveLength(1);
    expect(found[0].phrase).toBe('with you');
  });

  it('does not fire on unrelated text', () => {
    const found = findAdvisories(
      tokenize('Centennial Tower, Cessna 12345 inbound'),
      notes,
    );
    expect(found).toEqual([]);
  });

  it('keeps advisories out of the score', () => {
    const clean = gradeCall(
      'Centennial Tower, Cessna 12345, ten miles south, 7,500, inbound for landing.',
      elements,
      notes,
    );
    const sloppy = gradeCall(
      'Centennial Tower, Cessna 12345 with you, ten miles south, 7,500, inbound for landing.',
      elements,
      notes,
    );
    expect(sloppy.score).toBe(clean.score);
    expect(sloppy.perfect).toBe(true);
    expect(sloppy.advisories).toHaveLength(1);
    expect(clean.advisories).toEqual([]);
  });
});

/**
 * Speech recognizers have a language model for "cleared to land" and none for
 * "Reid-Hillview", so proper nouns are where they fail. These check that a garbled name is
 * still credited without loosening anything else — the whole risk of fuzzy matching is
 * that it starts handing out marks the student did not earn.
 */
describe('countFuzzyNameMatches', () => {
  const heard = (text) => tokenize(text);

  it('accepts a homophone of the name', () => {
    expect(
      countFuzzyNameMatches(heard('read hillview tower'), 'Reid-Hillview Tower'),
    ).toBe(1);
  });

  it('accepts a name the recognizer split apart', () => {
    expect(
      countFuzzyNameMatches(heard('reid hill view tower'), 'Reid-Hillview Tower'),
    ).toBe(1);
  });

  it('accepts a name the recognizer ran together', () => {
    expect(countFuzzyNameMatches(heard('paloalto tower'), 'Palo Alto Tower')).toBe(1);
  });

  it('finds the name inside a full transmission', () => {
    const tokens = heard('watson bill traffic, Skyhawk 48718, turning final runway 9');
    expect(countFuzzyNameMatches(tokens, 'Watsonville traffic')).toBe(1);
  });

  it('counts both ends of a self-announce, and not one end twice', () => {
    const bookended = heard('watsonvile traffic, turning final runway 9, watsonvile');
    expect(countFuzzyNameMatches(bookended, 'Watsonville')).toBe(2);

    const openingOnly = heard('watsonvile traffic, turning final runway 9');
    expect(countFuzzyNameMatches(openingOnly, 'Watsonville')).toBe(1);
  });

  it('refuses a different facility at the same airport', () => {
    // Calling Ground when the call needed Tower is a real mistake, and these two names
    // are the closest distinct pair in the data.
    expect(countFuzzyNameMatches(heard('centennial ground'), 'Centennial Tower')).toBe(0);
  });

  it('refuses a different airport', () => {
    expect(countFuzzyNameMatches(heard('palo alto tower'), 'Centennial Tower')).toBe(0);
    expect(countFuzzyNameMatches(heard('boulder traffic'), 'Erie traffic')).toBe(0);
  });

  it('refuses a mishearing too far from the name to be sure of', () => {
    // "healthy" is 6 edits from "hillview" in a 17-character name. A budget loose enough
    // to accept it would accept most of the airport list.
    expect(
      countFuzzyNameMatches(heard('read healthy tower'), 'Reid-Hillview Tower'),
    ).toBe(0);
  });

  it('never fuzzes anything containing a digit', () => {
    // Numbers are the content of a radio call; a near-miss altitude is a wrong altitude.
    expect(countFuzzyNameMatches(heard('runway 27'), 'runway 17')).toBe(0);
    expect(countFuzzyNameMatches(heard('7500 feet climbing'), '7400 feet')).toBe(0);
  });

  it('leaves names too short to have a budget to strict matching', () => {
    // "Erie" is four characters, so there is no room to differ without becoming a
    // different word. It is still matched strictly, and its CTAF name still fuzzes.
    expect(countFuzzyNameMatches(heard('eerie'), 'Erie')).toBe(0);
    expect(countFuzzyNameMatches(heard('erie traffick'), 'Erie traffic')).toBe(1);
  });
});

describe('fuzzy names in element matching', () => {
  const facility = {
    id: 'facility',
    label: 'Who you are calling',
    anyOf: ['Reid-Hillview Tower'],
    fuzzy: { phrases: ['Reid-Hillview Tower'] },
    hint: 'Open with who you are calling.',
  };

  const match = (element, text) =>
    matchesElement(element, normalize(text), tokenize(text));

  it('credits an element whose name was garbled', () => {
    expect(match(facility, 'read hillview tower, Skyhawk 48718')).toBe(true);
  });

  it('still fails an element whose name is absent', () => {
    expect(match(facility, 'Skyhawk 48718, ten miles south')).toBe(false);
  });

  it('leaves elements that did not opt in strict', () => {
    const strict = {
      id: 'facility',
      label: 'Who you are calling',
      anyOf: ['Reid-Hillview Tower'],
      hint: 'Open with who you are calling.',
    };
    expect(match(strict, 'read hillview tower')).toBe(false);
  });

  it('requires a bookend name at both ends even when garbled', () => {
    const bookend = {
      id: 'bookend',
      label: 'Airport name at the end',
      regex: /\bwatsonville\b.*\bwatsonville\b/,
      fuzzy: { phrases: ['Watsonville'], minOccurrences: 2 },
      hint: 'Say the airport name at both ends.',
    };
    expect(match(bookend, 'watsonvile traffic, turning final runway 9, watsonvile')).toBe(
      true,
    );
    expect(match(bookend, 'watsonvile traffic, turning final runway 9')).toBe(false);
  });
});

/**
 * The guard that matters most, held against the real data rather than examples.
 *
 * Fuzzy matching is only safe while the names in the pool stay far enough apart. Adding a
 * "Denver Tower" alongside "Denver Ground", or two airports with similar names, could
 * quietly make one satisfy the other — this fails the moment that happens, rather than
 * shipping a scenario that accepts the wrong facility.
 */
describe('the facility pool stays far enough apart to fuzz safely', () => {
  const readJson = (relative) =>
    JSON.parse(readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8'));
  const airports = readJson('../data/airports.json').airports;

  /** The names a student actually calls: "Centennial Tower", "Boulder traffic". */
  const facilities = [
    ...new Set(
      airports.flatMap((airport) =>
        [
          airport.towerName,
          airport.groundName,
          airport.ctafName,
          airport.approachName,
          airport.departureName,
        ].filter(Boolean),
      ),
    ),
  ];

  /** The bare airport names, which the CTAF bookend matches on their own. */
  const spokenNames = [...new Set(airports.map((airport) => airport.spoken))];

  const collisionsAmong = (names) => {
    const found = [];
    for (const said of names) {
      for (const expected of names) {
        if (said === expected) continue;
        if (countFuzzyNameMatches(tokenize(said), expected) > 0) {
          found.push(`"${said}" was accepted as "${expected}"`);
        }
      }
    }
    return found;
  };

  it('has names to check', () => {
    expect(facilities.length).toBeGreaterThan(10);
    expect(spokenNames.length).toBeGreaterThan(10);
  });

  it('never lets one facility satisfy a different one', () => {
    expect(collisionsAmong(facilities)).toEqual([]);
  });

  it('never lets one airport name satisfy a different airport', () => {
    expect(collisionsAmong(spokenNames)).toEqual([]);
  });

  it('does find an airport name inside its own facility name', () => {
    // Not a collision but the point of the bookend: "Boulder traffic" opens the call and
    // contains "Boulder", which is why the habit is graded by requiring it twice.
    const boulder = airports.find((airport) => airport.spoken === 'Boulder');
    expect(countFuzzyNameMatches(tokenize(boulder.ctafName), boulder.spoken)).toBe(1);
  });

  it('accepts each name as itself', () => {
    const unmatched = [...facilities, ...spokenNames].filter(
      (name) => countFuzzyNameMatches(tokenize(name), name) === 0,
    );
    // A name too short to earn a budget is matched strictly instead, which is fine. What
    // would not be fine is fuzzy matching actively rejecting a name it does cover.
    expect(unmatched.every((name) => normalize(name).replace(/ /g, '').length < 5)).toBe(
      true,
    );
  });
});
