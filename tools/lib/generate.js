/**
 * Shared plumbing for the content generators.
 *
 * These scripts are development tooling. They are never served to the browser, never
 * imported by anything under src/, and the app has no runtime dependency on the Anthropic
 * SDK or on network access of any kind. Their entire output is JSON written to
 * tools/out/, which a human reads, edits, and merges into data/ and src/scenarios/ by
 * hand.
 *
 * That review step is not ceremony. Aviation phrasing has correct answers, and a
 * plausible-sounding matcher that is subtly wrong would either fail a student who was
 * right or pass one who was not. The generator's job is to propose candidates faster than
 * a person can type them, not to decide what ships.
 */

import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import Anthropic from '@anthropic-ai/sdk';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const OUT_DIR = resolve(ROOT, 'tools/out');

const MODEL = 'claude-opus-5';

/**
 * Shared framing. Every generator inherits it so the model has the same understanding of
 * what this data is for and where the hard constraints are.
 */
export const SYSTEM_PROMPT = `You are helping build a practice tool for student pilots working toward a
private pilot certificate. It drills VFR radio calls: the student is shown a randomized
situation, says the call out loud, and is scored on whether the call contained every
element it was required to contain.

Ground rules for everything you produce:

- Follow FAA phraseology as taught in the AIM and the Pilot/Controller Glossary. This is
  US airspace, VFR, light single-engine training aircraft.
- Prefer what pilots actually say on frequency over what a textbook diagram shows. Both
  matter, but a matcher that only accepts textbook wording fails real students.
- Never invent a phrase that would be wrong or unsafe on frequency. It is much better to
  return fewer, solid entries than to pad the list.
- Do not include phrasing the AIM discourages unless you are explicitly asked for it.
- Output is reviewed by a human before it is used. Flag anything you are unsure about
  rather than quietly guessing.`;

/** Fail loudly and early rather than half way through a paid request. */
function requireCredentials() {
  const hasKey = Boolean(
    process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN,
  );
  if (hasKey) return;
  // A configured `ant auth login` profile also works, and the SDK finds it on its own —
  // so this is a warning, not a hard stop.
  console.warn(
    'No ANTHROPIC_API_KEY in the environment. Falling back to an `ant auth login` profile if one exists.\n',
  );
}

/**
 * Run one structured-output request and write the result to tools/out/.
 *
 * Structured outputs are used rather than "reply with JSON" prompting because the result
 * is parsed by a script: a schema turns a whole class of formatting failures into
 * something the API guarantees instead of something this file has to defend against.
 *
 * @param {object} options
 * @param {string} options.name Output file name, written to tools/out/.
 * @param {string} options.prompt
 * @param {object} options.schema JSON Schema for the response.
 * @returns {Promise<object>} The parsed result.
 */
export async function generate({ name, prompt, schema }) {
  requireCredentials();
  const client = new Anthropic();

  console.log(`Generating ${name} with ${MODEL}…`);

  const response = await client.beta.messages.create({
    model: MODEL,
    max_tokens: 16000,
    // Claude Opus 5 thinks by default; leaving `thinking` unset is what we want here,
    // since deciding whether a phrasing is airworthy benefits from the reasoning.
    system: SYSTEM_PROMPT,
    output_config: {
      format: { type: 'json_schema', schema },
    },
    // Opus 5's safety classifiers can decline a request outright. Aviation content is
    // benign, but a false positive would otherwise stop the script dead — the fallback
    // re-runs the same request on another model inside the same call.
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    messages: [{ role: 'user', content: prompt }],
  });

  // Always check stop_reason before touching content: on a refusal, `content` is empty
  // or partial and indexing into it throws.
  if (response.stop_reason === 'refusal') {
    throw new Error(
      `The request was declined (${response.stop_details?.category ?? 'no category given'}). ` +
        'Nothing was written.',
    );
  }

  const text = response.content.find((block) => block.type === 'text')?.text;
  if (!text) throw new Error('The response contained no text block.');

  const parsed = JSON.parse(text);

  await mkdir(OUT_DIR, { recursive: true });
  const path = resolve(OUT_DIR, name);
  await writeFile(path, `${JSON.stringify(parsed, null, 2)}\n`, 'utf8');

  const usage = response.usage;
  console.log(
    `Wrote ${path}\n` +
      `  tokens: ${usage.input_tokens} in / ${usage.output_tokens} out\n` +
      '\nThis file is a PROPOSAL. Review it, then merge what you agree with into data/ or\n' +
      'src/scenarios/ and run `npm test` — the model-answer invariant will catch matchers\n' +
      'that do not actually work.',
  );

  return parsed;
}

/** Load the project's committed JSON, so prompts can show the model the real shapes. */
export async function readProjectJson(relativePath) {
  const { readFile } = await import('node:fs/promises');
  return JSON.parse(await readFile(resolve(ROOT, relativePath), 'utf8'));
}
