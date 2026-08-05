/**
 * Class D towered operations — the bread and butter of primary training.
 *
 * Every template is a pure function of (rng, airport, aircraftTypes) and returns a fully
 * self-consistent scenario: the situation described, the elements graded, and the model
 * answer shown afterwards all come from the same draw.
 */

import {
  altitudeElement,
  altitudeWritten,
  atisElement,
  callsignElement,
  facilityElement,
  intentionsElement,
  makeCallsign,
  pickAtisLetter,
  pickDirection,
  pickRunway,
  positionElement,
  runwayElement,
  DISTANCES,
  ALTITUDES,
} from './common.js';

const CATEGORY = 'towered';

/** Phrases meaning "I want to leave in this direction", built from the drawn direction. */
function departureDirectionPhrases(direction) {
  return direction.alternates.flatMap((dir) => [
    `departure to the ${dir}`,
    `departing to the ${dir}`,
    `departing ${dir}`,
    `${dir}bound`,
    `to the ${dir}`,
    `${dir} departure`,
  ]);
}

function parkingPhrases(parking) {
  const stripped = parking.replace(/^the /, '');
  return [parking, stripped];
}

export function toweredTaxi(rng, airport, aircraftTypes) {
  const callsign = makeCallsign(rng, aircraftTypes);
  const atis = pickAtisLetter(rng);
  const direction = pickDirection(rng);
  const parking = rng.pick(airport.parking);

  return {
    id: 'towered-taxi',
    category: CATEGORY,
    title: 'Taxi for departure',
    situation: `You are parked at ${parking} at ${airport.spoken}. The ATIS is information ${atis}. You are departing VFR to the ${direction.written}. Call ground for taxi.`,
    atcAudio: null,
    elements: [
      facilityElement(airport.groundName),
      callsignElement(callsign),
      {
        id: 'position',
        label: 'Where you are on the field',
        anyOf: parkingPhrases(parking),
        hint: `Ground needs to know where you are starting from — you are at ${parking}.`,
      },
      {
        id: 'request',
        label: 'Your request',
        anyOf: ['ready to taxi', 'request taxi', 'ready for taxi', 'taxi'],
        hint: 'Ask for what you want: "ready to taxi".',
      },
      {
        id: 'direction',
        label: 'Direction of flight',
        anyOf: departureDirectionPhrases(direction),
        hint: `Ground assigns a runway based on where you are going — say "VFR departure to the ${direction.written}".`,
      },
      atisElement(atis),
    ],
    modelAnswer: `${airport.groundName}, ${callsign.written}, at ${parking}, ready to taxi, VFR departure to the ${direction.written}, with information ${atis}.`,
  };
}

export function toweredTakeoff(rng, airport, aircraftTypes) {
  const callsign = makeCallsign(rng, aircraftTypes);
  const runway = pickRunway(rng, airport);
  const direction = pickDirection(rng);

  return {
    id: 'towered-takeoff',
    category: CATEGORY,
    title: 'Ready for departure at the hold short',
    situation: `You are holding short of runway ${runway.written} at ${airport.spoken}, run-up complete, departing to the ${direction.written}. Call the tower.`,
    atcAudio: null,
    elements: [
      facilityElement(airport.towerName),
      callsignElement(callsign),
      {
        id: 'position',
        label: 'Where you are',
        anyOf: [
          `holding short of runway ${runway.written}`,
          `holding short runway ${runway.written}`,
          `holding short ${runway.written}`,
          `short of runway ${runway.written}`,
        ],
        hint: `Tell tower exactly where you are: "holding short of runway ${runway.written}".`,
      },
      {
        id: 'request',
        label: 'Your request',
        anyOf: [
          'ready for departure',
          'ready for takeoff',
          'ready to go',
          'request departure',
        ],
        hint: 'Say "ready for departure".',
      },
      {
        id: 'direction',
        label: 'Direction of flight',
        anyOf: departureDirectionPhrases(direction),
        hint: `Tower needs your direction of flight — "${direction.written}bound".`,
      },
    ],
    modelAnswer: `${airport.towerName}, ${callsign.written}, holding short of runway ${runway.written}, ready for departure, ${direction.written}bound.`,
  };
}

export function toweredInbound(rng, airport, aircraftTypes) {
  const callsign = makeCallsign(rng, aircraftTypes);
  const distance = rng.pick(DISTANCES);
  const direction = pickDirection(rng);
  const altitude = rng.pick(ALTITUDES);
  const atis = pickAtisLetter(rng);

  return {
    id: 'towered-inbound',
    category: CATEGORY,
    title: 'Inbound for landing',
    situation: `You are ${distance} miles ${direction.written} of ${airport.spoken} at ${altitudeWritten(altitude)}, inbound to land. You have listened to the ATIS — it is information ${atis}. Make your initial call to the tower.`,
    atcAudio: null,
    elements: [
      facilityElement(airport.towerName),
      callsignElement(callsign),
      positionElement(distance, direction, airport.spoken),
      altitudeElement(altitude),
      intentionsElement(
        [
          'inbound for landing',
          'inbound to land',
          'inbound landing',
          'for landing',
          'full stop',
        ],
        'Say what you want to do: "inbound for landing".',
      ),
      atisElement(atis),
    ],
    modelAnswer: `${airport.towerName}, ${callsign.written}, ${distance} miles ${direction.written}, ${altitudeWritten(altitude)}, inbound for landing with information ${atis}.`,
  };
}

export function toweredPatternReport(rng, airport, aircraftTypes) {
  const callsign = makeCallsign(rng, aircraftTypes);
  const runway = pickRunway(rng, airport);
  const side = rng.pick(['left', 'right']);
  const plan = rng.pick([
    {
      written: 'touch and go',
      phrases: ['touch and go', 'touch and goes', 'the option'],
    },
    {
      written: 'full stop',
      phrases: ['full stop', 'full stop landing', 'to a full stop'],
    },
  ]);

  return {
    id: 'towered-pattern-report',
    category: CATEGORY,
    title: 'Position report in the pattern',
    situation: `Tower asked you to report midfield ${side} downwind for runway ${runway.written} at ${airport.spoken}. You are there now, planning a ${plan.written}.`,
    atcAudio: null,
    elements: [
      facilityElement(airport.towerName),
      callsignElement(callsign),
      {
        id: 'position',
        label: 'Your position in the pattern',
        anyOf: [`midfield ${side} downwind`, `${side} downwind`, 'midfield downwind'],
        hint: `Report the leg you are on: "midfield ${side} downwind".`,
      },
      runwayElement(runway.written),
      intentionsElement(plan.phrases, `Say what you intend to do — "${plan.written}".`),
    ],
    modelAnswer: `${airport.towerName}, ${callsign.written}, midfield ${side} downwind runway ${runway.written}, ${plan.written}.`,
  };
}

export function toweredTakeoffClearanceReadback(rng, airport, aircraftTypes) {
  const callsign = makeCallsign(rng, aircraftTypes);
  const runway = pickRunway(rng, airport);

  return {
    id: 'towered-readback-takeoff',
    category: CATEGORY,
    title: 'Read back a takeoff clearance',
    situation:
      'Tower has just issued your takeoff clearance. Read it back. A clearance is not accepted until you have read back the runway and the clearance itself.',
    atcAudio: `${callsign.spoken}, runway ${runway.spoken}, cleared for takeoff.`,
    elements: [
      runwayElement(runway.written),
      {
        id: 'clearance',
        label: 'The clearance itself',
        anyOf: ['cleared for takeoff', 'cleared takeoff'],
        hint: 'Read back the clearance, not just "roger" — "cleared for takeoff".',
      },
      callsignElement(callsign),
    ],
    modelAnswer: `Runway ${runway.written}, cleared for takeoff, ${callsign.written}.`,
  };
}

export function toweredPatternInstructionReadback(rng, airport, aircraftTypes) {
  const callsign = makeCallsign(rng, aircraftTypes);
  const runway = pickRunway(rng, airport);
  const side = rng.pick(['left', 'right']);
  const reportPoint = rng.pick(['midfield', 'a two mile final', 'entering downwind']);

  return {
    id: 'towered-readback-pattern',
    category: CATEGORY,
    title: 'Read back a pattern entry instruction',
    situation:
      'Tower has given you a pattern entry and a reporting point. Read back the parts that matter — the runway, the pattern leg, and what you were asked to report.',
    atcAudio: `${callsign.spoken}, enter ${side} downwind runway ${runway.spoken}, report ${reportPoint}.`,
    elements: [
      {
        id: 'position',
        label: 'The pattern leg assigned',
        anyOf: [`${side} downwind`, `enter ${side} downwind`],
        hint: `You were told to enter ${side} downwind — read that back.`,
      },
      runwayElement(runway.written),
      {
        id: 'report',
        label: 'The reporting point',
        anyOf: [`report ${reportPoint}`, reportPoint, `will report ${reportPoint}`],
        hint: `Acknowledge what you were asked to report: "${reportPoint}".`,
      },
      callsignElement(callsign),
    ],
    modelAnswer: `${side.charAt(0).toUpperCase() + side.slice(1)} downwind runway ${runway.written}, will report ${reportPoint}, ${callsign.written}.`,
  };
}

export const toweredTemplates = [
  toweredTaxi,
  toweredTakeoff,
  toweredInbound,
  toweredPatternReport,
  toweredTakeoffClearanceReadback,
  toweredPatternInstructionReadback,
];
