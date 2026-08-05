/**
 * Propose additional non-standard-phrasing advisories.
 *
 * These never affect the score. They exist because the habits a student picks up in the
 * first twenty hours are the ones that stick, and "with you" or "any traffic please
 * advise" are learned by imitation long before anyone explains why they are discouraged.
 * Flagging them next to a passing score is the gentlest moment to say so.
 *
 * Because a false positive here scolds a student who did nothing wrong, the prompt is
 * deliberately conservative: it asks for phrases that are genuinely discouraged, not
 * merely unfashionable, and it asks for the reason alongside each one.
 *
 * Run:  npm run generate:phraseology
 * Then: review tools/out/phraseology.json, merge what you agree with, run `npm test` —
 *       the "model answers do not trip their own advisories" test will catch an entry
 *       so broad that it fires on correct phrasing.
 */

import { generate, readProjectJson } from './lib/generate.js';

const SCHEMA = {
  type: 'object',
  properties: {
    notes: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          phrase: {
            type: 'string',
            description:
              'The non-standard phrase, lowercase, no punctuation. Matched literally with no words allowed in between, so keep it short and exact.',
          },
          note: {
            type: 'string',
            description:
              'One or two sentences: why it is discouraged, and what to say instead. Address the student directly and do not lecture.',
          },
          severity: {
            type: 'string',
            enum: ['confusing', 'non-standard', 'discouraged-by-aim'],
            description:
              'discouraged-by-aim only where the AIM or P/CG actually addresses it; confusing where it could be misread as a clearance.',
          },
          falsePositiveRisk: {
            type: 'string',
            description:
              'When might this phrase appear in a perfectly correct call? Empty string if it never would.',
          },
        },
        required: ['phrase', 'note', 'severity', 'falsePositiveRisk'],
        additionalProperties: false,
      },
    },
  },
  required: ['notes'],
  additionalProperties: false,
};

async function main() {
  const existing = (await readProjectJson('data/phraseology.json')).notes;

  const prompt = `Propose up to 10 additional non-standard phrases worth flagging to a student pilot,
in the same shape as the existing entries.

Critical constraint on matching: a phrase is matched literally against the student's call,
with NO words allowed between its words. "with you" matches "Tower, Cessna 12345 with you"
but not "with the tower you". So each phrase must be a short, fixed idiom. A phrase that is
too generic will fire on correct calls and scold a student who did nothing wrong — that is
the worst outcome here, considerably worse than missing a bad habit.

For each candidate, fill in falsePositiveRisk honestly. If a phrase could plausibly appear
inside a correct transmission, say so; I would rather drop it than annoy a student who was
right. Anything you would not confidently flag to a real student, leave out entirely.

Aim for habits actually heard from student pilots and from pilots who learned by imitating
the frequency, not obscure trivia. Military or airline phrasing that has leaked into GA use
is fair game.

Do not duplicate these existing entries: ${existing.map((n) => `"${n.phrase}"`).join(', ')}`;

  const result = await generate({ name: 'phraseology.json', prompt, schema: SCHEMA });

  const risky = result.notes.filter((n) => n.falsePositiveRisk?.trim());
  console.log(`\n${result.notes.length} proposed advisories.`);
  if (risky.length > 0) {
    console.log('\nThese carry a stated false-positive risk — read before merging:');
    for (const note of risky)
      console.log(`  "${note.phrase}": ${note.falsePositiveRisk}`);
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
