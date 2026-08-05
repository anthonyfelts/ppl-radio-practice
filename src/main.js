/**
 * Application bootstrap.
 *
 * The only place that knows about all the other pieces. Data is fetched here and passed
 * down, which is what keeps the scenario and grading modules free of I/O and therefore
 * directly unit-testable.
 */

import { createRng } from './random.js';
import { gradeCall } from './grading.js';
import { CATEGORIES, pickScenario } from './scenarios/index.js';
import { createSpeech, unsupportedMessage } from './speech.js';
import { createStore, weakestElements } from './store.js';
import { createUi } from './ui.js';

const DATA_FILES = {
  airports: 'data/airports.json',
  aircraft: 'data/aircraft.json',
  phraseology: 'data/phraseology.json',
};

async function loadData() {
  const [airports, aircraft, phraseology] = await Promise.all(
    Object.values(DATA_FILES).map(async (path) => {
      const response = await fetch(path);
      if (!response.ok) throw new Error(`Could not load ${path} (${response.status})`);
      return response.json();
    }),
  );
  return {
    airports: airports.airports,
    aircraftTypes: aircraft.types,
    phraseology: phraseology.notes,
  };
}

function categoryLabel(id) {
  return CATEGORIES.find((category) => category.id === id)?.label ?? id;
}

async function start() {
  const data = await loadData();
  const store = createStore(window.localStorage);
  const speech = createSpeech();

  const state = {
    categories: CATEGORIES.map((category) => category.id),
    scenario: null,
    atcRate: 1,
    speaking: false,
  };

  const ui = createUi({
    onCategoriesChange(categories) {
      // An empty selection would leave nothing to draw from. Rather than erroring or
      // silently ignoring the click, treat "none" as "all" — the same thing the student
      // would get by re-checking every box.
      state.categories = categories.length > 0 ? categories : CATEGORIES.map((c) => c.id);
      nextScenario();
    },
    onNewScenario: () => nextScenario(),
    onSubmit: () => submit(),
    onReveal: () => reveal(),
    onPlayAtc: () => toggleAtc(),
    onRateChange(rate) {
      state.atcRate = rate;
    },
    onResetProgress() {
      store.reset();
      renderProgress();
    },
    onMicDown: () => startListening(),
    onMicUp: () => speech.stopListening(),
    onMicToggle() {
      if (speech.isListening()) speech.stopListening();
      else startListening();
    },
  });

  ui.renderCategories(CATEGORIES, state.categories);

  if (!speech.recognitionSupported) {
    ui.disableMic(unsupportedMessage());
  } else {
    ui.setSpeechStatus(
      'Hold the button and say your call, releasing when you are done — or tab to it and press Enter to start and stop.',
    );
  }

  function nextScenario() {
    speech.cancelSpeech();
    state.speaking = false;
    ui.setAtcPlaying(false);

    state.scenario = pickScenario(createRng(), {
      categories: state.categories,
      airports: data.airports,
      aircraftTypes: data.aircraftTypes,
    });

    ui.renderScenario(state.scenario, categoryLabel(state.scenario.category));

    // Without synthesis the transcript is the only way to receive the ATC instruction,
    // so it stops being an optional reveal and becomes the content itself.
    if (state.scenario.atcAudio && !speech.synthesisSupported) {
      ui.forceAtcTranscript();
    }
  }

  function toggleAtc() {
    if (!state.scenario?.atcAudio) return;
    if (state.speaking) {
      speech.cancelSpeech();
      state.speaking = false;
      ui.setAtcPlaying(false);
      return;
    }
    state.speaking = true;
    ui.setAtcPlaying(true);
    speech.speak(state.scenario.atcAudio, {
      rate: state.atcRate,
      onError(message) {
        // Silence is not an acceptable failure mode here — the transmission IS the
        // scenario. If it cannot be heard it has to be readable instead.
        ui.setSpeechStatus(message);
        ui.revealAtcTranscript();
      },
      onEnd() {
        state.speaking = false;
        ui.setAtcPlaying(false);
      },
    });
  }

  function startListening() {
    if (!speech.recognitionSupported || speech.isListening()) return;
    // Talking over the ATC playback would just feed it back into the mic.
    speech.cancelSpeech();
    state.speaking = false;
    ui.setAtcPlaying(false);

    ui.setListening(true);
    ui.setSpeechStatus('Listening…');
    ui.setAnswer('', { interim: true });

    speech.startListening({
      onInterim: (text) => ui.setAnswer(text, { interim: true }),
      onFinal: (text) => ui.setAnswer(text, { interim: false }),
      onError: (message) => ui.setSpeechStatus(message),
      onEnd() {
        ui.setListening(false);
        if (ui.getAnswer().trim()) {
          ui.setSpeechStatus('Got it. Grade the call, or key the mic again to retry.');
        }
      },
    });
  }

  function submit() {
    if (!state.scenario) return;
    const grade = gradeCall(ui.getAnswer(), state.scenario.elements, data.phraseology);
    ui.renderResults(grade, state.scenario, false);
    ui.focusResults();
    store.recordAttempt(state.scenario, grade);
    renderProgress();
  }

  function reveal() {
    if (!state.scenario) return;
    const answer = ui.getAnswer().trim();
    // Revealing after an attempt should keep the student's own result visible next to
    // the exemplar; revealing before one should not record a score they never tried for.
    if (answer) {
      const grade = gradeCall(answer, state.scenario.elements, data.phraseology);
      ui.renderResults(grade, state.scenario, true);
    } else {
      ui.renderModelAnswerOnly(state.scenario);
    }
    ui.focusResults();
  }

  function renderProgress() {
    const progress = store.read();
    ui.renderProgress(progress, weakestElements(progress));
  }

  renderProgress();
  nextScenario();
}

start().catch((error) => {
  // A failure here means the app never became usable, so it has to be visible on the
  // page rather than only in the console.
  const banner = document.createElement('p');
  banner.className = 'disclaimer';
  banner.textContent = `Could not start: ${error.message}. If you opened this file directly, serve it instead — run "npm run serve" and open http://localhost:8000.`;
  document.body.prepend(banner);
  console.error(error);
});
