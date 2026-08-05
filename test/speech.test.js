import { describe, it, expect, beforeEach } from 'vitest';
import { createSpeech } from '../src/speech.js';

/**
 * A stand-in for the browser's SpeechRecognition, driven by hand.
 *
 * It models the one behaviour that matters here: the browser owns the end of a session
 * and will finish one whenever it decides the speaker has paused, regardless of whether
 * the student is still holding the button.
 */
class FakeRecognition {
  static instances = [];

  constructor() {
    this.started = false;
    FakeRecognition.instances.push(this);
  }

  start() {
    this.started = true;
  }

  stop() {
    this.finishSession();
  }

  /* ---------- driven by the tests ---------- */

  /** @param {Array<[string, boolean]>} entries `[transcript, isFinal]` pairs. */
  deliver(entries) {
    const results = entries.map(([transcript, isFinal]) => ({
      0: { transcript },
      isFinal,
    }));
    this.onresult({ resultIndex: 0, results });
  }

  fail(code) {
    this.onerror({ error: code });
  }

  finishSession() {
    this.onend();
  }
}

/** The last recognition object the module built — the session currently running. */
const current = () => FakeRecognition.instances.at(-1);

function speechWithFakeMic() {
  const events = { interim: [], final: [], errors: [], ends: 0 };
  const speech = createSpeech({ SpeechRecognition: FakeRecognition });
  const listen = () =>
    speech.startListening({
      onInterim: (text) => events.interim.push(text),
      onFinal: (text) => events.final.push(text),
      onError: (message) => events.errors.push(message),
      onEnd: () => {
        events.ends += 1;
      },
    });
  return { speech, events, listen };
}

beforeEach(() => {
  FakeRecognition.instances = [];
});

describe('push-to-talk recognition', () => {
  it('asks the browser not to end the session at the first pause', () => {
    const { listen } = speechWithFakeMic();
    listen();

    // The root of the cut-off bug: with this off, the browser's endpointer decides the
    // call is over as soon as the student draws breath.
    expect(current().continuous).toBe(true);
  });

  it('keeps listening through the pauses inside a single call', () => {
    const { speech, events, listen } = speechWithFakeMic();
    listen();

    current().deliver([['Cessna one two three four five', true]]);
    // The browser hears the pause after the callsign and ends the session on its own.
    // The student is still mid-transmission, so this must not end the press.
    current().finishSession();

    expect(FakeRecognition.instances).toHaveLength(2);
    expect(speech.isListening()).toBe(true);
    expect(events.final).toEqual([]);

    current().deliver([['ten miles south inbound landing', true]]);
    speech.stopListening();

    expect(events.final).toEqual([
      'Cessna one two three four five ten miles south inbound landing',
    ]);
    expect(events.ends).toBe(1);
  });

  it('stops for good once the student lets go', () => {
    const { speech, events, listen } = speechWithFakeMic();
    listen();

    current().deliver([['Cessna one two three four five', true]]);
    speech.stopListening();

    expect(FakeRecognition.instances).toHaveLength(1);
    expect(speech.isListening()).toBe(false);
    expect(events.final).toEqual(['Cessna one two three four five']);
  });

  it('counts a revised result once rather than twice', () => {
    const { speech, events, listen } = speechWithFakeMic();
    listen();

    // Chrome re-reports settled results alongside new ones; appending each event's
    // contents would double the words already delivered.
    current().deliver([['Cessna one two three', true]]);
    current().deliver([
      ['Cessna one two three', true],
      ['four five', true],
    ]);
    speech.stopListening();

    expect(events.final).toEqual(['Cessna one two three four five']);
  });

  it('shows the words heard so far while the student is still speaking', () => {
    const { speech, events, listen } = speechWithFakeMic();
    listen();

    current().deliver([['Cessna one two three four five', true]]);
    current().finishSession();
    current().deliver([['ten miles', false]]);

    expect(events.interim.at(-1)).toBe('Cessna one two three four five ten miles');
    speech.stopListening();
  });

  it('treats a silent stretch mid-call as a pause, not a failure', () => {
    const { speech, events, listen } = speechWithFakeMic();
    listen();

    current().deliver([['Cessna one two three four five', true]]);
    current().fail('no-speech');
    current().finishSession();
    current().deliver([['ten miles south', true]]);
    speech.stopListening();

    expect(events.errors).toEqual([]);
    expect(events.final).toEqual(['Cessna one two three four five ten miles south']);
  });

  it('says so when the whole press heard nothing', () => {
    const { speech, events, listen } = speechWithFakeMic();
    listen();

    current().fail('no-speech');
    speech.stopListening();

    expect(events.errors).toEqual([expect.stringContaining("Didn't catch anything")]);
    expect(events.final).toEqual([]);
  });

  it('reports a blocked microphone once instead of restarting forever', () => {
    const { speech, events, listen } = speechWithFakeMic();
    listen();

    current().fail('not-allowed');
    current().finishSession();

    expect(FakeRecognition.instances).toHaveLength(1);
    expect(speech.isListening()).toBe(false);
    expect(events.errors).toEqual([
      expect.stringContaining('Microphone access was blocked'),
    ]);
    expect(events.ends).toBe(1);
  });

  it('ignores a second press while one is already running', () => {
    const { events, listen } = speechWithFakeMic();
    listen();
    listen();

    expect(FakeRecognition.instances).toHaveLength(1);
    expect(events.ends).toBe(0);
  });
});
