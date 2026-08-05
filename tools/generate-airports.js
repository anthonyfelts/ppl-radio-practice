/**
 * Propose additional airports for the scenario pool.
 *
 * More airports means less repetition, which matters more than it sounds: the entire
 * point of randomizing is to stop the student pattern-matching on a familiar scenario
 * instead of building the call from the situation. Four Class D fields get memorable fast.
 *
 * The accuracy stance here is deliberate and worth restating, because this is the one
 * generator whose output looks like reference data. It is NOT reference data. Scenarios
 * are self-consistent — a scenario states the values it uses and grades the readback
 * against what it stated — so nothing in the app breaks if a frequency here is out of
 * date. What matters is that the shape is right and the names are pronounceable on the
 * radio. Everything is marked practice-only, in the file and in the UI.
 *
 * Run:  npm run generate:airports
 * Then: review tools/out/airports.json, merge what you want, run `npm test` — the data
 *       shape test will reject an entry that is missing fields the templates rely on.
 */

import { generate, readProjectJson } from './lib/generate.js';

const AIRPORT_SCHEMA = {
  type: 'object',
  properties: {
    id: { type: 'string', description: 'ICAO identifier, e.g. KAPA.' },
    name: { type: 'string', description: 'Full airport name.' },
    spoken: {
      type: 'string',
      description:
        'What a pilot says on the radio — usually shorter than the full name. "Centennial", not "Centennial Airport".',
    },
    class: {
      type: 'string',
      enum: ['B', 'C', 'D', 'G'],
      description: 'Airspace class at the surface. Use G for non-towered fields.',
    },
    towerName: {
      type: ['string', 'null'],
      description: 'e.g. "Centennial Tower". Null if non-towered.',
    },
    groundName: {
      type: ['string', 'null'],
      description: 'e.g. "Centennial Ground". Null if non-towered.',
    },
    ctafName: {
      type: ['string', 'null'],
      description:
        'e.g. "Boulder traffic". Required for non-towered fields, null otherwise.',
    },
    approachName: {
      type: 'string',
      description: 'The approach facility, e.g. "Denver Approach".',
    },
    departureName: {
      type: 'string',
      description: 'The departure facility, e.g. "Denver Departure".',
    },
    frequencies: {
      type: 'object',
      properties: {
        tower: { type: ['string', 'null'] },
        ground: { type: ['string', 'null'] },
        atis: { type: ['string', 'null'] },
        ctaf: { type: ['string', 'null'] },
        awos: { type: ['string', 'null'] },
        approach: { type: ['string', 'null'] },
      },
      required: ['tower', 'ground', 'atis', 'ctaf', 'awos', 'approach'],
      additionalProperties: false,
    },
    runways: {
      type: 'array',
      items: { type: 'string' },
      description: 'Designators as written on a chart, e.g. ["17L","35R","10","28"].',
    },
    parking: {
      type: 'array',
      items: { type: 'string' },
      description:
        'Places on the field a trainer might start from, phrased as a pilot would say them: "the south ramp", "the flight school ramp".',
    },
  },
  required: [
    'id',
    'name',
    'spoken',
    'class',
    'towerName',
    'groundName',
    'ctafName',
    'approachName',
    'departureName',
    'frequencies',
    'runways',
    'parking',
  ],
  additionalProperties: false,
};

const SCHEMA = {
  type: 'object',
  properties: {
    airports: { type: 'array', items: AIRPORT_SCHEMA },
    reviewNotes: {
      type: 'string',
      description:
        'Anything the human reviewer should check before merging — entries you were less sure about, and why.',
    },
  },
  required: ['airports', 'reviewNotes'],
  additionalProperties: false,
};

async function main() {
  const existing = (await readProjectJson('data/airports.json')).airports;
  const byClass = existing.reduce((counts, a) => {
    counts[a.class] = (counts[a.class] ?? 0) + 1;
    return counts;
  }, {});

  const prompt = `Propose 8 additional US airports for this practice pool, matching the existing
schema exactly.

Current pool by airspace class: ${JSON.stringify(byClass)}
(G means non-towered.)

What to aim for:

- Balance the pool. Weight your additions toward whichever classes are thinnest above.
- Prefer real airports with genuine flight-training activity — the names should be
  familiar to students and comfortable to say on frequency.
- Spread them geographically. The existing set clusters around Denver and the Bay Area;
  other training regions would add variety.
- "spoken" is the important field. It must be what a pilot actually says: "Centennial",
  not "Centennial Airport"; "Reid-Hillview", not "Reid-Hillview Airport".
- Runway designators must be internally consistent — if you list 17L you should list 35R.
- Non-towered fields (class G) need ctafName and a ctaf frequency, and null tower/ground.
  Towered fields need towerName, groundName, tower/ground/atis frequencies, and null ctaf.

On accuracy: frequencies and runway layouts change, and this data is explicitly labelled
practice-only in the app — no scenario depends on any of it being current. Give your best
recollection, do not fabricate confidently, and use reviewNotes to tell me which entries
you are least sure about so I can check those first.

Do not duplicate any of these existing identifiers: ${existing.map((a) => a.id).join(', ')}

For reference, here are two existing entries showing the exact shape expected:

${JSON.stringify(
  existing.filter((a) => ['KAPA', 'KBDU'].includes(a.id)),
  null,
  2,
)}`;

  const result = await generate({ name: 'airports.json', prompt, schema: SCHEMA });

  console.log(`\n${result.airports.length} proposed airports.`);
  if (result.reviewNotes)
    console.log(`\nReview notes from the model:\n${result.reviewNotes}`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
