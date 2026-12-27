/**
 * Optional voice practice for mock interviews (11.11), browser-native only.
 *
 * Speech synthesis reads the question aloud and speech recognition can
 * dictate into the answer box when the browser offers them. Nothing here
 * uploads, stores or sends audio or transcripts to CareerScope: dictation text
 * lands in the same local answer state typing uses (the browser's own
 * speech service may process recognition under its privacy terms, which
 * the UI states), and there is no
 * provider or model call. When a capability is missing the caller shows
 * an honest unavailable state and typing always works.
 *
 * The pure helpers below take a plain capability bag so they can be unit
 * tested without a browser; the component passes `window` in.
 */

export interface VoiceCapabilities {
  /** True when the browser can read text aloud. */
  canSpeak: boolean;
  /** True when the browser can dictate speech to text. */
  canDictate: boolean;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

export interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: SpeechRecognitionResultEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

export interface SpeechRecognitionResultEventLike {
  resultIndex: number;
  results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
}

interface VoiceWindowLike {
  speechSynthesis?: { speak: unknown; cancel: unknown } | null;
  SpeechRecognition?: unknown;
  webkitSpeechRecognition?: unknown;
}

/** Detects browser voice support without touching any device or permission. */
export function voiceCapabilities(win: VoiceWindowLike | undefined | null): VoiceCapabilities {
  const synthesis = win?.speechSynthesis;
  return {
    canSpeak:
      !!synthesis &&
      typeof synthesis.speak === 'function' &&
      typeof synthesis.cancel === 'function',
    canDictate:
      typeof win?.SpeechRecognition === 'function' ||
      typeof win?.webkitSpeechRecognition === 'function',
  };
}

/** The recognition constructor the browser offers, standard name first. */
export function speechRecognitionConstructor(
  win: VoiceWindowLike | undefined | null,
): SpeechRecognitionConstructor | null {
  if (typeof win?.SpeechRecognition === 'function')
    return win.SpeechRecognition as SpeechRecognitionConstructor;
  if (typeof win?.webkitSpeechRecognition === 'function')
    return win.webkitSpeechRecognition as SpeechRecognitionConstructor;
  return null;
}

/** Interface locale to the language tag voice features should use. */
export function voiceLanguage(locale: string): string {
  if (locale === 'te') return 'te-IN';
  if (locale === 'hi') return 'hi-IN';
  return 'en-IN';
}

export type VoiceActivity = 'idle' | 'speaking' | 'listening';

/**
 * One voice activity at a time per question: starting to speak stops
 * listening and the other way round, and stop always returns to idle.
 * Pure so the transitions are testable without a browser.
 */
export function nextVoiceActivity(
  current: VoiceActivity,
  action: 'speak' | 'dictate' | 'stop',
): VoiceActivity {
  if (action === 'stop') return 'idle';
  if (action === 'speak') return current === 'speaking' ? 'idle' : 'speaking';
  return current === 'listening' ? 'idle' : 'listening';
}

/**
 * Joins final dictation segments onto the typed answer. Interim results
 * are ignored so half-heard words never land in the answer, and the
 * result is capped at the answer box limit.
 */
export function appendDictation(
  current: string,
  event: SpeechRecognitionResultEventLike,
  maxLength = 5000,
): string {
  // Final segments are separate utterances: join them with a space so
  // 'first part' + 'second part' never lands as 'first partsecond part'
  // when a segment carries no leading space of its own.
  const segments: string[] = [];
  const start = Math.max(0, Math.min(event.resultIndex, event.results.length));
  for (let index = start; index < event.results.length; index += 1) {
    const result = event.results[index];
    if (result?.isFinal) {
      const segment = (result[0]?.transcript ?? '').trim();
      if (segment) segments.push(segment);
    }
  }
  const text = segments.join(' ');
  if (!text) return current;
  const joined = current.trim() ? `${current.trimEnd()} ${text}` : text;
  const cap = Number.isFinite(maxLength) ? Math.max(0, maxLength) : 5000;
  return joined.slice(0, cap);
}
