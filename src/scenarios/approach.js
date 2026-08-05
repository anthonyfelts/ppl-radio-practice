/**
 * Class C and B airspace, and VFR flight following.
 *
 * The theme here is that someone else is now in charge of your airspace, so most of these
 * are readbacks. The Bravo template in particular drills a distinction that shows up on
 * checkrides and in real airspace busts: hearing your callsign is not a clearance, and
 * only the words "cleared into the Bravo" let you enter.
 */

import {
  altitudeElement,
  altitudeSpoken,
  altitudeWritten,
  atisElement,
  callsignElement,
  digitsSpoken,
  facilityElement,
  intentionsElement,
  makeCallsign,
  makeSquawk,
  pickAtisLetter,
  pickDirection,
  positionElement,
  ALTITUDES,
  DISTANCES,
} from './common.js';

const CATEGORY = 'approach';

/** Speak a frequency the way a controller does: "126.1" -> "one two six point one". */
function frequencySpoken(frequency) {
  const [whole, fraction = ''] = String(frequency).split('.');
  const wholePart = digitsSpoken(whole);
  return fraction ? `${wholePart} point ${digitsSpoken(fraction)}` : wholePart;
}

function frequencyElement(frequency) {
  return {
    id: 'frequency',
    label: 'The frequency',
    anyOf: [String(frequency)],
    hint: `Read the frequency back so a mis-hear gets caught now, not after you have gone silent: "${frequency}".`,
  };
}

export function flightFollowingRequest(rng, airport, aircraftTypes, allAirports) {
  const callsign = makeCallsign(rng, aircraftTypes);
  const distance = rng.pick(DISTANCES);
  const direction = pickDirection(rng);
  const altitude = rng.pick(ALTITUDES);
  const destination = rng.pick(allAirports.filter((a) => a.id !== airport.id));

  return {
    id: 'approach-flight-following',
    category: CATEGORY,
    title: 'Request VFR flight following',
    situation: `You departed ${airport.spoken} and are level at ${altitudeWritten(altitude)}, ${distance} miles ${direction.written} of the field, en route to ${destination.spoken}. Call ${airport.approachName} and ask for VFR flight following.`,
    atcAudio: null,
    elements: [
      facilityElement(airport.approachName),
      callsignElement(callsign),
      positionElement(distance, direction, airport.spoken),
      altitudeElement(altitude),
      {
        id: 'request',
        label: 'Your request',
        anyOf: [
          'request vfr flight following',
          'request flight following',
          'requesting flight following',
          'flight following',
        ],
        hint: 'Ask for the service by name: "request VFR flight following".',
      },
      {
        id: 'destination',
        label: 'Your destination',
        anyOf: [`to ${destination.spoken}`, destination.spoken],
        hint: `They need to know where you are going — "${destination.spoken}".`,
      },
    ],
    modelAnswer: `${airport.approachName}, ${callsign.written}, ${distance} miles ${direction.written} of ${airport.spoken}, ${altitudeWritten(altitude)}, request VFR flight following to ${destination.spoken}.`,
  };
}

export function classCArrival(rng, airport, aircraftTypes) {
  const callsign = makeCallsign(rng, aircraftTypes);
  const distance = rng.pick(DISTANCES);
  const direction = pickDirection(rng);
  const altitude = rng.pick(ALTITUDES);
  const atis = pickAtisLetter(rng);

  return {
    id: 'approach-class-c-arrival',
    category: CATEGORY,
    title: 'Initial callup to approach',
    situation: `You are ${distance} miles ${direction.written} of ${airport.spoken} at ${altitudeWritten(altitude)}, inbound to land. ${airport.spoken} sits under Class ${airport.class} airspace, so you must establish two-way communication with ${airport.approachName} before you enter. The ATIS is information ${atis}.`,
    atcAudio: null,
    elements: [
      facilityElement(airport.approachName),
      callsignElement(callsign),
      positionElement(distance, direction, airport.spoken),
      altitudeElement(altitude),
      intentionsElement(
        [
          `inbound for landing ${airport.spoken}`,
          'inbound for landing',
          'inbound to land',
          'landing',
        ],
        `Say what you want: "inbound for landing ${airport.spoken}".`,
      ),
      atisElement(atis),
    ],
    modelAnswer: `${airport.approachName}, ${callsign.written}, ${distance} miles ${direction.written} of ${airport.spoken}, ${altitudeWritten(altitude)}, inbound for landing ${airport.spoken} with information ${atis}.`,
  };
}

export function squawkReadback(rng, airport, aircraftTypes) {
  const callsign = makeCallsign(rng, aircraftTypes);
  const squawk = makeSquawk(rng);

  return {
    id: 'approach-squawk-readback',
    category: CATEGORY,
    title: 'Read back a squawk code',
    situation:
      'Approach has assigned you a transponder code. Read it back — a wrong code means they lose you on radar.',
    atcAudio: `${callsign.spoken}, ${airport.approachName}, squawk ${squawk.spoken}.`,
    elements: [
      {
        id: 'squawk',
        label: 'The squawk code',
        anyOf: [`squawk ${squawk.written}`, squawk.written],
        hint: `Read the four digits back: "squawk ${squawk.written}".`,
      },
      callsignElement(callsign),
    ],
    modelAnswer: `Squawk ${squawk.written}, ${callsign.written}.`,
  };
}

export function frequencyChangeReadback(rng, airport, aircraftTypes) {
  const callsign = makeCallsign(rng, aircraftTypes);
  const frequency = airport.frequencies.approach ?? airport.frequencies.tower;
  const facility = airport.departureName ?? airport.approachName;

  return {
    id: 'approach-frequency-change',
    category: CATEGORY,
    title: 'Read back a frequency change',
    situation:
      'You have been handed off to another controller. Read back the facility and the frequency before you switch — if you mis-hear it you will be talking to nobody.',
    atcAudio: `${callsign.spoken}, contact ${facility} on ${frequencySpoken(frequency)}.`,
    elements: [
      {
        id: 'facility',
        label: 'The facility you are switching to',
        anyOf: [facility],
        hint: `Name who you are switching to: "${facility}".`,
      },
      frequencyElement(frequency),
      callsignElement(callsign),
    ],
    modelAnswer: `${facility} on ${frequency}, ${callsign.written}.`,
  };
}

/**
 * The Bravo trap.
 *
 * Half the time ATC clears you in and half the time it explicitly does not, and the
 * student has to read back what they actually received. Getting this wrong in the air is
 * an airspace violation, and the reason it happens is that hearing your own callsign
 * feels like permission. Randomizing the outcome is the whole point of the drill — a
 * fixed version would just train the answer.
 */
export function bravoClearance(rng, airport, aircraftTypes) {
  const callsign = makeCallsign(rng, aircraftTypes);
  const distance = rng.pick(DISTANCES);
  const direction = pickDirection(rng);
  const ceiling = rng.pick([6000, 7000, 8000, 10000]);
  const squawk = makeSquawk(rng);
  const cleared = rng.chance(0.5);

  const clearedElements = [
    {
      id: 'clearance',
      label: 'The clearance you received',
      anyOf: [
        'cleared into the bravo',
        'cleared into the class bravo',
        'cleared into bravo',
      ],
      hint: 'You were cleared in. Read back the clearance itself — "cleared into the Bravo".',
    },
    {
      id: 'restriction',
      label: 'The altitude restriction',
      anyOf: [
        `at or below ${ceiling}`,
        `at or below ${altitudeWritten(ceiling)}`,
        String(ceiling),
      ],
      hint: `A clearance with a restriction is not complete without the restriction — "at or below ${altitudeWritten(ceiling)}".`,
    },
    callsignElement(callsign),
  ];

  const deniedElements = [
    {
      id: 'clearance',
      label: 'That you must stay OUT',
      anyOf: [
        'remain clear of the bravo',
        'remain clear of the class bravo',
        'remaining clear of the bravo',
        'remain clear of bravo',
        'will remain clear',
      ],
      hint: 'You were NOT cleared in. Read back that you will remain clear of the Bravo.',
    },
    {
      id: 'squawk',
      label: 'The squawk code',
      anyOf: [`squawk ${squawk.written}`, squawk.written],
      hint: `Read the code back: "squawk ${squawk.written}".`,
    },
    callsignElement(callsign),
  ];

  return {
    id: 'approach-bravo-clearance',
    category: CATEGORY,
    title: 'Class Bravo — were you actually cleared in?',
    situation: `You are ${distance} miles ${direction.written} of ${airport.spoken}, requesting a Bravo transition. Listen to exactly what ${airport.approachName} says and read back what you actually received. Hearing your callsign is not a clearance — you may only enter the Bravo if you hear the words "cleared into the Bravo".`,
    atcAudio: cleared
      ? `${callsign.spoken}, ${airport.approachName}, radar contact, cleared into the Class Bravo airspace, maintain VFR at or below ${altitudeSpoken(ceiling)}.`
      : `${callsign.spoken}, ${airport.approachName}, radar contact, remain clear of the Class Bravo, squawk ${squawk.spoken}.`,
    elements: cleared ? clearedElements : deniedElements,
    modelAnswer: cleared
      ? `Cleared into the Bravo, at or below ${altitudeWritten(ceiling)}, ${callsign.written}.`
      : `Remain clear of the Bravo, squawk ${squawk.written}, ${callsign.written}.`,
  };
}

export const approachTemplates = [
  flightFollowingRequest,
  classCArrival,
  squawkReadback,
  frequencyChangeReadback,
  bravoClearance,
];
