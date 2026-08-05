import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';

import { createRng } from '../src/random.js';
import { gradeCall } from '../src/grading.js';
import { normalize } from '../src/normalize.js';
import {
  TEMPLATES,
  CATEGORIES,
  buildScenario,
  pickScenario,
} from '../src/scenarios/index.js';

const readJson = (relative) =>
  JSON.parse(readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8'));

const airports = readJson('../data/airports.json').airports;
const aircraftTypes = readJson('../data/aircraft.json').types;
const phraseology = readJson('../data/phraseology.json').notes;
const data = { airports, aircraftTypes };

/** Enough seeds to exercise every random branch inside each template. */
const SEEDS = Array.from({ length: 60 }, (_, i) => i * 7919 + 13);

describe('scenario data', () => {
  it('has at least one airport of every class the templates ask for', () => {
    const available = new Set(airports.map((a) => a.class));
    for (const entry of TEMPLATES) {
      const satisfied = entry.airportClasses.some((cls) => available.has(cls));
      expect(satisfied, `no airport for ${entry.build.name}`).toBe(true);
    }
  });

  it('gives every airport the fields its templates rely on', () => {
    for (const airport of airports) {
      expect(airport.id).toBeTruthy();
      expect(airport.spoken).toBeTruthy();
      expect(airport.runways.length).toBeGreaterThan(0);
      expect(airport.parking.length).toBeGreaterThan(0);
      if (airport.class === 'G') {
        expect(airport.ctafName, `${airport.id} needs a CTAF name`).toBeTruthy();
      } else {
        expect(airport.towerName, `${airport.id} needs a tower name`).toBeTruthy();
        expect(airport.groundName, `${airport.id} needs a ground name`).toBeTruthy();
      }
      expect(airport.approachName, `${airport.id} needs an approach name`).toBeTruthy();
    }
  });
});

describe('every template produces a well-formed scenario', () => {
  for (const entry of TEMPLATES) {
    it(`${entry.build.name} has the required shape across many seeds`, () => {
      for (const seed of SEEDS) {
        const scenario = buildScenario(entry, createRng(seed), data);

        expect(scenario.id, 'id').toBeTruthy();
        expect(scenario.category).toBe(entry.category);
        expect(scenario.title, 'title').toBeTruthy();
        expect(scenario.situation.length, 'situation').toBeGreaterThan(20);
        expect(scenario.modelAnswer.length, 'modelAnswer').toBeGreaterThan(10);
        expect(Array.isArray(scenario.elements)).toBe(true);
        expect(scenario.elements.length).toBeGreaterThanOrEqual(2);

        for (const element of scenario.elements) {
          expect(element.id, `element id in ${scenario.id}`).toBeTruthy();
          expect(element.label, `element label in ${scenario.id}`).toBeTruthy();
          expect(element.hint, `element hint in ${scenario.id}`).toBeTruthy();
          const hasMatcher = (element.anyOf && element.anyOf.length > 0) || element.regex;
          expect(
            hasMatcher,
            `element ${element.id} in ${scenario.id} has no matcher`,
          ).toBeTruthy();
        }

        const ids = scenario.elements.map((e) => e.id);
        expect(new Set(ids).size, `duplicate element ids in ${scenario.id}`).toBe(
          ids.length,
        );
      }
    });
  }
});

/**
 * The invariant that makes everything else trustworthy.
 *
 * A scenario's model answer is the exemplar shown to the student after grading. If it
 * does not itself score 100% against that same scenario's elements, then either the
 * matchers are too strict or the exemplar is wrong — and a real student would be marked
 * down for a correct call. This catches almost every authoring mistake, and it is what
 * lets generated content be merged with confidence.
 */
describe('model answer scores 100% against its own elements', () => {
  for (const entry of TEMPLATES) {
    it(`${entry.build.name} is self-consistent across many seeds`, () => {
      for (const seed of SEEDS) {
        const scenario = buildScenario(entry, createRng(seed), data);
        const grade = gradeCall(scenario.modelAnswer, scenario.elements, phraseology);

        if (!grade.perfect) {
          const missed = grade.results
            .filter((r) => !r.matched)
            .map((r) => `${r.id} (expected one of: ${JSON.stringify(r.anyOf ?? '')})`)
            .join(', ');
          throw new Error(
            `seed ${seed} — ${scenario.id} model answer scored ${grade.score}/${grade.total}\n` +
              `  model answer: ${scenario.modelAnswer}\n` +
              `  unmatched:    ${missed}`,
          );
        }
        expect(grade.perfect).toBe(true);
      }
    });
  }
});

describe('model answers do not trip their own phraseology advisories', () => {
  for (const entry of TEMPLATES) {
    it(`${entry.build.name} models standard phrasing`, () => {
      for (const seed of SEEDS) {
        const scenario = buildScenario(entry, createRng(seed), data);
        const grade = gradeCall(scenario.modelAnswer, scenario.elements, phraseology);
        expect(
          grade.advisories,
          `${scenario.id} model answer contains non-standard phrasing: ` +
            `${grade.advisories.map((a) => a.phrase).join(', ')}\n  ${scenario.modelAnswer}`,
        ).toEqual([]);
      }
    });
  }
});

/**
 * The invariant the model-answer check does NOT cover.
 *
 * "The model answer scores 100%" only proves a scenario is internally consistent. It says
 * nothing about whether the student was ever given the information that answer requires,
 * because the template knows every value by construction — the student does not.
 *
 * An earlier version drew the tail number privately inside each template and never showed
 * it. Every model-answer assertion passed, and yet 13 of 18 scenarios failed the student
 * on the callsign every single time, because there was no way to know it.
 *
 * So: every number a correct call has to contain must be discoverable beforehand, from
 * the aircraft placard, the situation briefing, or the ATC transmission. Numbers are the
 * right thing to check because they are exactly the facts that cannot be reasoned out —
 * a runway, an altitude, a squawk code, a frequency, a tail number.
 */
describe('every fact a correct call needs was disclosed to the student', () => {
  for (const entry of TEMPLATES) {
    it(`${entry.build.name} tells the student everything it then demands`, () => {
      for (const seed of SEEDS) {
        const scenario = buildScenario(entry, createRng(seed), data);

        // Exactly what the student can see or hear before they transmit.
        const visible = normalize(
          [scenario.callsign.written, scenario.situation, scenario.atcAudio ?? ''].join(
            ' ',
          ),
        );
        const required = normalize(scenario.modelAnswer);

        const numbersInAnswer = [...new Set(required.match(/\d+(?:\.\d+)?/g) ?? [])];
        const undisclosed = numbersInAnswer.filter((n) => !visible.includes(n));

        if (undisclosed.length > 0) {
          throw new Error(
            `seed ${seed} — ${scenario.id} requires ${undisclosed.join(', ')} but never revealed it.\n` +
              `  shown to student: ${visible}\n` +
              `  model answer:     ${required}`,
          );
        }
      }
    });
  }
});

describe('every scenario carries the aircraft identity', () => {
  for (const entry of TEMPLATES) {
    it(`${entry.build.name} returns a usable callsign`, () => {
      const scenario = buildScenario(entry, createRng(31337), data);
      expect(scenario.callsign, `${scenario.id} has no callsign`).toBeTruthy();
      expect(scenario.callsign.written).toMatch(/^[A-Za-z]+ \d{5}$/);
      expect(scenario.callsign.digits).toMatch(/^\d{5}$/);
      // The spoken form feeds speech synthesis, so it must not contain a bare number.
      expect(/\d/.test(scenario.callsign.spoken)).toBe(false);
    });
  }
});

describe('an empty call never accidentally scores', () => {
  for (const entry of TEMPLATES) {
    it(`${entry.build.name} awards nothing for silence`, () => {
      const scenario = buildScenario(entry, createRng(4242), data);
      const grade = gradeCall('', scenario.elements, phraseology);
      expect(grade.score).toBe(0);
    });
  }
});

describe('pickScenario', () => {
  it('is deterministic for a given seed', () => {
    const a = pickScenario(createRng(1234), data);
    const b = pickScenario(createRng(1234), data);
    expect(a.modelAnswer).toBe(b.modelAnswer);
  });

  it('honours a category filter', () => {
    for (const category of CATEGORIES.map((c) => c.id)) {
      for (const seed of SEEDS.slice(0, 20)) {
        const scenario = pickScenario(createRng(seed), {
          ...data,
          categories: [category],
        });
        expect(scenario.category).toBe(category);
      }
    }
  });

  it('can reach every template given enough draws', () => {
    const seen = new Set();
    for (let seed = 0; seed < 3000; seed += 1) {
      seen.add(pickScenario(createRng(seed), data).id);
    }
    const expected = new Set(
      SEEDS.slice(0, 1).flatMap(() =>
        TEMPLATES.map((entry) => buildScenario(entry, createRng(1), data).id),
      ),
    );
    expect(seen).toEqual(expected);
  });

  it('rejects an unknown category rather than silently returning anything', () => {
    expect(() => pickScenario(createRng(1), { ...data, categories: ['nope'] })).toThrow();
  });

  it('tags the scenario with the airport it was built for', () => {
    const scenario = pickScenario(createRng(77), data);
    expect(airports.some((a) => a.id === scenario.airportId)).toBe(true);
  });
});

describe('ATC audio', () => {
  it('spells out numbers so speech synthesis reads them correctly', () => {
    // A readback template always has audio; it must not contain a bare multi-digit
    // number, which a synthesizer would read as "twelve thousand three hundred forty five"
    // instead of "one two three four five".
    for (const entry of TEMPLATES) {
      for (const seed of SEEDS.slice(0, 25)) {
        const scenario = buildScenario(entry, createRng(seed), data);
        if (!scenario.atcAudio) continue;
        expect(
          /\d\d/.test(scenario.atcAudio),
          `${scenario.id} atcAudio has an unspoken number: ${scenario.atcAudio}`,
        ).toBe(false);
      }
    }
  });
});
