/**
 * Web Speech API wrappers — microphone in, ATC voice out.
 *
 * Browser support for both halves is uneven and always has been: Chrome implements
 * recognition well, Safari partially, Firefox not at all. So this module reports what it
 * can do rather than assuming, and the app is built so the typed path is complete on its
 * own. Speech is an enhancement over a working product, never a prerequisite for one.
 *
 * A note on privacy that belongs next to the code rather than buried in a README: in
 * Chrome, speech recognition is not local. Audio is sent to Google's servers for
 * transcription. Nothing else in this app touches the network, so it is worth saying out
 * loud — and it is why the mic is opt-in on every attempt rather than always-on.
 */

/** Human-readable explanations for the error codes the recognition API produces. */
const RECOGNITION_ERRORS = {
  'not-allowed':
    'Microphone access was blocked. Allow it in your browser settings, or type the call instead.',
  'service-not-allowed':
    'The browser blocked the speech service. Type the call instead, or try Chrome.',
  'audio-capture': 'No microphone found. Plug one in, or type the call instead.',
  'no-speech': "Didn't catch anything — speak while the mic is live.",
  network:
    'Speech recognition needs a network connection in this browser. Typing works offline.',
};

/**
 * Explanations for synthesis failures.
 *
 * These matter more than they look. When synthesis fails the page is simply silent, and
 * silence is indistinguishable from "the transmission had no sound in it" — a student
 * would reasonably conclude the app is broken, or worse, that they missed something.
 * Every failure path here has to end in words on the screen.
 */
const SYNTHESIS_ERRORS = {
  'not-allowed':
    'Your browser blocked the audio. Showing the transcript instead — click Play again after interacting with the page to try the voice.',
  'audio-busy': 'The audio device is busy. Showing the transcript instead.',
  'synthesis-unavailable':
    'No speech voices are available in this browser. Showing the transcript instead.',
  'synthesis-failed': 'The voice failed to start. Showing the transcript instead.',
  'language-unavailable':
    'No English voice is installed. Showing the transcript instead.',
  unsupported:
    'This browser cannot speak the transmission. Showing the transcript instead.',
  default: 'Could not play the transmission. Showing the transcript instead.',
};

/** Joins transcript fragments into one spaced string, whatever padding they arrived with. */
function joinWords(...parts) {
  return parts
    .map((part) => part.trim())
    .filter(Boolean)
    .join(' ');
}

/**
 * A held button that never produced a session end is a bug somewhere below us; stop
 * restarting eventually rather than keying the mic forever.
 */
const MAX_PRESS_MS = 120_000;

/**
 * @param {object} [scope] Where the Web Speech globals live. Defaults to the real ones;
 *   tests pass a fake, which is the only reason this module is testable at all.
 */
export function createSpeech(scope = globalThis) {
  const Recognition = scope.SpeechRecognition ?? scope.webkitSpeechRecognition;
  const synthesis = scope.speechSynthesis;

  const recognitionSupported = typeof Recognition === 'function';
  const synthesisSupported =
    typeof synthesis !== 'undefined' &&
    typeof scope.SpeechSynthesisUtterance === 'function';

  let recognition = null;
  /** A recognition session is running right now. */
  let listening = false;
  /** The student still has the button down. Sessions restart until they let go. */
  let holding = false;
  /** Set while we are deliberately stopping, so the abort doesn't surface as an error. */
  let stoppingDeliberately = false;

  /**
   * One press can span several recognition sessions, so the transcript is assembled in
   * two pieces: what earlier sessions in this press settled, and what the running one has
   * settled so far. Splitting them is what lets a session be replaced without losing the
   * words spoken before it.
   */
  let settledText = '';
  let sessionText = '';
  let sawNoSpeech = false;
  let pressStartedAt = 0;

  /**
   * Begin listening. Returns immediately; results arrive through the callbacks.
   *
   * @param {object} callbacks
   * @param {(text: string) => void} callbacks.onInterim Partial transcript, updated live.
   * @param {(text: string) => void} callbacks.onFinal Settled transcript.
   * @param {(message: string) => void} callbacks.onError Already human-readable.
   * @param {() => void} callbacks.onEnd Always fires, success or failure.
   */
  function startListening({ onInterim, onFinal, onError, onEnd }) {
    if (!recognitionSupported || listening || holding) return;

    holding = true;
    stoppingDeliberately = false;
    settledText = '';
    sessionText = '';
    sawNoSpeech = false;
    pressStartedAt = Date.now();

    /** The press is over: deliver whatever the whole of it heard, once. */
    function finish() {
      holding = false;
      stoppingDeliberately = false;
      const text = settledText.trim();
      if (text) onFinal(text);
      // A press that heard nothing at all is worth saying so; one that ran into a silent
      // stretch on the way to a good transcript is not.
      else if (sawNoSpeech) onError(RECOGNITION_ERRORS['no-speech']);
      onEnd();
    }

    function beginSession() {
      recognition = new Recognition();
      recognition.lang = 'en-US';
      // Kept running until the student releases the button. With `continuous` off, the
      // browser's own endpointer ends the session at the first pause — and a radio call
      // is mostly pauses, so everything after "Cessna one two three four five…" was
      // simply never heard.
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;

      recognition.onresult = (event) => {
        // Rebuilt from index 0 rather than appended from event.resultIndex: a session may
        // revise a result it already delivered, and appending would then say it twice.
        let finals = '';
        let interim = '';
        for (let i = 0; i < event.results.length; i += 1) {
          const result = event.results[i];
          if (result.isFinal) finals = joinWords(finals, result[0].transcript);
          else interim = joinWords(interim, result[0].transcript);
        }
        sessionText = finals;
        onInterim(joinWords(settledText, finals, interim));
      };

      recognition.onerror = (event) => {
        // 'aborted' is what we get from our own stop() call; it isn't a failure.
        if (event.error === 'aborted' && stoppingDeliberately) return;
        if (event.error === 'no-speech') {
          // Mid-call silence. Remember it in case the press produces nothing, but let the
          // restart below carry on — the student has not finished talking.
          sawNoSpeech = true;
          return;
        }
        // Anything else is real. Clearing `holding` stops the restart, so a microphone the
        // browser will never grant reports once instead of looping.
        holding = false;
        onError(
          RECOGNITION_ERRORS[event.error] ??
            `Speech recognition failed (${event.error}). Typing the call works too.`,
        );
      };

      recognition.onend = () => {
        listening = false;
        recognition = null;
        settledText = joinWords(settledText, sessionText);
        sessionText = '';

        // The session ended but the student did not: push-to-talk means they decide when
        // the call is over, not the endpointer. Pick straight back up.
        if (
          holding &&
          !stoppingDeliberately &&
          Date.now() - pressStartedAt < MAX_PRESS_MS
        ) {
          beginSession();
          return;
        }
        finish();
      };

      try {
        recognition.start();
        listening = true;
      } catch (error) {
        // start() throws if called while already running — recoverable, and not worth
        // surfacing as a failure to the student.
        listening = false;
        recognition = null;
        holding = false;
        onError(`Could not start the microphone (${error.name}). Type the call instead.`);
        onEnd();
      }
    }

    beginSession();
  }

  function stopListening() {
    if (!holding && !listening) return;
    // Cleared before stop() so the restart in onend knows this end was ours.
    holding = false;
    stoppingDeliberately = true;
    if (!recognition) return;
    try {
      recognition.stop();
    } catch {
      // Already stopped; onend will still fire.
    }
  }

  /**
   * Speak a line of ATC audio.
   *
   * @param {string} text Must already be in spoken form ("one seven left", not "17L").
   * @param {object} [options]
   * @param {number} [options.rate] 1 is the browser default; ATC is faster than that.
   * @param {() => void} [options.onEnd]
   * @param {(message: string) => void} [options.onError]
   */
  function speak(text, { rate = 1, onEnd, onError } = {}) {
    if (!synthesisSupported || !text) {
      onError?.(SYNTHESIS_ERRORS.unsupported);
      onEnd?.();
      return;
    }
    synthesis.cancel();
    const utterance = new scope.SpeechSynthesisUtterance(text);
    utterance.rate = rate;
    utterance.pitch = 1;
    utterance.lang = 'en-US';
    utterance.onend = () => onEnd?.();
    utterance.onerror = (event) => {
      // 'canceled' and 'interrupted' are what our own cancel() produces — when the
      // student starts a new scenario or keys the mic. Reporting those as failures
      // would cry wolf on the one message that needs to be believed.
      if (event.error !== 'canceled' && event.error !== 'interrupted') {
        onError?.(SYNTHESIS_ERRORS[event.error] ?? SYNTHESIS_ERRORS.default);
      }
      onEnd?.();
    };
    synthesis.speak(utterance);
  }

  function cancelSpeech() {
    if (synthesisSupported) synthesis.cancel();
  }

  return {
    recognitionSupported,
    synthesisSupported,
    // True between sessions as well as during them, so a restart is never mistaken for
    // the mic being free.
    isListening: () => listening || holding,
    startListening,
    stopListening,
    speak,
    cancelSpeech,
  };
}

/**
 * Why the mic is unavailable, phrased for a student rather than a developer.
 * Exported separately so the message can be shown before any attempt to use it.
 */
export function unsupportedMessage() {
  const isFirefox = navigator.userAgent.includes('Firefox');
  if (isFirefox) {
    return 'Firefox does not support in-browser speech recognition. Type your call, or use Chrome to practise saying it out loud.';
  }
  return 'This browser does not support in-browser speech recognition. Type your call, or try Chrome.';
}
