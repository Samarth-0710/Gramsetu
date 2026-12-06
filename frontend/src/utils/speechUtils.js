const LANG_STORAGE_KEY = 'gramsetu_lang';

export function getSavedLanguage() {
  if (typeof window === 'undefined') return 'en-IN';
  const stored = window.sessionStorage?.getItem(LANG_STORAGE_KEY);
  return stored || 'en-IN';
}

export function setSavedLanguage(lang) {
  if (typeof window === 'undefined') return;
  window.sessionStorage?.setItem(LANG_STORAGE_KEY, lang);
}

export function findVoiceForLocale(locale) {
  if (typeof window === 'undefined' || !window.speechSynthesis?.getVoices) return null;
  const voices = window.speechSynthesis.getVoices() || [];
  const lower = String(locale || 'en-IN').toLowerCase();
  const short = lower.split('-')[0];
  // Strictly match exact locale or same language prefix; never fall back to English for non-English locales.
  return (
    voices.find(v => v.lang.toLowerCase() === lower) ||
    voices.find(v => v.lang.toLowerCase().startsWith(`${short}-`) || v.lang.toLowerCase() === short) ||
    null
  );
}

export function speakLocalized(text, locale) {
  if (typeof window === 'undefined' || !window.speechSynthesis) {
    return Promise.resolve({ spoken: false, reason: 'tts_unsupported', text });
  }
  const speech = window.speechSynthesis;
  const matchedVoice = findVoiceForLocale(locale);
  const short = String(locale || 'en-IN').split('-')[0].toLowerCase();

  // Never silently fall back to English audio when a non-English TTS voice is unavailable
  if (short !== 'en' && !matchedVoice) {
    return Promise.resolve({ spoken: false, reason: 'voice_unavailable', text });
  }

  return new Promise(resolve => {
    try {
      if (speech.speaking || speech.pending) speech.cancel();
    } catch {
      // ignore cancel errors
    }
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = locale;
    utterance.rate = 1.05;
    if (matchedVoice) utterance.voice = matchedVoice;
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve({ spoken: false, reason: 'timeout', text });
      }
    }, 8000);
    utterance.onend = () => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve({ spoken: true, text });
      }
    };
    utterance.onerror = () => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve({ spoken: false, reason: 'tts_error', text });
      }
    };
    speech.speak(utterance);
  });
}

export function startRecognitionOnce({ locale, onInterim, onResult, onError, onEnd }) {
  const API =
    typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null;
  if (!API) {
    onError?.('SpeechRecognition unavailable in this browser.');
    onEnd?.();
    return () => {};
  }

  const rec = new API();
  rec.lang = locale;
  rec.continuous = false;
  rec.interimResults = true;
  let closed = false;

  rec.onresult = event => {
    const items = Array.from(event.results || []);
    const transcript = items.map(r => r[0]?.transcript || '').join(' ').trim();
    const isInterim = items.some(r => !r.isFinal);
    if (isInterim) {
      onInterim?.(transcript);
    } else if (transcript) {
      onResult?.(transcript);
    }
  };

  rec.onerror = event => {
    if (event?.error === 'aborted') return;
    onError?.(event?.error || 'speech_error');
  };

  rec.onend = () => {
    if (!closed) {
      closed = true;
      onEnd?.();
    }
  };

  try {
    rec.start();
  } catch (err) {
    onError?.(err?.message || 'start_failed');
    onEnd?.();
  }

  return () => {
    closed = true;
    try {
      rec.abort();
    } catch {
      // ignore abort errors
    }
  };
}
