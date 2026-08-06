# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A browser app that drills VFR radio calls for student pilots. It generates a randomized
situation, takes the call by microphone or typing, and scores it element by element
against what that call was required to contain.

## Commands

```bash
npm run setup        # one-time: creates .venv, then npm ci
npm run serve        # dev server on :8000, from .venv
npm run check        # lint + format check + tests — exactly what CI runs
npm test             # vitest run
npm run test:watch
npm run format       # prettier --write (CI fails on unformatted files)
```

Single test file, and single test by name:

```bash
npx vitest run test/normalize.test.js
npx vitest run -t 'converges every form of altitude with hundreds'
```

**Node comes from fnm, not Homebrew.** `engine-strict=true` plus `engines: >=26 <27` means
npm refuses to run on the wrong major. If a shell has not picked up fnm's hook, run
`fnm use` in this directory first — otherwise every npm command fails with an engine error
rather than silently using the wrong runtime.

## Architecture

### No build step, no runtime dependencies

The files in `src/` are the files the browser runs. There is no bundler, no transpiler, and
`src/` imports nothing outside itself — verify with
`grep -rhoE "from '[^.][^']*'" src/`, which should return nothing. Node and Python are
development-only. Anything that would require a build, or add a runtime dependency, breaks
a core property: `rm -rf node_modules && npm run serve` must still work.

### Pure logic vs shells

Exactly four files touch the DOM or I/O: `main.js`, `ui.js`, `speech.js`, `store.js`.
Everything else — `normalize.js`, `grading.js`, `random.js`, `scenarios/` — is pure and has
no browser globals at all. This is checked, not aspirational:

```bash
grep -cE '\b(document|window|localStorage|fetch|navigator)\b' src/normalize.js  # 0
```

Keep it that way. The pure modules are directly unit-testable precisely because they never
reach for the environment, and that is what makes the test suite worth trusting. Data is
fetched in `main.js` and passed down as arguments; pure modules never load their own data.

### `normalize.js` is where correctness lives

Speech recognition and typing produce wildly different text for the same spoken call
(`Cessna 12345` / `Cessna 1 2 3 4 5` / `Cessna one two three four five`). Rather than guess
which form arrives, **both the student's words and the expected matcher phrases go through
the same pipeline** so they converge. That is what lets scenario authors write matchers in
plain English.

The six stages run in a deliberate order — phonetics before digit-merging, altitudes after
digits, decimals rejoined after runs collapse. Reordering them silently breaks specific
inputs rather than throwing. Two rules are non-obvious and were both found by failing tests:

- A digit run stops at **five** digits. Speech has no punctuation, so
  `"cessna one two three four five one zero miles south"` is one unbroken digit stream; the
  cap is the only thing separating the callsign from the distance.
- Only a run **spelled out digit by digit** accepts another digit. `"seventy"` arrives as a
  complete number, so `"seventy five hundred"` must stay `70 5 hundred` for the altitude
  stage to produce 7500 rather than 70,500.

Any change here needs a table-driven case in `test/normalize.test.js` proving the affected
forms still converge.

### Grading is content-strict, phrasing-forgiving

An element is satisfied independently of the others. Order is not graded and extra words are
not penalized. Phrases match as an **in-order token sequence with at most two filler words
between** consecutive tokens, so `"ten miles south"` accepts `"ten miles to the south"`
without matching tokens scattered across a whole transmission.

Phraseology advisories (`data/phraseology.json`) are matched with zero gap and **never
affect the score**. A student who said everything the call required said everything the call
required; the advisory is coaching alongside a passing result.

### Scenario contract

A template is `(rng, airport, callsign, allAirports) => Scenario` and returns
`{ id, category, title, situation, atcAudio, elements, modelAnswer }`.

Two rules that are easy to violate and expensive to get wrong:

**Everything comes from one random draw.** The `situation`, every `element`, and the
`modelAnswer` must be derived from the same values. The moment they are written
independently they drift, and the app starts marking correct calls wrong.

**Written form vs spoken form are different jobs.** `situation` and `modelAnswer` use the
compact written form (`runway 17L`, `7,500`); `atcAudio` must use the spelled-out spoken
form (`runway one seven left`), because a speech synthesizer reads `17L` as "seventeen L".
Both normalize identically so grading is unaffected, and a test enforces the `atcAudio` rule.

The callsign is drawn once in `buildScenario` and attached to every scenario, rather than
created inside templates. See the invariants below for why.

Register new templates in `src/scenarios/index.js` with the airspace classes they make
sense at — a Bravo clearance needs a Class B field, a CTAF call needs a non-towered one.

### The two invariants that gate scenario content

`test/scenarios.test.js` runs every template across 60 seeds against two checks that catch
different failures:

1. **A scenario's model answer scores 100% against its own elements.** If not, the matchers
   are too strict or the exemplar is wrong — and a real student would be marked down for a
   correct call.
2. **Every fact in that model answer was disclosed first**, via the aircraft placard, the
   situation briefing, or the ATC audio. "Fact" means what cannot be reasoned out: numbers
   and phonetic letter codes. Ordinary radio vocabulary is excluded, since supplying that
   _is_ the skill being tested.

The second exists because the first is not sufficient, and the gap was a real shipped bug.
An early version drew the tail number privately inside each template and never displayed it.
Every model-answer assertion passed — the scenarios were perfectly self-consistent — yet 13
of 18 templates failed the student on the callsign every single time, because there was no
way to know it. **Internal consistency says nothing about whether the student was given what
the answer requires.**

When adding a check of this kind, test the helper directly rather than only through
templates. Scenario prose incidentally contains a standalone "a" and the word "Bravo"
several times, so a broken rule can pass by accident on today's content and only start lying
once the content changes.

## Speech

Web Speech API support is uneven — Chrome good, Safari partial, Firefox absent for
recognition. The typed path is complete on its own and must stay that way; speech is an
enhancement layered on a working product. Every failure path has to end in words on screen:
if synthesis fails, the transcript is revealed automatically, because silence is
indistinguishable from "the transmission had no sound in it" when the transmission _is_ the
scenario.

Note in Chrome, recognition audio is sent to Google for transcription. It is the only thing
in the app that leaves the machine, which is why the mic is opt-in per attempt.

## `tools/` — content generators

Optional Claude-backed scripts that propose new content. They are **development tooling
only**: never served, never imported by `src/`, and the app has no runtime dependency on
them. Output goes to `tools/out/` (gitignored) as a _proposal_ for human review; `npm test`
gates the merge.

That review step is not ceremony. Aviation phrasing has correct answers, and a
plausible-sounding matcher that is subtly wrong either fails a student who was right or
passes one who was not.

They require `ANTHROPIC_API_KEY` or an `ant auth login` profile, and **have never been run**
— all content in `data/` is hand-written.

## Data accuracy stance

Airport data is illustrative and not kept current, and the UI says so prominently. Grading
never depends on any of it being real: scenarios are **self-consistent**, stating the values
they use and grading the readback against what they stated. Preserve that property — a
scenario that grades against an external fact would silently rot.

## Known gaps

- **CTAF variety is thin**: ~3,030 distinct situations across 7 templates, versus ~32k
  (towered) and ~47k (approach). Only 4 non-towered airports in the pool, so pattern-leg
  calls repeat within a session. More Class G airports is the cheapest fix.
- Four readback templates produce a single fixed `situation` string; their variety lives
  entirely in the ATC audio and callsign. The drill is not repetitive but the briefing reads
  as identical every time.
