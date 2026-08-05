/**
 * Scenario registry.
 *
 * A template is paired with the airspace classes it actually makes sense at, because the
 * pairing is not implied by the category: a Bravo clearance readback needs a Class B
 * field, a Class C arrival needs a Class C field, but a flight following request is most
 * realistically made departing a small airport. Getting this wrong would produce
 * scenarios that are grammatically fine and aeronautically nonsense.
 */

import { makeCallsign } from './common.js';
import { toweredTemplates } from './towered.js';
import { ctafTemplates } from './ctaf.js';
import {
  flightFollowingRequest,
  classCArrival,
  squawkReadback,
  frequencyChangeReadback,
  bravoClearance,
} from './approach.js';

/**
 * @typedef {object} TemplateEntry
 * @property {string} category
 * @property {(rng: any, airport: any, aircraftTypes: any[], airports: any[]) => object} build
 * @property {string[]} airportClasses Airspace classes this template can run at.
 */

/** @type {TemplateEntry[]} */
export const TEMPLATES = [
  ...toweredTemplates.map((build) => ({
    category: 'towered',
    build,
    airportClasses: ['D'],
  })),
  ...ctafTemplates.map((build) => ({
    category: 'ctaf',
    build,
    airportClasses: ['G'],
  })),
  {
    category: 'approach',
    build: flightFollowingRequest,
    // Realistically requested on departure from a smaller field, not from a Bravo.
    airportClasses: ['D', 'G', 'C'],
  },
  { category: 'approach', build: classCArrival, airportClasses: ['C'] },
  { category: 'approach', build: squawkReadback, airportClasses: ['D', 'C', 'B'] },
  {
    category: 'approach',
    build: frequencyChangeReadback,
    airportClasses: ['D', 'C', 'B'],
  },
  { category: 'approach', build: bravoClearance, airportClasses: ['B'] },
];

export const CATEGORIES = [
  { id: 'towered', label: 'Towered (Class D)' },
  { id: 'ctaf', label: 'Non-towered (CTAF)' },
  { id: 'approach', label: 'Class C/B & flight following' },
];

/**
 * Build one scenario from a template entry.
 *
 * @param {TemplateEntry} entry
 * @param {import('../random.js').Rng} rng
 * @param {{airports: any[], aircraftTypes: any[]}} data
 */
export function buildScenario(entry, rng, { airports, aircraftTypes }) {
  const eligible = airports.filter((airport) =>
    entry.airportClasses.includes(airport.class),
  );
  if (eligible.length === 0) {
    throw new Error(
      `No airport of class ${entry.airportClasses.join('/')} available for a ${entry.category} scenario`,
    );
  }
  const airport = rng.pick(eligible);

  // The aircraft identity is drawn HERE rather than privately inside each template, and
  // returned on every scenario, so the UI can always show the student their own tail
  // number.
  //
  // That is not a convenience. Nearly every call must include the callsign, and a student
  // cannot transmit a tail number nobody told them. An earlier version drew it inside each
  // template as a local, and the result was that 13 of 18 scenarios failed the student on
  // an element they had no way to get right. Making it a property of the scenario rather
  // than a local is what stops that recurring — a new template physically cannot forget to
  // disclose it.
  const callsign = makeCallsign(rng, aircraftTypes);

  const scenario = entry.build(rng, airport, callsign, airports);
  return { ...scenario, airportId: airport.id, callsign };
}

/**
 * Pick and build a random scenario.
 *
 * @param {import('../random.js').Rng} rng
 * @param {object} options
 * @param {string[]} [options.categories] Restrict to these categories. Defaults to all.
 * @param {any[]} options.airports
 * @param {any[]} options.aircraftTypes
 */
export function pickScenario(rng, { categories, airports, aircraftTypes }) {
  const wanted =
    categories && categories.length > 0
      ? TEMPLATES.filter((entry) => categories.includes(entry.category))
      : TEMPLATES;

  if (wanted.length === 0) {
    throw new Error('No scenario templates match the selected categories');
  }

  return buildScenario(rng.pick(wanted), rng, { airports, aircraftTypes });
}
