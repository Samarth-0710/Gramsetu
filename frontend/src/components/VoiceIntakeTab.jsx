import React, { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Sparkles, Volume2 } from 'lucide-react';
import { SAMPLE_FAMILY_PROMPTS } from '../utils/offlineMatcher.js';

const VOICE_LANGS = [
  { code: 'en-IN', label: 'English' },
  { code: 'kn-IN', label: 'ಕನ್ನಡ (Kannada)' },
  { code: 'hi-IN', label: 'हिन्दी (Hindi)' },
];

export default function VoiceIntakeTab({
  transcript,
  onTranscriptChange,
  language,
  onLanguageChange,
  onDiscover,
  discovering,
}) {
  const [listening, setListening] = useState(false);
  const [interimText, setInterimText] = useState('');
  const [voiceError, setVoiceError] = useState('');
  const recognitionRef = useRef(null);
  const transcriptRef = useRef(transcript);

  useEffect(() => {
    transcriptRef.current = transcript;
  }, [transcript]);

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.abort();
      } catch {
        // ignore cleanup errors
      }
    };
  }, []);

  const SpeechRecognitionAPI =
    typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null;

  function toggleListening() {
    setVoiceError('');
    if (listening && recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore stop errors
      }
      setListening(false);
      setInterimText('');
      return;
    }

    if (!SpeechRecognitionAPI) {
      setVoiceError('Browser live microphone recognition requires Chrome/Edge. You can type or tap a 1-tap sample below.');
      return;
    }

    const recognition = new SpeechRecognitionAPI();
    recognition.lang = language;
    recognition.continuous = true;
    recognition.interimResults = true;
    recognitionRef.current = recognition;

    recognition.onstart = () => {
      setListening(true);
    };

    recognition.onresult = event => {
      let finals = '';
      let interims = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const chunk = event.results[i]?.[0]?.transcript || '';
        if (event.results[i].isFinal) {
          finals += `${chunk} `;
        } else {
          interims += `${chunk} `;
        }
      }
      if (finals.trim()) {
        const base = transcriptRef.current.trim();
        const combined = base ? `${base} ${finals.trim()}` : finals.trim();
        onTranscriptChange(combined);
      }
      setInterimText(interims.trim());
    };

    recognition.onerror = event => {
      const code = event?.error || 'unknown';
      if (code === 'aborted') return;
      if (code === 'not-allowed') {
        setVoiceError('Microphone access was blocked. Allow mic permission in Chrome or use a sample prompt below.');
      } else if (code !== 'no-speech') {
        setVoiceError(`Voice capture error (${code}). You can also edit the box directly.`);
      }
      setListening(false);
      setInterimText('');
    };

    recognition.onend = () => {
      setListening(false);
      setInterimText('');
      recognitionRef.current = null;
    };

    try {
      recognition.start();
    } catch (err) {
      setVoiceError(err?.message || 'Unable to start microphone.');
      setListening(false);
    }
  }

  return (
    <div className="gs-tab-stack gs-first-page-animate">
      <section className="gs-card gs-card-hero gs-hero-animate">
        <div className="gs-hero-head">
          <h2>Speak About Your Family</h2>
          <p className="gs-muted">
            Describe family members, ages, occupation, landholding, or income in your own voice.
          </p>
        </div>

        <div className="gs-lang-row" role="group" aria-label="Voice input language">
          {VOICE_LANGS.map(item => (
            <button
              key={item.code}
              type="button"
              className={`gs-chip-btn ${language === item.code ? 'active' : ''}`}
              onClick={() => onLanguageChange(item.code)}
            >
              <Volume2 size={15} />
              <span>{item.label}</span>
            </button>
          ))}
        </div>

        <div className="gs-mic-stage">
          <div className={`gs-mic-orb-wrap ${listening ? 'listening' : ''}`}>
            <span className="gs-mic-ring ring-1" aria-hidden="true" />
            <span className="gs-mic-ring ring-2" aria-hidden="true" />
            <button
              type="button"
              className={`gs-mic-circle ${listening ? 'listening' : ''}`}
              onClick={toggleListening}
              aria-pressed={listening}
            >
              {listening ? <MicOff size={36} /> : <Mic size={36} />}
            </button>
          </div>
          <p className="gs-mic-caption">
            {listening ? `Listening (${language})… Tap to Stop` : 'Tap Microphone to Speak'}
          </p>
          {interimText && (
            <div className="gs-interim-pill" aria-live="polite">
              Hearing live: “{interimText}”
            </div>
          )}
          {voiceError && (
            <div className="gs-banner-amber" role="alert">
              {voiceError}
            </div>
          )}
        </div>

        <div className="gs-field-group">
          <label htmlFor="family-details-textarea" className="gs-label-caps">
            FAMILY DETAILS (EDITABLE ANYTIME)
          </label>
          <textarea
            id="family-details-textarea"
            rows={4}
            className="gs-textarea"
            value={transcript}
            onChange={e => onTranscriptChange(e.target.value)}
            placeholder="Example: We are a BPL farmer family in Mysuru with 2 acres of land. My wife is a homemaker..."
          />
        </div>

        <button
          type="button"
          className="gs-btn-primary gs-btn-full gs-btn-lg"
          disabled={!transcript.trim() || discovering}
          onClick={() => onDiscover()}
        >
          <Sparkles size={19} />
          <span>{discovering ? 'Matching Welfare Schemes…' : 'Discover Eligible Welfare Schemes'}</span>
        </button>
      </section>

      <section className="gs-card gs-samples-animate">
        <div className="gs-section-title-row">
          <h3>1-Tap Sample Family Prompts</h3>
          <span className="gs-pill-soft">Instant Demo</span>
        </div>
        <div className="gs-sample-grid">
          {SAMPLE_FAMILY_PROMPTS.map(sample => (
            <button
              key={sample.id}
              type="button"
              className="gs-sample-card"
              onClick={() => {
                onTranscriptChange(sample.transcript);
                setVoiceError('');
              }}
            >
              <div className="gs-sample-top">
                <strong>{sample.title}</strong>
                <span className="gs-sample-tag">{sample.tag}</span>
              </div>
              <p className="gs-sample-quote">“{sample.transcript}”</p>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
