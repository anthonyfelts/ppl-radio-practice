/**
 * Non-towered (CTAF) self-announce calls.
 *
 * Nobody clears you to do anything here — you say what you are doing and listen for
 * everyone else. Two things separate a good CTAF call from a bad one, and both are
 * graded on every template in this file: naming the airport at the start AND the end,
 * and naming the runway rather than saying "the active".
 */

import { normalize } from '../normalize.js';
import {
  airportBookendElement,
  altitudeElement,
  altitudeWritten,
  callsignElement,
  facilityElement,
  intentionsElement,
  makeCallsign,
  pickDirection,
  pickRunway,
  positionElement,
  runwayElement,
  ALTITUDES,
  DISTANCES,
} from './common.js';

const CATEGORY = 'ctaf';

/** Every CTAF call shares these three: who's listening, who you are, and the bookend. */
function baseElements(airport, callsign) {
  return [
    facilityElement(airport.ctafName),
    callsignElement(callsign),
    airportBookendElement(airport, normalize),
  ];
}

export function ctafTaxi(rng, airport, aircraftTypes) {
  const callsign = makeCallsign(rng, aircraftTypes);
  const runway = pickRunway(rng, airport);

  return {
    id: 'ctaf-taxi',
    category: CATEGORY,
    title: 'Taxiing for departure',
    situation: `You are at ${airport.spoken}, a non-towered field, about to taxi to runway ${runway.written}. Announce it on the CTAF.`,
    atcAudio: null,
    elements: [
      ...baseElements(airport, callsign),
      {
        id: 'intentions',
        label: 'What you are doing',
        anyOf: [
          `taxiing to runway ${runway.written}`,
          `taxiing runway ${runway.written}`,
          `taxi to runway ${runway.written}`,
        ],
        hint: `Say what you are doing and where: "taxiing to runway ${runway.written}".`,
      },
      runwayElement(runway.written),
    ],
    modelAnswer: `${airport.ctafName}, ${callsign.written}, taxiing to runway ${runway.written}, ${airport.spoken}.`,
  };
}

export function ctafDeparting(rng, airport, aircraftTypes) {
  const callsign = makeCallsign(rng, aircraftTypes);
  const runway = pickRunway(rng, airport);
  const direction = pickDirection(rng);

  return {
    id: 'ctaf-departing',
    category: CATEGORY,
    title: 'Departing the runway',
    situation: `You are lined up on runway ${runway.written} at ${airport.spoken}, departing to the ${direction.written}. Announce your departure.`,
    atcAudio: null,
    elements: [
      ...baseElements(airport, callsign),
      {
        id: 'intentions',
        label: 'What you are doing',
        anyOf: [
          `departing runway ${runway.written}`,
          `departing ${runway.written}`,
          `taking off runway ${runway.written}`,
        ],
        hint: `Announce the departure and the runway: "departing runway ${runway.written}".`,
      },
      runwayElement(runway.written),
      {
        id: 'direction',
        label: 'Direction of departure',
        anyOf: direction.alternates.flatMap((dir) => [
          `departing to the ${dir}`,
          `departure to the ${dir}`,
          `to the ${dir}`,
          `${dir}bound`,
          `${dir} departure`,
        ]),
        hint: `Traffic in the area needs to know where you are headed — "departing to the ${direction.written}".`,
      },
    ],
    modelAnswer: `${airport.ctafName}, ${callsign.written}, departing runway ${runway.written}, departing to the ${direction.written}, ${airport.spoken}.`,
  };
}

export function ctafInbound(rng, airport, aircraftTypes) {
  const callsign = makeCallsign(rng, aircraftTypes);
  const runway = pickRunway(rng, airport);
  const distance = rng.pick(DISTANCES);
  const direction = pickDirection(rng);
  const altitude = rng.pick(ALTITUDES);

  return {
    id: 'ctaf-inbound',
    category: CATEGORY,
    title: 'Inbound from ten miles out',
    situation: `You are ${distance} miles ${direction.written} of ${airport.spoken} at ${altitudeWritten(altitude)}, inbound to land on runway ${runway.written}. Make your inbound call.`,
    atcAudio: null,
    elements: [
      ...baseElements(airport, callsign),
      positionElement(distance, direction, airport.spoken),
      altitudeElement(altitude),
      intentionsElement(
        [
          'inbound for landing',
          'inbound to land',
          'inbound landing',
          'inbound',
          'for landing',
        ],
        'Say what you intend to do: "inbound for landing".',
      ),
      runwayElement(runway.written),
    ],
    modelAnswer: `${airport.ctafName}, ${callsign.written}, ${distance} miles ${direction.written}, ${altitudeWritten(altitude)}, inbound for landing runway ${runway.written}, ${airport.spoken}.`,
  };
}

/** The three in-pattern legs share a shape, so they share a builder. */
function patternLegTemplate({ id, title, legPhrases, legWritten, describe }) {
  return function build(rng, airport, aircraftTypes) {
    const callsign = makeCallsign(rng, aircraftTypes);
    const runway = pickRunway(rng, airport);
    const side = rng.pick(['left', 'right']);
    const phrases = legPhrases(side);

    return {
      id,
      category: CATEGORY,
      title,
      situation: describe(airport, runway, side),
      atcAudio: null,
      elements: [
        ...baseElements(airport, callsign),
        {
          id: 'position',
          label: 'Which leg you are on',
          anyOf: phrases,
          hint: `Announce the leg you are turning onto: "${legWritten(side)}".`,
        },
        runwayElement(runway.written),
      ],
      modelAnswer: `${airport.ctafName}, ${callsign.written}, ${legWritten(side)} runway ${runway.written}, ${airport.spoken}.`,
    };
  };
}

export const ctafDownwind = patternLegTemplate({
  id: 'ctaf-downwind',
  title: 'Entering the downwind',
  legPhrases: (side) => [
    `entering ${side} downwind`,
    `${side} downwind`,
    `entering downwind`,
    'downwind',
  ],
  legWritten: (side) => `entering ${side} downwind`,
  describe: (airport, runway, side) =>
    `You are joining the pattern at ${airport.spoken}, entering the ${side} downwind for runway ${runway.written}.`,
});

export const ctafBase = patternLegTemplate({
  id: 'ctaf-base',
  title: 'Turning base',
  legPhrases: (side) => [`turning ${side} base`, `${side} base`, 'turning base', 'base'],
  legWritten: (side) => `turning ${side} base`,
  describe: (airport, runway, side) =>
    `You are in the pattern at ${airport.spoken}, turning from downwind onto the ${side} base for runway ${runway.written}.`,
});

export const ctafFinal = patternLegTemplate({
  id: 'ctaf-final',
  title: 'Turning final',
  legPhrases: () => ['turning final', 'on final', 'final'],
  legWritten: () => 'turning final',
  describe: (airport, runway) =>
    `You are turning onto final for runway ${runway.written} at ${airport.spoken}.`,
});

export function ctafClearOfRunway(rng, airport, aircraftTypes) {
  const callsign = makeCallsign(rng, aircraftTypes);
  const runway = pickRunway(rng, airport);

  return {
    id: 'ctaf-clear',
    category: CATEGORY,
    title: 'Clear of the runway',
    situation: `You have landed at ${airport.spoken} and just taxied clear of runway ${runway.written}. Let everyone know the runway is free.`,
    atcAudio: null,
    elements: [
      ...baseElements(airport, callsign),
      {
        id: 'intentions',
        label: 'That the runway is clear',
        anyOf: [
          `clear of runway ${runway.written}`,
          `clear of the runway`,
          `clear runway ${runway.written}`,
        ],
        hint: `Say "clear of runway ${runway.written}" — not "clear of the active", which does not name the runway.`,
      },
      runwayElement(runway.written),
    ],
    modelAnswer: `${airport.ctafName}, ${callsign.written}, clear of runway ${runway.written}, ${airport.spoken}.`,
  };
}

export const ctafTemplates = [
  ctafTaxi,
  ctafDeparting,
  ctafInbound,
  ctafDownwind,
  ctafBase,
  ctafFinal,
  ctafClearOfRunway,
];
