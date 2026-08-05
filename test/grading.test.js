import { describe, it, expect } from 'vitest';
import {
  gradeCall,
  containsSequence,
  matchesElement,
  findAdvisories,
} from '../src/grading.js';
import { tokenize } from '../src/normalize.js';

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
