# PPL Radio Practice

Practice VFR radio calls out loud and get instant, element-by-element feedback.

The app invents a randomized situation — your aircraft, the airport, the runway, the ATIS
code, where you are and what you want. You say the call. It scores what you actually
transmitted against what that call was required to contain, and tells you which piece you
dropped.

Randomization is the whole point. It is easy to memorize one good-sounding script; the
skill being trained is building the call from the situation in front of you.

> **Practice only.** Airport data here is illustrative and is not kept current. Never use
> this app for flight planning or real-world communication — verify everything against
> current charts, the Chart Supplement, and the AIM.

---

## Quick start

```bash
npm run setup     # creates .venv and installs dev dependencies
npm run serve     # http://localhost:8000
```

Then open <http://localhost:8000> in Chrome. Type a call, or hold the mic button and say
it — both are graded identically.

If you only want to _use_ the app and not develop it, you do not need any of the tooling:

```bash
python3 -m http.server 8000
```

There is no build step. The files in `src/` are the files the browser runs.

---

## Development environment

Both toolchains are pinned and project-local. Nothing is installed globally, and nothing
the browser loads comes from either of them.

|                                           | Isolation       | Pinned by                                                              |
| ----------------------------------------- | --------------- | ---------------------------------------------------------------------- |
| **Node** (lint, format, test, generators) | `node_modules/` | `.nvmrc` → `fnm`, enforced by `engines` + `engine-strict`              |
| **Python** (dev server)                   | `.venv/`        | `requirements-dev.txt` (intentionally empty — `http.server` is stdlib) |

First-time setup:

```bash
brew install fnm            # once, if you don't have it
fnm install && fnm use      # reads .nvmrc
npm run setup               # .venv + npm ci
```

To get automatic Node switching on `cd`, add fnm's hook to your shell profile —
`eval "$(fnm env --use-on-cd --shell zsh)"` in `~/.zshrc`. Without it, run `fnm use` in
this directory before `npm` commands. `engine-strict=true` means npm will refuse to run
on the wrong Node major rather than silently using it, so a mismatch is loud.

Commands:

```bash
npm run check         # lint + format check + tests — what CI runs
npm test              # vitest
npm run test:watch
npm run lint
npm run format
npm run serve         # dev server, from .venv
```

---

## How it works

```
data/*.json ──► scenarios/ ──► a Scenario ──► you say the call ──► grading.js ──► result
                                  │                                     ▲
                                  └── situation, elements, model answer │
                                      all derived from ONE random draw ─┘
```

Everything splits into **pure logic** and **shells**. The pure modules have no DOM and no
I/O, which is why they can be tested directly and why the tests are worth trusting.

| Module             |       | What it does                                                   |
| ------------------ | ----- | -------------------------------------------------------------- |
| `src/normalize.js` | pure  | Text normalization. The hard part — see below.                 |
| `src/grading.js`   | pure  | Matches elements, produces the score and per-element feedback. |
| `src/random.js`    | pure  | Seeded RNG, so scenario tests are deterministic.               |
| `src/scenarios/`   | pure  | 18 templates across three categories, plus the registry.       |
| `src/speech.js`    | shell | Web Speech API: mic in, ATC voice out.                         |
| `src/store.js`     | shell | `localStorage` progress.                                       |
| `src/ui.js`        | shell | All DOM rendering. The only file that touches `document`.      |
| `src/main.js`      | shell | Fetches data, wires everything together.                       |

### The hard part: normalization

A student saying one thing produces wildly different text depending on whether they typed
it or spoke it, and on what the speech recognizer decided to do with the numbers:

| Spoken                           | May arrive as                                   |
| -------------------------------- | ----------------------------------------------- |
| "Cessna one two three four five" | `Cessna 12345` · `Cessna 1 2 3 4 5` · as spoken |
| "runway one seven left"          | `runway 17L` · `runway 17 left`                 |
| "seven thousand five hundred"    | `7,500` · `seventy five hundred`                |
| "one one niner point three"      | `119.3`                                         |

`normalize.js` does not try to guess which form it will get. It pushes **both** the
student's words and the expected phrases through the same six-stage pipeline so they meet
in the middle. That is what lets scenario authors write matchers in plain English.

Two rules in there are load-bearing and non-obvious, and both were found by tests:

- A digit run stops at **five** digits. Speech has no punctuation, so
  _"cessna one two three four five one zero miles south"_ is one unbroken stream of
  digits; the cap is the only thing separating the callsign from the distance.
- Only a run that was itself **spelled out digit by digit** accepts another digit.
  "seventy" arrives as a complete number, so _"seventy five hundred"_ must stay
  `70 5 hundred` for the altitude stage to turn it into 7500 rather than 70,500.

### Grading

Strict about _content_, forgiving about _phrasing_. Each scenario declares the elements
its call must contain; each is satisfied independently. Element order is not graded and
extra words are not penalized — real calls vary in both.

Phrases match as an **in-order token sequence with at most two filler words between**, so
"ten miles south" accepts "ten miles to the south" without accepting tokens scattered
across an entire transmission.

**Phraseology advisories never affect the score.** Saying "with you" gets you a note about
why it carries no information; it does not cost you a point.

---

## Adding a scenario

1. Write a template in the right file under `src/scenarios/`. It takes
   `(rng, airport, callsign, allAirports)` and returns a scenario. The callsign is handed
   to you already drawn, so every scenario carries one and the UI can always show it.
   Derive the `situation`, every `element`, and the `modelAnswer` from the **same** random
   draw — never write them independently.
2. Register it in `src/scenarios/index.js` with the airspace classes it makes sense at.
   A Bravo clearance needs a Class B field; a CTAF call needs a non-towered one.
3. Run `npm test`.

Step 3 is the safety net. Every template is checked across 60 seeds against two separate
invariants, and they catch different things:

1. **Each scenario's model answer scores 100% against its own elements.** If it does not,
   either the matchers are too strict or the exemplar is wrong — and a real student would
   have been marked down for a correct call.
2. **Every fact in that model answer was disclosed to the student beforehand**, via the
   aircraft placard, the situation briefing, or the ATC transmission. "Fact" means the
   things that cannot be reasoned out — numbers (tail number, runway, altitude, squawk,
   frequency) and phonetic letter codes (the ATIS letter, the airspace class). Ordinary
   radio vocabulary is excluded, because supplying that _is_ the skill being tested.

The second one exists because the first is not enough, and the gap was a real bug rather
than a hypothetical. An early version drew the tail number privately inside each template
and never displayed it. Every model-answer assertion passed — the scenario was perfectly
self-consistent — and yet 13 of the 18 templates failed the student on the callsign every
single time, because there was no way to know it. Internal consistency says nothing about
whether the student was given what the answer requires.

The callsign is now created once in `buildScenario` and returned on every scenario, so a
new template cannot fail to disclose it.

Written form vs spoken form matters: `situation` and `modelAnswer` use the compact written
form ("runway 17L"), while `atcAudio` must use the spelled-out spoken form ("runway one
seven left") because a synthesizer would otherwise say "seventeen L". Both normalize
identically, so grading is unaffected, and a test enforces the `atcAudio` rule.

---

## Content generation (`tools/`)

Three optional scripts propose new content using the Claude API:

```bash
npm run generate:paraphrases    # more accepted phrasings per element
npm run generate:airports       # more airports
npm run generate:phraseology    # more non-standard-phrasing advisories
```

They need `ANTHROPIC_API_KEY` or an `ant auth login` profile.

**They are development tooling only.** They are never served, never imported by anything
in `src/`, and the app has no runtime dependency on them — it makes no network calls at
all. Output lands in `tools/out/` (gitignored) as a **proposal**. A human reviews it and
merges what they agree with into `data/`, and `npm test` gates the merge.

That review step is not ceremony. Aviation phrasing has correct answers, and a
plausible-sounding matcher that is subtly wrong would either fail a student who was right
or pass one who was not.

The paraphrase generator builds one scenario from every registered template and reads the
real elements back out, so it always reflects the code as it actually is.

---

## Privacy

The app talks to no third party. The only requests it makes are same-origin fetches of its
own three JSON files in `data/`. Nothing you type is transmitted anywhere, and progress
lives in `localStorage` on your machine.

One exception worth stating plainly: **in Chrome, speech recognition is not local.** Audio
is sent to Google's servers for transcription. That is the browser's behaviour, not this
app's, and it is why the mic is opt-in per attempt rather than always listening. The typed
path is complete on its own and touches nothing.

---

## Browser support

|                  | Chrome | Safari  | Firefox |
| ---------------- | ------ | ------- | ------- |
| Typing + grading | ✅     | ✅      | ✅      |
| ATC voice        | ✅     | ✅      | ✅      |
| Speak your call  | ✅     | partial | ❌      |

Only Chrome has been tested end-to-end; the other two columns reflect documented platform
support for the Web Speech API, not verification.

Speech is an enhancement over a working product, never a prerequisite for one. Where the
mic is unavailable the app says so in plain words and the typed path carries the whole
experience. Where the ATC voice fails, the transcript is revealed automatically — silence
is never an acceptable failure mode when the transmission _is_ the scenario.

---

## Scope

Covers Class D towered operations, non-towered CTAF, and Class C/B with flight following —
18 templates.

Not included: emergency and lost-comms calls, multi-turn exchanges where ATC replies and
you respond again, real ATC audio, and any accounts or backend.

## Licence

MIT.
