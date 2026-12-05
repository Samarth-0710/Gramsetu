import { service, recordAudioWav } from './localVoice.js';
import { getGeminiApiKey, missingApiKeyMessage, transcribeAudioWithGemini } from './gemini.js';

export const LOCALES = {
  en: 'en-IN',
  kn: 'kn-IN',
  hi: 'hi-IN',
  te: 'te-IN',
};

export function concisePrompt(text = '') {
  return String(text || '')
    .replace(/\s*\([^)]*\)/g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s+([?.!,])/g, '$1')
    .trim();
}

export function normalizeLang(lang = 'en') {
  const short = String(lang).split('-')[0].toLowerCase();
  const safeShort = short in LOCALES ? short : 'en';
  return { short: safeShort, locale: LOCALES[safeShort] };
}

export function formatSpeechError(code, locale = 'en-IN') {
  const err = String(code || '').trim();
  switch (err) {
    case 'not-allowed':
    case 'NotAllowedError':
    case 'PermissionDeniedError':
      return 'Error · microphone off · Permission denied (not-allowed). Allow microphone access in browser site settings and retry.';
    case 'service-not-allowed':
      return 'Error · microphone off · Speech recognition service blocked (service-not-allowed). Check browser permissions or use Chrome/Edge.';
    case 'audio-capture':
    case 'NotFoundError':
    case 'DevicesNotFoundError':
    case 'NotReadableError':
    case 'TrackStartError':
      return `Error · microphone off · No working microphone or mic busy (${err}). Check your microphone and retry.`;
    case 'no-speech':
      return 'Microphone off · No speech detected (no-speech). Speak clearly or click Listen / Retry.';
    case 'network':
      return 'Error · microphone off · Speech recognition network error (network). Check internet or local speech setup.';
    case 'language-not-supported':
      return `Error · microphone off · ${locale} is not supported by this browser speech engine (language-not-supported).`;
    case 'aborted':
      return 'Microphone off · Listening stopped (aborted).';
    case 'missing-api':
      return `Error · microphone off · SpeechRecognition unsupported in this browser for ${locale} and Gemini API key missing.`;
    case 'no-media-devices':
      return 'Error · microphone off · Microphone API unavailable (requires HTTPS or localhost).';
    default:
      return `Error · microphone off · ${err || 'Speech recognition failed'}. Retry or type your answer.`;
  }
}

function within(promise, milliseconds, fallback) {
  let timer;
  return Promise.race([promise, new Promise(resolve => { timer = setTimeout(() => resolve(fallback), milliseconds); })])
    .finally(() => clearTimeout(timer));
}

export function createVoice(onStatus, onInterim = () => {}, onCaption = () => {}) {
  let recognition;
  let timer;
  let interimTimer;
  let generation = 0;
  let endSpeech;
  let activeUtterance;
  let controller = new AbortController();
  let micGranted = false;
  let micPromise = null;
  const routes = new Map();
  const speech = typeof window !== 'undefined' ? window.speechSynthesis : undefined;
  const API = typeof window !== 'undefined' ? (window.SpeechRecognition || window.webkitSpeechRecognition) : undefined;

  const stopListening = () => {
    clearTimeout(timer);
    clearTimeout(interimTimer);
    timer = undefined;
    interimTimer = undefined;
    const active = recognition;
    recognition = undefined;
    if (active) {
      try { active.abort(); } catch { /* ignore abort errors */ }
    }
  };

  const resetActive = ({ notifyOff = true } = {}) => {
    generation++;
    onCaption('', '');
    controller.abort();
    controller = new AbortController();
    endSpeech?.(false);
    activeUtterance = undefined;
    speech?.cancel();
    stopListening();
    if (notifyOff) onStatus('Microphone off');
  };

  const stop = () => resetActive({ notifyOff: true });

  async function requestMicAccess({ force = false, onlyIfNeeded = false } = {}) {
    if (typeof navigator === 'undefined') return true;
    if (onlyIfNeeded && micGranted) return true;
    if (onlyIfNeeded && API?.available && 'processLocally' in API.prototype) {
      // On-device SpeechRecognition (and test mocks) manages its own audio pipeline.
      return true;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      onStatus(formatSpeechError('no-media-devices'));
      return false;
    }
    if (!force && micGranted) return true;
    if (micPromise) return micPromise;

    micPromise = (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach(track => track.stop());
        micGranted = true;
        return true;
      } catch (error) {
        micGranted = false;
        const code = error?.name || error?.message || 'not-allowed';
        onStatus(formatSpeechError(code));
        return false;
      } finally {
        micPromise = null;
      }
    })();

    return micPromise;
  }

  const pickVoice = (short, locale, localOnly) => {
    const voices = speech?.getVoices?.() || [];
    const pool = localOnly ? voices.filter(v => v.localService) : voices;
    return pool.find(v => v.lang.toLowerCase() === locale.toLowerCase()) ||
      pool.find(v => v.lang.toLowerCase().startsWith(short));
  };

  const speakUtterance = async (text, locale, voice) => {
    const token = generation;
    if (speech?.speaking || speech?.pending) {
      speech.cancel();
      await new Promise(resolve => setTimeout(resolve, 35));
      if (token !== generation) return false;
    }
    return new Promise(resolve => {
      const utterance = new SpeechSynthesisUtterance(text);
      activeUtterance = utterance;
      utterance.lang = locale;
      utterance.rate = 1.15;
      if (voice) utterance.voice = voice;
      let timeout;
      const done = result => {
        clearTimeout(timeout);
        if (activeUtterance === utterance) activeUtterance = undefined;
        if (endSpeech === done) endSpeech = undefined;
        resolve(result);
      };
      const maxSpeakMs = Math.min(12000, Math.max(4000, text.length * 140));
      timeout = setTimeout(() => { speech?.cancel(); done(false); }, maxSpeakMs);
      endSpeech = done;
      utterance.onend = () => done(true);
      utterance.onerror = () => done(false);
      onStatus('Speaking · microphone off');
      speech.speak(utterance);
    });
  };

  const speak = async (text, lang) => {
    const { short, locale } = normalizeLang(lang);
    const localVoice = pickVoice(short, locale, true);
    if (localVoice) return speakUtterance(text, locale, localVoice);

    const anyVoice = pickVoice(short, locale, false);
    if (anyVoice) return speakUtterance(text, locale, anyVoice);

    const signal = controller.signal;
    try {
      const response = await service('speak', short, text, signal);
      const blob = await response.blob();
      if (signal.aborted) return false;
      return await new Promise(resolve => {
        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        const finish = ok => {
          audio.pause();
          URL.revokeObjectURL(url);
          signal.removeEventListener('abort', cancel);
          resolve(ok);
        };
        const cancel = () => finish(false);
        signal.addEventListener('abort', cancel, { once: true });
        audio.onended = () => finish(true);
        audio.onerror = cancel;
        onStatus('Speaking · microphone off');
        audio.play().catch(cancel);
      });
    } catch {
      return false;
    }
  };

  async function available(lang) {
    const { short, locale } = normalizeLang(lang);
    if (!API) return undefined;
    if (API.available && 'processLocally' in API.prototype) {
      const preferences = short === 'en' ? ['en-IN', 'en-US', 'en-GB'] : [locale];
      const states = await Promise.all(preferences.map(async candidate => {
        const options = { langs: [candidate], processLocally: true };
        const state = await within(API.available(options), 800, 'unavailable').catch(() => 'unavailable');
        return { locale: candidate, state };
      }));
      const ready = states.find(({ state }) => state === 'available');
      if (ready) return { locale: ready.locale, local: true };
    }
    return { locale, local: false };
  }

  function route(lang) {
    const { short } = normalizeLang(lang);
    if (!routes.has(short)) routes.set(short, available(short));
    return routes.get(short);
  }

  async function listen(lang, result, token = generation, onNoSpeech, { confirming = false, timeoutMs = 10000 } = {}) {
    const { short, locale } = normalizeLang(lang);
    if (token !== generation) return;

    const selected = await route(short);
    if (token !== generation) return;

    const listeningStatus = confirming
      ? `Waiting for confirmation · Listening (${locale}) · microphone on`
      : `Listening (${locale}) · microphone on`;

    if (!selected) {
      const apiKey = getGeminiApiKey();
      if (!apiKey) {
        const msg = `Error · microphone off · ${missingApiKeyMessage()}`;
        console.error('[GramSetu Voice]', msg);
        onStatus(msg);
        onNoSpeech?.('unsupported');
        return;
      }
      const hasMic = await requestMicAccess({ onlyIfNeeded: false });
      if (token !== generation) return;
      if (!hasMic) {
        onNoSpeech?.('error', 'not-allowed');
        return;
      }
      try {
        onStatus(`Recording (${locale}) · microphone on`);
        const { wavBase64, mimeType, end } = await recordAudioWav(controller.signal, statusText => {
          if (confirming && /Recording audio/i.test(statusText)) {
            onStatus(`Waiting for confirmation · Recording (${locale}) · microphone on`);
          } else {
            onStatus(statusText);
          }
        }, timeoutMs);
        if (generation !== token) return;
        onStatus('Recording & transcribing with Gemini...');
        const { transcript } = await transcribeAudioWithGemini({
          wavBase64,
          mimeType,
          sourceLang: locale,
          apiKey,
        });
        if (generation !== token) return;
        if (!transcript) {
          onStatus(formatSpeechError('no-speech', locale));
          onNoSpeech?.('no-speech');
          return;
        }
        onStatus(confirming ? `Heard: "${transcript}"` : `Heard: "${transcript}" · Normalizing...`);
        result(transcript);
        performance.measure('gramsetu:end-to-text', { start: end, end: performance.now() });
      } catch (error) {
        if (generation === token) {
          if (/No speech detected/i.test(error?.message || '')) {
            onStatus(formatSpeechError('no-speech', locale));
            onNoSpeech?.('no-speech');
            return;
          }
          const msg = error?.name === 'NotAllowedError' || error?.name === 'NotFoundError'
            ? formatSpeechError(error.name, locale)
            : `Error · microphone off · ${error.message}`;
          console.error('[GramSetu Voice]', error);
          onStatus(msg);
          onNoSpeech?.('error', error.message);
        }
      }
      return;
    }

    if (!selected.local) {
      const hasMic = await requestMicAccess({ onlyIfNeeded: true });
      if (token !== generation) return;
      if (!hasMic) {
        onNoSpeech?.('error', 'not-allowed');
        return;
      }
    }

    stopListening();
    if (token !== generation) return;
    if (speech?.speaking || speech?.pending) speech.cancel();

    let settled = false;
    let lastInterim = '';
    let rearmTimer;
    const noVoiceDeadline = Date.now() + timeoutMs;

    const cleanupAllTimers = () => {
      clearTimeout(rearmTimer);
      stopListening();
    };

    timer = setTimeout(() => {
      if (token !== generation || settled) return;
      settled = true;
      cleanupAllTimers();
      if (lastInterim) {
        onStatus(confirming ? `Heard: "${lastInterim}"` : `Heard: "${lastInterim}" · Normalizing...`);
        result(lastInterim);
        return;
      }
      onStatus('Microphone off · listening timed out');
      onNoSpeech?.('timeout');
    }, timeoutMs);

    const startSession = () => {
      if (token !== generation || settled) return;
      const session = new API();
      recognition = session;
      if (selected.local) session.processLocally = true;
      session.lang = selected.locale;
      session.continuous = false;
      session.interimResults = true;

      const scheduleSilenceFlush = () => {
        clearTimeout(interimTimer);
        interimTimer = setTimeout(() => {
          if (recognition !== session || settled) return;
          if (typeof session.stop === 'function') {
            try { session.stop(); return; } catch { /* fall through */ }
          }
          if (lastInterim) {
            settled = true;
            cleanupAllTimers();
            onStatus(confirming ? `Heard: "${lastInterim}"` : `Heard: "${lastInterim}" · Normalizing...`);
            result(lastInterim);
          }
        }, 550);
      };

      const continueOrTimeout = reason => {
        const remaining = noVoiceDeadline - Date.now();
        if (!lastInterim && remaining > 1200 && token === generation && !settled) {
          recognition = undefined;
          clearTimeout(rearmTimer);
          rearmTimer = setTimeout(() => { startSession(); }, 120);
          return;
        }
        settled = true;
        cleanupAllTimers();
        if (reason === 'no-speech') onStatus(formatSpeechError('no-speech', selected.locale));
        else onStatus('Microphone off · no answer received (try speaking closer or click Listen)');
        onNoSpeech?.(reason);
      };

      session.onstart = () => {
        if (recognition === session) onStatus(listeningStatus);
      };
      session.onresult = event => {
        if (recognition !== session) return;
        const results = Array.from(event.results || []);
        const item = results[results.length - 1];
        if (!item) return;
        const fullTranscript = results.map(r => r[0]?.transcript || '').join(' ').trim();
        const hasPendingInterim = results.some(r => r.isFinal === false);
        if (hasPendingInterim) {
          if (fullTranscript) {
            lastInterim = fullTranscript;
            onStatus(confirming
              ? `Waiting for confirmation (${selected.locale}): "${fullTranscript}"`
              : `Listening (${selected.locale}): "${fullTranscript}"`);
            onInterim(fullTranscript);
            scheduleSilenceFlush();
          }
          return;
        }
        settled = true;
        cleanupAllTimers();
        if (!fullTranscript) {
          onStatus(formatSpeechError('no-speech', selected.locale));
          onNoSpeech?.('no-speech');
          return;
        }
        onStatus(confirming ? `Heard: "${fullTranscript}"` : `Heard: "${fullTranscript}" · Normalizing...`);
        result(fullTranscript);
      };
      session.onerror = event => {
        if (recognition !== session) return;
        const errCode = event?.error || 'unknown';
        if (errCode === 'aborted') return;
        if (errCode === 'no-speech') {
          continueOrTimeout('no-speech');
          return;
        }
        settled = true;
        cleanupAllTimers();
        if (errCode === 'language-not-supported' || (selected.local && errCode === 'service-not-allowed')) {
          routes.set(short, Promise.resolve(undefined));
        }
        if (errCode === 'not-allowed') micGranted = false;
        onStatus(formatSpeechError(errCode, selected.locale));
        onNoSpeech?.('error', errCode);
      };
      session.onend = () => {
        if (recognition !== session) return;
        if (!settled) {
          if (lastInterim) {
            settled = true;
            cleanupAllTimers();
            onStatus(confirming ? `Heard: "${lastInterim}"` : `Heard: "${lastInterim}" · Normalizing...`);
            result(lastInterim);
            return;
          }
          continueOrTimeout('empty');
        }
      };

      try {
        session.start();
      } catch (error) {
        settled = true;
        cleanupAllTimers();
        const code = error?.name === 'NotAllowedError' ? 'not-allowed' : (error?.message || 'start-failed');
        onStatus(formatSpeechError(code, selected.locale));
        onNoSpeech?.('start-failed', code);
      }
    };

    startSession();
  }

  return {
    stop,
    isSupported: () => Boolean(API),
    requestMicAccess,
    async setup(lang) {
      resetActive({ notifyOff: false });
      const { short, locale } = normalizeLang(lang);
      const token = generation;
      onStatus('Requesting microphone access…');
      const hasMic = await requestMicAccess({ force: true });
      if (token !== generation || !hasMic) return false;

      onStatus('Checking speech engine… · microphone off');
      routes.delete(short);
      const selected = await route(short);
      if (token !== generation) return false;

      if (!selected) {
        const apiKey = getGeminiApiKey();
        if (!apiKey) {
          const msg = `Error · microphone off · ${API ? 'Browser SpeechRecognition unsupported for ' + locale + ' and ' : ''}${missingApiKeyMessage()}`;
          onStatus(msg);
          return false;
        }
        onStatus(`Microphone & Gemini audio API ready (${locale}) · microphone off`);
        return true;
      }
      if (token === generation) {
        const keyNote = getGeminiApiKey() ? 'Gemini normalization ready' : 'VITE_GEMINI_API_KEY missing (required for Gemini cleanup)';
        onStatus(`Microphone & browser speech ready (${selected.locale}) · ${keyNote} · microphone off`);
      }
      return true;
    },
    async prompt(parts, listenLanguage, result, options = {}) {
      resetActive({ notifyOff: false });
      const token = generation;
      const { continueOnTtsFailure = false, onNoSpeech, confirming = false, timeoutMs = 10000 } = options;
      for (const [text, lang, caption = text] of parts) {
        if (token !== generation) return;
        onCaption(caption, lang);
        const audible = await speak(text, lang);
        if (!audible && token === generation) {
          if (!continueOnTtsFailure) {
            onStatus('Error · click Repeat or Ask language aloud to enable playback. Check your speakers.');
            return;
          }
        }
      }
      if (token !== generation) return;
      if (listenLanguage) await listen(listenLanguage, result, token, onNoSpeech, { confirming, timeoutMs });
      else if (parts.length) onStatus('Microphone off · choose or type an answer');
    },
    listen(lang, result, onNoSpeech, options = {}) {
      resetActive({ notifyOff: false });
      return listen(lang, result, generation, onNoSpeech, options);
    },
  };
}
