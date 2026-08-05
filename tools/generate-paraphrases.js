/**
 * Propose additional accepted phrasings for each graded element.
 *
 * This targets the weakest point in the whole design. Grading asks "did the call contain
 * this element", and answers it by matching against a hand-written list of phrasings. A
 * list that is too short does not make the app lenient — it makes it WRONG, failing a
 * student who said something perfectly correct that nobody thought to write down.
 *
 * Rather than guessing at which elements exist, this builds one scenario from every
 * registered template and reads the real elements back out. The prompt therefore always
 * reflects the code as it actually is, and adding a template automatically extends the
 * generator's coverage.
 *
 * Run:  npm run generate:paraphrases
 * Then: review tools/out/paraphrases.json, merge what you agree with, run `npm test`.
 */

import { createRng } from '../src/random.js';
import { TEMPLATES, buildScenario } from '../src/scenarios/index.js';
import { generate, readProjectJson } from './lib/generate.js';

const SCHEMA = {
  type: 'object',
  properties: {
    elements: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          key: {
            type: 'string',
            description: 'The "templateId/elementId" key exactly as given in the input.',
          },
          additionalPhrases: {
            type: 'array',
            items: { type: 'string' },
            description:
              'Realistic alternative phrasings a competent student might say, beyond those already listed. Lowercase, no punctuation.',
          },
          confidence: {
            type: 'string',
            enum: ['high', 'medium', 'low'],
            description: 'How sure you are that every phrase here is airworthy.',
          },
          note: {
            type: 'string',
            description:
              'Anything the reviewer should know — a phrase you were unsure about, a regional variation, or an empty string.',
          },
        },
        required: ['key', 'additionalPhrases', 'confidence', 'note'],
        additionalProperties: false,
      },
    },
  },
  required: ['elements'],
  additionalProperties: false,
};

async function main() {
  const airports = (await readProjectJson('data/airports.json')).airports;
  const aircraftTypes = (await readProjectJson('data/aircraft.json')).types;

  // One scenario per template, at a fixed seed, so the same run produces the same input
  // and two runs produce a reviewable diff rather than unrelated noise.
  const seen = new Map();
  for (const entry of TEMPLATES) {
    const scenario = buildScenario(entry, createRng(20260805), {
      airports,
      aircraftTypes,
    });
    for (const element of scenario.elements) {
      const key = `${scenario.id}/${element.id}`;
      if (seen.has(key)) continue;
      seen.set(key, {
        key,
        scenarioTitle: scenario.title,
        situation: scenario.situation,
        modelAnswer: scenario.modelAnswer,
        elementLabel: element.label,
        whatItChecks: element.hint,
        currentlyAccepted: element.anyOf ?? [],
        matchedByRegexInstead: Boolean(element.regex) && !element.anyOf?.length,
      });
    }
  }

  const elements = [...seen.values()].filter((e) => !e.matchedByRegexInstead);

  const prompt = `Below is every graded element in the app, with the phrasings each one currently accepts.

For each element, propose ADDITIONAL phrasings a competent student pilot might realistically
say that convey the same required information and are not already covered.

How the matching works, because it shapes what is useful to propose:

- A phrase matches if its words appear in the student's call in order, with at most two
  filler words between consecutive words. So "ten miles south" already covers "ten miles to
  the south". Do NOT propose variants that differ only by filler words — they are redundant.
- Numbers, phonetic letters, and runway suffixes are normalized before matching. "17L",
  "17 left" and "one seven left" are already identical, as are "7,500", "7500" and "seven
  thousand five hundred", and "information Bravo" / "information B". Do NOT propose variants
  that differ only in those ways.
- What IS worth proposing: genuinely different word choices ("ready for departure" vs
  "ready to go"), different sentence shapes ("inbound to land" vs "for landing"), common
  regional or school-specific habits that are still correct, and abbreviations pilots
  actually use on frequency.

Return an empty additionalPhrases array for any element that is already well covered. A
short, correct list is much more useful than a long, padded one.

Elements:

${JSON.stringify(elements, null, 2)}`;

  const result = await generate({
    name: 'paraphrases.json',
    prompt,
    schema: SCHEMA,
  });

  const added = result.elements.reduce((sum, e) => sum + e.additionalPhrases.length, 0);
  const lowConfidence = result.elements.filter((e) => e.confidence === 'low');
  console.log(`\n${added} candidate phrases across ${result.elements.length} elements.`);
  if (lowConfidence.length > 0) {
    console.log(
      `Review these first — flagged low confidence: ${lowConfidence.map((e) => e.key).join(', ')}`,
    );
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
