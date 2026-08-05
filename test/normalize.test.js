import { describe, it, expect } from 'vitest';
import {
  normalize,
  tokenize,
  toLowerPunctuationless,
  phoneticsToLetters,
  numberWordsToDigits,
  joinDecimalPoints,
  expandAltitudes,
  expandRunwayDesignators,
} from '../src/normalize.js';

describe('toLowerPunctuationless', () => {
  it('lowercases and drops ordinary punctuation', () => {
    expect(toLowerPunctuationless('Centennial Tower, Cessna!')).toBe(
      'centennial tower cessna',
    );
  });

  it('deletes a thousands separator between digits', () => {
    expect(toLowerPunctuationless('7,500')).toBe('7500');
    expect(toLowerPunctuationless('at 10,500 feet')).toBe('at 10500 feet');
  });

  it('keeps a decimal point between digits', () => {
    expect(toLowerPunctuationless('119.3')).toBe('119.3');
  });

  it('drops a sentence-ending period without gluing words together', () => {
    expect(toLowerPunctuationless('inbound landing. Centennial')).toBe(
      'inbound landing centennial',
    );
  });

  it('does not keep a period that is only flanked by a digit on one side', () => {
    expect(toLowerPunctuationless('runway 27.')).toBe('runway 27');
    expect(toLowerPunctuationless('altitude .5')).toBe('altitude 5');
  });

  it('turns hyphens into spaces so compounds tokenize', () => {
    expect(toLowerPunctuationless('touch-and-go')).toBe('touch and go');
  });
});

describe('phoneticsToLetters', () => {
  it('maps the phonetic alphabet to single letters', () => {
    expect(phoneticsToLetters('information bravo')).toBe('information b');
    expect(phoneticsToLetters('class delta')).toBe('class d');
  });

  it('maps aviation digit pronunciations to digits', () => {
    expect(phoneticsToLetters('runway niner')).toBe('runway 9');
    expect(phoneticsToLetters('fife tree')).toBe('5 3');
  });

  it('folds decimal into point so frequency forms converge', () => {
    expect(phoneticsToLetters('119 decimal 3')).toBe('119 point 3');
  });

  it('leaves ordinary words alone', () => {
    expect(phoneticsToLetters('ready to taxi')).toBe('ready to taxi');
  });
});

describe('numberWordsToDigits', () => {
  it('merges a run of single digits into one number', () => {
    expect(numberWordsToDigits('cessna one two three four five')).toBe('cessna 12345');
  });

  it('stops merging at a non-digit token', () => {
    expect(numberWordsToDigits('one seven left')).toBe('17 left');
  });

  it('keeps a multi-digit word from absorbing its neighbour', () => {
    expect(numberWordsToDigits('ten miles south')).toBe('10 miles south');
    expect(numberWordsToDigits('one zero thousand')).toBe('10 thousand');
  });

  it('handles teens and tens as whole numbers', () => {
    expect(numberWordsToDigits('seventeen')).toBe('17');
    expect(numberWordsToDigits('seventy')).toBe('70');
  });

  it('treats oh as zero', () => {
    expect(numberWordsToDigits('one oh five')).toBe('105');
  });
});

describe('joinDecimalPoints', () => {
  it('rejoins a spoken decimal into a numeric frequency', () => {
    expect(joinDecimalPoints('119 point 3')).toBe('119.3');
  });

  it('leaves point alone when it is not between digits', () => {
    expect(joinDecimalPoints('point of departure')).toBe('point of departure');
  });
});

describe('expandAltitudes', () => {
  it('expands thousand-and-hundred', () => {
    expect(expandAltitudes('7 thousand 5 hundred')).toBe('7500');
  });

  it('expands a bare thousand', () => {
    expect(expandAltitudes('3 thousand')).toBe('3000');
  });

  it('expands the "seventy five hundred" shape', () => {
    expect(expandAltitudes('70 5 hundred')).toBe('7500');
  });

  it('expands a bare hundred', () => {
    expect(expandAltitudes('35 hundred')).toBe('3500');
    expect(expandAltitudes('5 hundred')).toBe('500');
  });

  it('leaves a non-round tens value in the X Y hundred shape untouched', () => {
    // "35 4 hundred" is not a real altitude phrasing; better to leave it than to
    // invent a number from it.
    expect(expandAltitudes('35 4 hundred')).toBe('35 400');
  });
});

describe('expandRunwayDesignators', () => {
  it('expands parallel runway suffixes to words', () => {
    expect(expandRunwayDesignators('runway 17l')).toBe('runway 17 left');
    expect(expandRunwayDesignators('runway 8r')).toBe('runway 8 right');
    expect(expandRunwayDesignators('runway 35c')).toBe('runway 35 center');
  });

  it('leaves a plain runway number alone', () => {
    expect(expandRunwayDesignators('runway 27')).toBe('runway 27');
  });
});

describe('normalize — the equivalences that matter', () => {
  // Each group is a set of forms a student might produce for the same spoken call.
  // Every member of a group must normalize to the same string; that is the entire
  // contract this module exists to provide.
  const groups = [
    {
      name: 'callsign digits',
      forms: ['Cessna 12345', 'Cessna 1 2 3 4 5', 'Cessna one two three four five'],
    },
    {
      name: 'parallel runway',
      forms: ['runway 17L', 'runway 17 left', 'runway one seven left'],
    },
    {
      name: 'altitude with hundreds',
      forms: [
        '7,500',
        '7500',
        'seven thousand five hundred',
        'seventy five hundred',
        '7 thousand 5 hundred',
      ],
    },
    {
      name: 'altitude round thousands',
      forms: ['3,000', '3000', 'three thousand'],
    },
    {
      name: 'altitude thirty-five hundred',
      forms: ['3,500', 'three thousand five hundred', 'thirty five hundred'],
    },
    {
      name: 'frequency',
      forms: ['119.3', 'one one niner point three', 'one one nine decimal three'],
    },
    {
      name: 'ATIS letter',
      forms: ['information Bravo', 'information B'],
    },
    {
      name: 'distance and direction',
      forms: ['10 miles south', 'ten miles south', 'one zero miles south'],
    },
    {
      name: 'squawk code',
      forms: ['squawk 4271', 'squawk four two seven one'],
    },
  ];

  for (const group of groups) {
    it(`converges every form of ${group.name}`, () => {
      const normalized = group.forms.map(normalize);
      const distinct = new Set(normalized);
      expect(
        distinct.size,
        `expected one normalized form, got ${JSON.stringify([...distinct])}`,
      ).toBe(1);
    });
  }

  it('normalizes a whole realistic call', () => {
    const spoken = normalize(
      'Centennial Tower, Cessna one two three four five, one zero miles south, ' +
        'seven thousand five hundred, inbound for landing with information Bravo',
    );
    const typed = normalize(
      'Centennial Tower, Cessna 12345, 10 miles south, 7,500, inbound for landing with information B.',
    );
    expect(spoken).toBe(typed);
  });

  it('handles empty and nullish input without throwing', () => {
    expect(normalize('')).toBe('');
    expect(normalize(null)).toBe('');
    expect(normalize(undefined)).toBe('');
    expect(tokenize('')).toEqual([]);
  });

  it('is idempotent — normalizing twice changes nothing', () => {
    const once = normalize('Cessna one two three four five, runway one seven left');
    expect(normalize(once)).toBe(once);
  });
});

describe('tokenize', () => {
  it('splits normalized text into tokens', () => {
    expect(tokenize('Cessna one two three')).toEqual(['cessna', '123']);
  });
});
