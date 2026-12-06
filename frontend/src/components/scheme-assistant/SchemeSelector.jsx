import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ClipboardCopy,
  ExternalLink,
  FileText,
  Mic,
  MicOff,
  Search,
  Sparkles,
} from 'lucide-react';
import { t } from '../../utils/i18nDictionary.js';
import { speakLocalized, startRecognitionOnce } from '../../utils/speechUtils.js';

export default function SchemeSelector({
  lang,
  schemes,
  selectedScheme,
  values,
  onSelectScheme,
  onSearchQuery,
  onConfirmProceed,
  searching,
}) {
  const [query, setQuery] = useState('');
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState('');
  const [ttsNotice, setTtsNotice] = useState('');
  const [copied, setCopied] = useState(false);

  async function handleVoiceSearch() {
    if (listening) return;
    setTtsNotice('');
    const promptRes = await speakLocalized(t(lang, 'voiceAskSchemePrompt'), lang);
    if (!promptRes.spoken && promptRes.reason === 'voice_unavailable') {
      setTtsNotice(t(lang, 'voiceMissingWarn'));
    }

    setListening(true);
    setInterim('');
    startRecognitionOnce({
      locale: lang,
      onInterim: text => setInterim(text),
      onResult: text => {
        setQuery(text);
        setInterim('');
        void onSearchQuery(text);
      },
      onError: err => {
        if (err && err !== 'no-speech') {
          setTtsNotice(`Speech input notice (${err}) — you can also type or choose a scheme below.`);
        }
      },
      onEnd: () => {
        setListening(false);
      },
    });
  }

  async function handleCopyPortalFields() {
    if (!selectedScheme) return;
    const lines = [
      `Scheme: ${selectedScheme.name}`,
      `Portal: ${selectedScheme.official_portal_url}`,
      ...selectedScheme.fields
        .filter(f => values?.[f.id])
        .map(f => `${f.label}: ${values[f.id]}`),
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="gs-tab-stack">
      <section className="gs-card gs-card-hero">
        <div className="gs-section-title-row">
          <div>
            <h3>{t(lang, 'stepSelect')}</h3>
            <p className="gs-muted">{t(lang, 'subtitle')}</p>
          </div>
          <Sparkles size={22} className="gs-accent-icon" />
        </div>

        <div className="gs-assistant-search-row">
          <input
            type="text"
            className="gs-input"
            placeholder={t(lang, 'searchPlaceholder')}
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter') void onSearchQuery(query);
            }}
          />
          <button
            type="button"
            className={`gs-btn-secondary ${listening ? 'gs-listening-btn' : ''}`}
            onClick={() => void handleVoiceSearch()}
          >
            {listening ? <MicOff size={17} /> : <Mic size={17} />}
            <span>{listening ? t(lang, 'listeningLabel') : t(lang, 'speakQueryBtn')}</span>
          </button>
          <button
            type="button"
            className="gs-btn-primary"
            disabled={searching}
            onClick={() => void onSearchQuery(query)}
          >
            <Search size={17} />
            <span>{t(lang, 'findSchemeBtn')}</span>
          </button>
        </div>

        {interim && <div className="gs-interim-pill">“{interim}”</div>}
        {ttsNotice && <div className="gs-banner-amber">{ttsNotice}</div>}

        <div className="gs-field-group" style={{ marginTop: 12 }}>
          <label htmlFor="scheme-dropdown-select" className="gs-label">
            Direct Scheme Selector (Keyboard / Select)
          </label>
          <select
            id="scheme-dropdown-select"
            className="gs-input"
            value={selectedScheme?.id || ''}
            onChange={e => {
              const found = schemes.find(s => s.id === e.target.value);
              if (found) onSelectScheme(found);
            }}
          >
            {schemes.map(item => (
              <option key={item.id} value={item.id}>
                {item.name} ({item.is_downloadable_pdf ? 'Official Downloadable PDF' : 'OTP / CAPTCHA Portal + Prep Kit'})
              </option>
            ))}
          </select>
        </div>

        <div className="gs-scheme-grid" style={{ marginTop: 12 }}>
          {schemes.map(scheme => {
            const active = selectedScheme?.id === scheme.id;
            return (
              <button
                key={scheme.id}
                type="button"
                className={`gs-card gs-assistant-scheme-card ${active ? 'selected' : ''}`}
                onClick={() => onSelectScheme(scheme)}
              >
                <div className="gs-scheme-top">
                  <div>
                    <h4>{scheme.name}</h4>
                    <span className="gs-muted-sm">{scheme.authority}</span>
                  </div>
                  <span className={`gs-badge-pill ${scheme.is_downloadable_pdf ? 'pdf' : 'portal'}`}>
                    {scheme.is_downloadable_pdf ? 'Fillable Official PDF' : 'OTP / CAPTCHA Portal'}
                  </span>
                </div>
                <p className="gs-benefit-chip">{scheme.benefit}</p>
              </button>
            );
          })}
        </div>
      </section>

      {selectedScheme && (
        <section className="gs-card">
          <div className="gs-card-head">
            <div className="gs-icon-badge gs-badge-green">
              <FileText size={20} />
            </div>
            <div>
              <h3>{t(lang, 'confirmOpenTitle')}: {selectedScheme.name}</h3>
              <p className="gs-muted">{t(lang, 'confirmOpenPrompt')}</p>
            </div>
          </div>

          {selectedScheme.requires_portal_otp_captcha && (
            <div className="gs-banner-amber" style={{ marginBottom: 12 }}>
              <div className="gs-mismatch-head">
                <AlertCircle size={18} />
                <strong>{t(lang, 'portalNoticeTitle')}</strong>
              </div>
              <p style={{ margin: '6px 0 0', fontSize: '0.86rem' }}>
                {selectedScheme.portal_notice}
              </p>
            </div>
          )}

          <div className="gs-help-two-col">
            <div>
              <strong className="gs-label">Eligibility Rules</strong>
              <ul className="gs-checklist" style={{ marginTop: 6 }}>
                {(selectedScheme.eligibility || []).map(rule => (
                  <li key={rule}>
                    <CheckCircle2 size={15} />
                    <span>{rule}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <strong className="gs-label">Required Documents</strong>
              <div className="gs-doc-chips" style={{ marginTop: 6 }}>
                {(selectedScheme.required_documents || []).map(doc => (
                  <span key={doc} className="gs-doc-chip">{doc}</span>
                ))}
              </div>
            </div>
          </div>

          <div className="gs-scheme-actions" style={{ marginTop: 16 }}>
            <button
              type="button"
              className="gs-btn-secondary"
              onClick={() => void handleCopyPortalFields()}
            >
              <ClipboardCopy size={16} />
              <span>{copied ? t(lang, 'copiedLabel') : t(lang, 'copyPortalReadyBtn')}</span>
            </button>
            <button
              type="button"
              className="gs-btn-primary"
              onClick={onConfirmProceed}
            >
              <span>{t(lang, 'proceedToDocsBtn')}</span>
            </button>
          </div>

          {selectedScheme.official_portal_url && (
            <p className="gs-muted-sm" style={{ marginTop: 10 }}>
              Official Portal:{' '}
              <a href={selectedScheme.official_portal_url} target="_blank" rel="noopener noreferrer">
                {selectedScheme.official_portal_url} <ExternalLink size={12} style={{ verticalAlign: 'middle' }} />
              </a>
            </p>
          )}
        </section>
      )}
    </div>
  );
}
