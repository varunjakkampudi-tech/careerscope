import assert from 'node:assert/strict';
import test from 'node:test';
import {
  appendDictation,
  nextVoiceActivity,
  speechRecognitionConstructor,
  voiceCapabilities,
  voiceLanguage,
} from './voice-practice';

test('voice capability detection is honest when the browser offers nothing (11.11)', () => {
  assert.deepEqual(voiceCapabilities(undefined), { canSpeak: false, canDictate: false });
  assert.deepEqual(voiceCapabilities(null), { canSpeak: false, canDictate: false });
  assert.deepEqual(voiceCapabilities({}), { canSpeak: false, canDictate: false });
  assert.deepEqual(voiceCapabilities({ speechSynthesis: { speak: 'no', cancel: () => {} } }), {
    canSpeak: false,
    canDictate: false,
  });
  assert.equal(speechRecognitionConstructor({}), null);
});

test('voice capability detection accepts standard and prefixed recognition (11.11)', () => {
  class Standard {}
  class Prefixed {}
  const synthesis = { speak: () => {}, cancel: () => {} };
  assert.deepEqual(voiceCapabilities({ speechSynthesis: synthesis, SpeechRecognition: Standard }), {
    canSpeak: true,
    canDictate: true,
  });
  assert.deepEqual(
    voiceCapabilities({ speechSynthesis: synthesis, webkitSpeechRecognition: Prefixed }),
    { canSpeak: true, canDictate: true },
  );
  assert.equal(
    speechRecognitionConstructor({
      SpeechRecognition: Standard,
      webkitSpeechRecognition: Prefixed,
    }),
    Standard,
  );
  assert.equal(speechRecognitionConstructor({ webkitSpeechRecognition: Prefixed }), Prefixed);
});

test('voice language follows the interface locale (11.11)', () => {
  assert.equal(voiceLanguage('en'), 'en-IN');
  assert.equal(voiceLanguage('te'), 'te-IN');
  assert.equal(voiceLanguage('hi'), 'hi-IN');
  assert.equal(voiceLanguage('anything-else'), 'en-IN');
});

test('only one voice activity runs at a time and stop returns to idle (11.11)', () => {
  assert.equal(nextVoiceActivity('idle', 'speak'), 'speaking');
  assert.equal(nextVoiceActivity('speaking', 'speak'), 'idle');
  assert.equal(nextVoiceActivity('speaking', 'dictate'), 'listening');
  assert.equal(nextVoiceActivity('listening', 'speak'), 'speaking');
  assert.equal(nextVoiceActivity('listening', 'dictate'), 'idle');
  assert.equal(nextVoiceActivity('speaking', 'stop'), 'idle');
  assert.equal(nextVoiceActivity('listening', 'stop'), 'idle');
  assert.equal(nextVoiceActivity('idle', 'stop'), 'idle');
});

test('dictation appends final segments only, capped at the answer limit (11.11)', () => {
  const event = {
    resultIndex: 1,
    results: [
      { isFinal: true, 0: { transcript: 'already counted' } },
      { isFinal: false, 0: { transcript: 'half heard' } },
      { isFinal: true, 0: { transcript: ' final words ' } },
    ],
  };
  assert.equal(appendDictation('Typed start.', event), 'Typed start. final words');
  assert.equal(appendDictation('', event), 'final words');
  assert.equal(
    appendDictation('Keep me', {
      resultIndex: 0,
      results: [{ isFinal: false, 0: { transcript: 'x' } }],
    }),
    'Keep me',
  );
  assert.equal(appendDictation('abcd', event, 6), 'abcd f');
});

test('dictation joins separate final segments with a space (11.11)', () => {
  const event = {
    resultIndex: 0,
    results: [
      { isFinal: true, 0: { transcript: 'first part' } },
      { isFinal: true, 0: { transcript: 'second part' } },
    ],
  };
  assert.equal(appendDictation('', event), 'first part second part');
  assert.equal(appendDictation('Typed.', event), 'Typed. first part second part');
  // A nonsensical cap never truncates from the end or throws.
  assert.equal(appendDictation('Typed.', event, -1), '');
  assert.equal(appendDictation('', { resultIndex: 99, results: event.results }), '');
});
