/**
 * DOM rendering and event wiring.
 *
 * This is a shell module: it owns every reference to `document` in the app, so the
 * scoring and scenario logic can stay pure and testable. Nothing here decides anything —
 * it renders what it is given and calls the handlers it was constructed with.
 *
 * All text goes in through `textContent`, never `innerHTML`. Scenario text is generated
 * locally so injection is not a live threat, but the moment content starts coming from a
 * generator or a shared file that stops being obviously true.
 */

const $ = (id) => document.getElementById(id);

/**
 * @param {object} handlers
 * @param {(categories: string[]) => void} handlers.onCategoriesChange
 * @param {() => void} handlers.onNewScenario
 * @param {() => void} handlers.onSubmit
 * @param {() => void} handlers.onReveal
 * @param {() => void} handlers.onPlayAtc
 * @param {(rate: number) => void} handlers.onRateChange
 * @param {() => void} handlers.onResetProgress
 * @param {() => void} handlers.onMicDown
 * @param {() => void} handlers.onMicUp
 * @param {() => void} handlers.onMicToggle Keyboard activation: start if idle, else stop.
 */
export function createUi(handlers) {
  const el = {
    categories: $('categories'),
    newScenario: $('new-scenario'),
    scenarioCategory: $('scenario-category'),
    scenarioTitle: $('scenario-title'),
    scenarioAircraft: $('scenario-aircraft'),
    scenarioSituation: $('scenario-situation'),
    atc: $('atc'),
    playAtc: $('play-atc'),
    toggleAtcText: $('toggle-atc-text'),
    atcTranscript: $('atc-transcript'),
    atcRate: $('atc-rate'),
    atcRateValue: $('atc-rate-value'),
    mic: $('mic'),
    micLabel: $('mic-label'),
    speechStatus: $('speech-status'),
    answer: $('answer'),
    submit: $('submit'),
    showAnswer: $('show-answer'),
    results: $('results'),
    progressBody: $('progress-body'),
    resetProgress: $('reset-progress'),
  };

  el.newScenario.addEventListener('click', handlers.onNewScenario);
  el.submit.addEventListener('click', handlers.onSubmit);
  el.showAnswer.addEventListener('click', handlers.onReveal);
  el.playAtc.addEventListener('click', handlers.onPlayAtc);
  el.resetProgress.addEventListener('click', handlers.onResetProgress);

  el.atcRate.addEventListener('input', () => {
    const rate = Number(el.atcRate.value);
    el.atcRateValue.textContent = `${rate.toFixed(1)}×`;
    handlers.onRateChange(rate);
  });

  el.toggleAtcText.addEventListener('click', () => {
    const nowHidden = !el.atcTranscript.hidden;
    el.atcTranscript.hidden = nowHidden;
    el.toggleAtcText.setAttribute('aria-expanded', String(!nowHidden));
    el.toggleAtcText.textContent = nowHidden ? 'Show transcript' : 'Hide transcript';
  });

  // Ctrl/Cmd+Enter submits from the textarea — a plain Enter has to stay available for
  // line breaks, and reaching for the mouse mid-drill breaks the rhythm.
  el.answer.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      handlers.onSubmit();
    }
  });

  /**
   * How the running transmission was keyed. The label has to say how to end it, and a
   * stray pointerup elsewhere on the page must not cut off a keyed-open mic.
   */
  let micMode = 'hold';

  // Push-to-talk. Pointer events cover mouse, touch and pen in one path.
  el.mic.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    // Capture keeps the button owning the pointer even once it moves outside — a hand
    // that drifts a few pixels mid-call must not key the mic off.
    el.mic.setPointerCapture?.(event.pointerId);
    micMode = 'hold';
    handlers.onMicDown();
  });
  // Released on the window rather than the button, and deliberately not on pointerleave:
  // leaving the button is not letting go of it, but letting go anywhere has to end the
  // transmission — including where pointer capture is unavailable.
  const release = () => {
    if (micMode !== 'hold') return;
    handlers.onMicUp();
  };
  window.addEventListener('pointerup', release);
  window.addEventListener('pointercancel', release);

  // Keyboard activation toggles rather than holds. Holding a key repeats it, and asking
  // someone to keep a key down through a whole radio call is the exact difficulty a
  // toggle exists to remove.
  el.mic.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    // Suppresses both the page-scrolling Space and the synthetic click the browser would
    // otherwise generate — which is what keeps this off the pointer path entirely.
    event.preventDefault();
    if (event.repeat) return;
    micMode = 'toggle';
    handlers.onMicToggle();
  });

  return {
    /**
     * Render the category checkboxes from the registry, so adding a category to the
     * scenario code is all it takes to make it appear here.
     */
    renderCategories(categories, selected) {
      el.categories.querySelectorAll('.category-option').forEach((node) => node.remove());
      for (const category of categories) {
        const label = document.createElement('label');
        label.className = 'category-option';

        const input = document.createElement('input');
        input.type = 'checkbox';
        input.value = category.id;
        input.checked = selected.includes(category.id);
        input.addEventListener('change', () => {
          const chosen = [...el.categories.querySelectorAll('input:checked')].map(
            (node) => node.value,
          );
          handlers.onCategoriesChange(chosen);
        });

        label.append(input, document.createTextNode(` ${category.label}`));
        el.categories.append(label);
      }
    },

    /** @param {{title: string, situation: string, atcAudio: string|null}} scenario */
    renderScenario(scenario, categoryLabel) {
      el.scenarioCategory.textContent = categoryLabel;
      el.scenarioTitle.textContent = scenario.title;
      // Shown before the situation, because it is the one fact you would already know
      // in the aircraft rather than something the briefing tells you.
      el.scenarioAircraft.textContent = scenario.callsign.written;
      el.scenarioSituation.textContent = scenario.situation;

      el.answer.value = '';
      el.answer.dataset.interim = 'false';
      el.results.hidden = true;
      el.results.replaceChildren();

      const hasAudio = Boolean(scenario.atcAudio);
      el.atc.hidden = !hasAudio;
      if (hasAudio) {
        el.atcTranscript.textContent = `“${scenario.atcAudio}”`;
        el.atcTranscript.hidden = true;
        el.toggleAtcText.setAttribute('aria-expanded', 'false');
        el.toggleAtcText.textContent = 'Show transcript';
      }
    },

    /**
     * When speech synthesis is unavailable the transcript is the only way to know what
     * ATC said, so it is shown by default and the toggle is removed rather than left as
     * a control that hides essential content.
     */
    forceAtcTranscript() {
      el.atcTranscript.hidden = false;
      el.playAtc.hidden = true;
      el.toggleAtcText.hidden = true;
    },

    /**
     * Show the transcript after a playback failure, but leave Play in place — the
     * failure may be transient (blocked until the page has been interacted with), and
     * removing the control would make a recoverable problem look permanent.
     */
    revealAtcTranscript() {
      el.atcTranscript.hidden = false;
      el.toggleAtcText.setAttribute('aria-expanded', 'true');
      el.toggleAtcText.textContent = 'Hide transcript';
    },

    setAtcPlaying(playing) {
      el.playAtc.textContent = playing ? '■ Stop' : '▶ Play transmission';
    },

    /**
     * @param {import('./grading.js').Grade} grade
     * @param {{modelAnswer: string}} scenario
     * @param {boolean} revealAnswer
     */
    renderResults(grade, scenario, revealAnswer) {
      const fragment = document.createDocumentFragment();

      const heading = document.createElement('h2');
      heading.id = 'results-heading';
      heading.className = 'visually-hidden';
      heading.textContent = 'Result';
      fragment.append(heading);

      const score = document.createElement('p');
      score.className = 'score';
      const value = document.createElement('span');
      value.className = 'score-value';
      value.textContent = `${grade.score}/${grade.total}`;
      const note = document.createElement('span');
      note.className = 'score-note';
      note.textContent = grade.perfect
        ? 'Everything the call needed.'
        : 'Missing pieces are marked below.';
      score.append(value, note);
      fragment.append(score);

      const list = document.createElement('ul');
      list.className = 'element-list';
      for (const result of grade.results) {
        const item = document.createElement('li');
        item.className = 'element';
        item.dataset.matched = String(result.matched);

        const mark = document.createElement('span');
        mark.className = 'element-mark';
        mark.setAttribute('aria-hidden', 'true');
        mark.textContent = result.matched ? '✓' : '✗';

        const label = document.createElement('span');
        label.className = 'element-label';
        // The screen-reader text carries the state in words, since the glyph is hidden.
        label.textContent = `${result.matched ? 'Included' : 'Missing'} — ${result.label}`;

        item.append(mark, label);

        if (!result.matched) {
          const hint = document.createElement('span');
          hint.className = 'element-hint';
          hint.textContent = result.hint;
          item.append(hint);
        }
        list.append(item);
      }
      fragment.append(list);

      if (grade.advisories.length > 0) {
        const box = document.createElement('div');
        box.className = 'advisories';
        const title = document.createElement('h3');
        title.textContent = 'Phraseology — does not affect your score';
        const items = document.createElement('ul');
        for (const advisory of grade.advisories) {
          const item = document.createElement('li');
          item.textContent = advisory.note;
          items.append(item);
        }
        box.append(title, items);
        fragment.append(box);
      }

      if (revealAnswer || grade.perfect) {
        const box = document.createElement('div');
        box.className = 'model-answer';
        const title = document.createElement('h3');
        title.textContent = 'One way to say it';
        const text = document.createElement('p');
        text.textContent = scenario.modelAnswer;
        box.append(title, text);
        fragment.append(box);
      }

      el.results.className = `card results${grade.perfect ? ' perfect' : ''}`;
      el.results.replaceChildren(fragment);
      el.results.hidden = false;
    },

    /** Reveal the model answer without grading — for when a student is stuck. */
    renderModelAnswerOnly(scenario) {
      const box = document.createElement('div');
      box.className = 'model-answer';
      const title = document.createElement('h3');
      title.textContent = 'One way to say it';
      const text = document.createElement('p');
      text.textContent = scenario.modelAnswer;
      box.append(title, text);

      el.results.className = 'card results';
      el.results.replaceChildren(box);
      el.results.hidden = false;
    },

    focusResults() {
      el.results.focus();
    },

    renderProgress(progress, weakest) {
      const fragment = document.createDocumentFragment();

      if (progress.attempts === 0) {
        const empty = document.createElement('p');
        empty.className = 'empty';
        empty.textContent = 'No calls yet. Make one and this fills in.';
        fragment.append(empty);
        el.progressBody.replaceChildren(fragment);
        return;
      }

      const accuracy =
        progress.elementsTotal === 0
          ? 0
          : Math.round((progress.elementsMatched / progress.elementsTotal) * 100);

      const stats = [
        { value: String(progress.attempts), label: 'calls made' },
        { value: `${accuracy}%`, label: 'elements included' },
        { value: String(progress.perfectCalls), label: 'complete calls' },
        { value: String(progress.streak), label: 'current streak' },
        { value: String(progress.bestStreak), label: 'best streak' },
      ];

      const row = document.createElement('div');
      row.className = 'stat-row';
      for (const stat of stats) {
        const wrapper = document.createElement('div');
        wrapper.className = 'stat';
        const value = document.createElement('span');
        value.className = 'stat-value';
        value.textContent = stat.value;
        const label = document.createElement('span');
        label.className = 'stat-label';
        label.textContent = stat.label;
        wrapper.append(value, label);
        row.append(wrapper);
      }
      fragment.append(row);

      if (weakest.length > 0) {
        const box = document.createElement('div');
        box.className = 'weakest';
        const title = document.createElement('h3');
        title.textContent = 'What you keep dropping';
        const list = document.createElement('ul');
        for (const element of weakest) {
          const item = document.createElement('li');
          item.textContent = `${element.label} — missed ${element.missed} of ${element.seen}`;
          list.append(item);
        }
        box.append(title, list);
        fragment.append(box);
      }

      el.progressBody.replaceChildren(fragment);
    },

    /* ---------- speech-facing helpers ---------- */

    getAnswer: () => el.answer.value,

    setAnswer(text, { interim = false } = {}) {
      el.answer.value = text;
      el.answer.dataset.interim = String(interim);
    },

    focusAnswer: () => el.answer.focus(),

    setListening(listening) {
      el.mic.dataset.listening = String(listening);
      if (!listening) {
        el.micLabel.textContent = 'Hold to talk';
        return;
      }
      el.micLabel.textContent =
        micMode === 'toggle'
          ? 'Listening — press Enter to stop'
          : 'Listening — release to stop';
    },

    setSpeechStatus(text) {
      el.speechStatus.textContent = text;
    },

    disableMic(reason) {
      el.mic.disabled = true;
      el.mic.dataset.listening = 'false';
      el.micLabel.textContent = 'Mic unavailable';
      el.speechStatus.textContent = reason;
    },
  };
}
