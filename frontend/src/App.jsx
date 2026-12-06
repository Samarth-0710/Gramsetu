import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ClipboardCheck,
  FileText,
  HelpCircle,
  Lock,
  Mic,
  QrCode,
  RotateCcw,
  Sparkles,
  Wifi,
  WifiOff,
} from 'lucide-react';
import VoiceIntakeTab from './components/VoiceIntakeTab.jsx';
import SchemesTab from './components/SchemesTab.jsx';
import ShieldAndKitTab from './components/ShieldAndKitTab.jsx';
import HelpTab from './components/HelpTab.jsx';
import FormFillTab from './components/FormFillTab.jsx';
import gramsetuLogoUrl from './assets/gramsetu-logo.png';
import gramsetuSplashTreeUrl from './assets/gramsetu-splash-tree.png';
import DocumentFillPage from './components/DocumentFillPage.jsx';
import SchemeAssistantView from './components/scheme-assistant/SchemeAssistantView.jsx';
import { matchHouseholdOffline } from './utils/offlineMatcher.js';
import { toCalibratedPmKisanValues } from './utils/pdfFillerBridge.js';
import { DEFAULT_SUBMIT_NOTIFY_PHONE, sendFormSubmittedNotification } from './utils/notifyHelper.js';

const BACKEND_URL = 'http://127.0.0.1:8000';

const DEFAULT_SCHEME = {
  id: 'gruha-lakshmi',
  scheme_name: 'Gruha Lakshmi',
  sla_days: 21,
};

const TABS = [
  { id: 'voice', label: 'Voice', Icon: Mic },
  { id: 'schemes', label: 'Schemes', Icon: Sparkles },
  { id: 'kit', label: 'Shield & Kit', Icon: QrCode },
  { id: 'assistant', label: 'Scheme Assistant', Icon: ClipboardCheck, route: '/scheme-assistant' },
  { id: 'formfill', label: 'Form Fill', Icon: FileText },
  { id: 'help', label: 'Help', Icon: HelpCircle },
];

function initialTabFromUrl() {
  if (typeof window === 'undefined') return 'voice';
  if (window.location.pathname.startsWith('/doc-fill')) return 'docfill';
  if (window.location.pathname.startsWith('/scheme-assistant')) return 'assistant';
  return 'voice';
}

function initialSchemeFromUrl() {
  if (typeof window === 'undefined') return DEFAULT_SCHEME;
  const params = new URLSearchParams(window.location.search);
  const schemeId = params.get('scheme');
  if (!schemeId) return DEFAULT_SCHEME;
  return {
    id: schemeId,
    scheme_name: params.get('name') || schemeId,
    sla_days: Number(params.get('sla')) || 21,
  };
}

export default function App() {
  const [activeTab, setActiveTab] = useState(initialTabFromUrl);
  const [backendOnline, setBackendOnline] = useState(false);

  const [language, setLanguage] = useState('en-IN');
  const [transcript, setTranscript] = useState('');
  const [discovering, setDiscovering] = useState(false);
  const [matchResult, setMatchResult] = useState(null);
  const [matchSource, setMatchSource] = useState('api');

  const [selectedScheme, setSelectedScheme] = useState(initialSchemeFromUrl);
  const [docs, setDocs] = useState({});
  const [affidavitGenerated, setAffidavitGenerated] = useState(false);

  const [formFillVisited, setFormFillVisited] = useState(false);
  const [docFillVisited, setDocFillVisited] = useState(() => initialTabFromUrl() === 'docfill');
  const [assistantVisited, setAssistantVisited] = useState(() => initialTabFromUrl() === 'assistant');
  const [formFillResetKey, setFormFillResetKey] = useState(0);
  const [formContext, setFormContext] = useState({ submittedFilename: '', formSummary: '' });
  const [docFillSchemeRequest, setDocFillSchemeRequest] = useState(() =>
    initialTabFromUrl() === 'docfill' ? { ...initialSchemeFromUrl(), nonce: 1 } : null,
  );
  const [voiceFormPrefill, setVoiceFormPrefill] = useState(null);
  const [assistantSchemeRequest, setAssistantSchemeRequest] = useState(null);
  const [autoNotifyStatus, setAutoNotifyStatus] = useState('');
  const [splashPhase, setSplashPhase] = useState(() =>
    initialTabFromUrl() === 'voice' ? 'visible' : 'done',
  );
  const selectedSchemeRef = useRef(selectedScheme);

  const dismissSplash = useCallback(() => {
    setSplashPhase(prev => (prev === 'done' ? 'done' : 'fading'));
  }, []);

  useEffect(() => {
    if (splashPhase === 'done') return undefined;
    if (splashPhase === 'visible') {
      const fadeTimer = setTimeout(() => {
        dismissSplash();
      }, 1850);
      return () => clearTimeout(fadeTimer);
    }
    const doneTimer = setTimeout(() => {
      setSplashPhase('done');
    }, 340);
    return () => clearTimeout(doneTimer);
  }, [splashPhase, dismissSplash]);

  useEffect(() => {
    selectedSchemeRef.current = selectedScheme;
  }, [selectedScheme]);

  const checkHealth = useCallback(async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1800);
    try {
      const res = await fetch(`${BACKEND_URL}/health`, { signal: controller.signal });
      if (!res.ok) {
        setBackendOnline(false);
        return false;
      }
      const data = await res.json();
      const ok = data?.status === 'ok';
      setBackendOnline(ok);
      return ok;
    } catch {
      setBackendOnline(false);
      return false;
    } finally {
      clearTimeout(timer);
    }
  }, []);

  useEffect(() => {
    void checkHealth();
    const interval = setInterval(() => {
      void checkHealth();
    }, 8000);
    const onFocus = () => { void checkHealth(); };
    window.addEventListener('focus', onFocus);
    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', onFocus);
    };
  }, [checkHealth]);

  useEffect(() => {
    const onPopState = event => {
      const nextTab = event.state?.tab || initialTabFromUrl();
      if (nextTab === 'docfill') setDocFillVisited(true);
      if (nextTab === 'assistant') setAssistantVisited(true);
      setActiveTab(nextTab);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigateTab = useCallback((nextTab, { schemeId } = {}) => {
    if (nextTab === 'docfill') setDocFillVisited(true);
    if (nextTab === 'assistant') setAssistantVisited(true);
    if (nextTab === 'formfill') setFormFillVisited(true);
    setActiveTab(nextTab);
    if (typeof window !== 'undefined' && window.history?.pushState) {
      let nextUrl = '/';
      if (nextTab === 'docfill') {
        const activeId = schemeId || selectedSchemeRef.current?.id || DEFAULT_SCHEME.id;
        nextUrl = `/doc-fill?scheme=${encodeURIComponent(activeId)}`;
      } else if (nextTab === 'assistant') {
        nextUrl = '/scheme-assistant';
      }
      const currentUrl = `${window.location.pathname}${window.location.search}`;
      if (currentUrl !== nextUrl) {
        window.history.pushState({ tab: nextTab, schemeId }, '', nextUrl);
      }
    }
  }, []);

  useEffect(() => {
    if (activeTab === 'formfill') {
      setFormFillVisited(true);
    }
  }, [activeTab]);

  useEffect(() => {
    const onMessage = event => {
      if (event.origin !== window.location.origin) return;
      if (event.data?.type === 'gramsetu:form-submitted') {
        const nextSummary = event.data.formSummary || `Submitted ${event.data.filename || 'form'}`;
        setFormContext({
          submittedFilename: event.data.filename || 'filled_form.pdf',
          formSummary: nextSummary,
        });
        setAutoNotifyStatus(`Sending WhatsApp confirmation to +91${DEFAULT_SUBMIT_NOTIFY_PHONE}...`);
        sendFormSubmittedNotification({
          backendUrl: BACKEND_URL,
          phone: DEFAULT_SUBMIT_NOTIFY_PHONE,
          channel: 'whatsapp',
          schemeName: selectedSchemeRef.current?.scheme_name || 'GramSetu Scheme',
          slaDays: selectedSchemeRef.current?.sla_days || 21,
          formSummary: nextSummary,
        })
          .then(res => {
            setAutoNotifyStatus(
              `Confirmation sent to ${res?.to || `+91${DEFAULT_SUBMIT_NOTIFY_PHONE}`} (${res?.status || 'sent'}).`,
            );
          })
          .catch(err => {
            setAutoNotifyStatus(
              `Form submitted. Auto-notify error: ${err?.message || 'Unable to reach notification service.'}`,
            );
          });
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  async function handleDiscoverSchemes() {
    if (!transcript.trim()) return;
    setDiscovering(true);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 2500);

    try {
      const res = await fetch(`${BACKEND_URL}/api/match`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ transcript, language }),
        signal: controller.signal,
      });
      if (!res.ok) throw new Error('Backend match returned non-OK');
      const data = await res.json();
      setMatchResult(data);
      setMatchSource('api');
      setBackendOnline(true);
      if (data?.matched_schemes?.length) {
        setSelectedScheme(data.matched_schemes[0]);
      }
    } catch {
      const localData = matchHouseholdOffline(transcript);
      setMatchResult(localData);
      setMatchSource('offline');
      if (localData?.matched_schemes?.length) {
        setSelectedScheme(localData.matched_schemes[0]);
      }
    } finally {
      clearTimeout(timeout);
      setDiscovering(false);
      navigateTab('schemes');
    }
  }

  function handlePrepareKit(scheme) {
    setSelectedScheme({
      id: scheme.id,
      scheme_name: scheme.scheme_name,
      sla_days: scheme.sla_days || 21,
    });
    navigateTab('kit');
  }

  function handleOpenVoiceForm(scheme) {
    if (scheme?.scheme_name) {
      setSelectedScheme({
        id: scheme.id,
        scheme_name: scheme.scheme_name,
        sla_days: scheme.sla_days || 21,
      });
    }
    setFormFillVisited(true);
    navigateTab('formfill');
  }

  function handleOpenSchemeForm(scheme) {
    const nextScheme = {
      id: scheme?.id || DEFAULT_SCHEME.id,
      scheme_name: scheme?.scheme_name || DEFAULT_SCHEME.scheme_name,
      sla_days: scheme?.sla_days || 21,
      nonce: Date.now(),
    };
    setSelectedScheme(nextScheme);
    setDocFillSchemeRequest(nextScheme);
    setDocFillVisited(true);
    navigateTab('docfill', { schemeId: nextScheme.id });
  }

  function handleProceedToVoiceFormFill({ scheme, values: ocrValues, photoDataUrl, lang: chosenLang }) {
    const nextScheme = {
      id: scheme?.id || selectedScheme?.id || DEFAULT_SCHEME.id,
      scheme_name: scheme?.name || scheme?.scheme_name || selectedScheme?.scheme_name || DEFAULT_SCHEME.scheme_name,
      sla_days: scheme?.sla_days || selectedScheme?.sla_days || 21,
    };
    const prefillPayload = {
      schemeId: nextScheme.id,
      schemeName: nextScheme.scheme_name,
      lang: chosenLang || language,
      values: toCalibratedPmKisanValues(ocrValues || {}),
      rawValues: { ...(ocrValues || {}) },
      photoDataUrl: photoDataUrl || '',
      nonce: Date.now(),
    };
    try {
      sessionStorage.setItem('gramsetu:voiceFormPrefill', JSON.stringify(prefillPayload));
    } catch {
      // ignore storage errors
    }
    setSelectedScheme(nextScheme);
    setVoiceFormPrefill(prefillPayload);
    setFormFillVisited(true);
    navigateTab('formfill');
  }

  function handleResetDemo() {
    navigateTab('voice');
    setLanguage('en-IN');
    setTranscript('');
    setMatchResult(null);
    setMatchSource('api');
    setSelectedScheme(DEFAULT_SCHEME);
    setDocs({});
    setAffidavitGenerated(false);
    setFormFillVisited(false);
    setDocFillVisited(false);
    setAssistantVisited(false);
    setFormFillResetKey(prev => prev + 1);
    setFormContext({ submittedFilename: '', formSummary: '' });
    setDocFillSchemeRequest(null);
    setVoiceFormPrefill(null);
    try {
      sessionStorage.removeItem('gramsetu:voiceFormPrefill');
    } catch {
      // ignore storage errors
    }
    setAssistantSchemeRequest(null);
    setAutoNotifyStatus('');
    void checkHealth();
  }

  async function handleSendSubmittedFromFormFill() {
    const schemeName = selectedScheme?.scheme_name || 'GramSetu Scheme';
    const slaDays = selectedScheme?.sla_days || 21;
    const summary = formContext?.formSummary || `Submitted ${schemeName} application`;
    setAutoNotifyStatus(`Sending WhatsApp alert to +91${DEFAULT_SUBMIT_NOTIFY_PHONE}...`);
    try {
      const res = await sendFormSubmittedNotification({
        backendUrl: BACKEND_URL,
        phone: DEFAULT_SUBMIT_NOTIFY_PHONE,
        channel: 'whatsapp',
        schemeName,
        slaDays,
        formSummary: summary,
      });
      setAutoNotifyStatus(
        res?.message || `Sent alert to ${res?.to || `+91${DEFAULT_SUBMIT_NOTIFY_PHONE}`} (${res?.status || 'sent'}).`,
      );
    } catch (err) {
      setAutoNotifyStatus(
        `Auto-notify to +91${DEFAULT_SUBMIT_NOTIFY_PHONE} failed: ${err?.message || 'Unable to reach notification service.'}`,
      );
    }
  }

  const matchedCount = matchResult?.matched_schemes?.length || 0;

  return (
    <div className="gs-shell">
      {splashPhase !== 'done' && (
        <div
          className={`gs-splash-overlay ${splashPhase === 'fading' ? 'fading' : ''}`}
          role="dialog"
          aria-label="GramSetu welcome splash"
          onClick={dismissSplash}
        >
          <div className="gs-splash-card">
            <div className="gs-splash-tree-frame">
              <img src={gramsetuSplashTreeUrl} alt="GramSetu Welfare Tree" className="gs-splash-tree-img" />
            </div>
            <div className="gs-splash-brand-row">
              <img src={gramsetuLogoUrl} alt="GramSetu Emblem" className="gs-splash-mini-logo" />
              <h1 className="gs-splash-title">GramSetu</h1>
            </div>
            <p className="gs-splash-subtitle">Voice-First Government Assistant · Karnataka</p>
            <div className="gs-splash-bar" aria-hidden="true">
              <span className="gs-splash-bar-fill" />
            </div>
            <button
              type="button"
              className="gs-splash-skip"
              onClick={e => {
                e.stopPropagation();
                dismissSplash();
              }}
            >
              Skip →
            </button>
          </div>
        </div>
      )}

      <header className="gs-header">
        <div className="gs-header-inner">
          <div className="gs-brand">
            <img src={gramsetuLogoUrl} alt="GramSetu Emblem" className="gs-logo-img" />
            <div>
              <h1 className="gs-brand-title">GramSetu</h1>
              <p className="gs-brand-subtitle">Voice-First Government Assistant · Karnataka</p>
            </div>
          </div>

          <div className="gs-header-actions">
            <a
              href="/scheme-assistant"
              className="gs-reset-btn"
              style={{ textDecoration: 'none' }}
              onClick={e => {
                e.preventDefault();
                navigateTab('assistant');
              }}
            >
              <ClipboardCheck size={15} />
              <span>Scheme Assistant</span>
            </a>

            <button
              type="button"
              className="gs-reset-btn"
              onClick={handleResetDemo}
            >
              <RotateCcw size={15} />
              <span>Reset Demo</span>
            </button>

            <span
              className={`gs-status-pill ${backendOnline ? 'online' : 'offline'}`}
              aria-label={`Backend status: ${backendOnline ? 'Online' : 'Offline'}`}
            >
              {backendOnline ? <Wifi size={14} /> : <WifiOff size={14} />}
              <span>{backendOnline ? 'Online' : 'Offline'}</span>
            </span>
          </div>
        </div>

        <div className="gs-privacy-banner">
          <div className="gs-privacy-inner">
            <Lock size={15} />
            <span>
              Zero-Data-Storage Guarantee: Your voice, family details, and ID names are processed in real time and NEVER saved on any server.
            </span>
          </div>
        </div>
      </header>

      <main className={`gs-main ${(activeTab === 'formfill' || activeTab === 'assistant' || activeTab === 'docfill') ? 'gs-main-wide' : ''}`}>
        {activeTab === 'voice' && (
          <VoiceIntakeTab
            transcript={transcript}
            onTranscriptChange={setTranscript}
            language={language}
            onLanguageChange={setLanguage}
            onDiscover={handleDiscoverSchemes}
            discovering={discovering}
          />
        )}

        {activeTab === 'schemes' && (
          <SchemesTab
            matchResult={matchResult}
            matchSource={matchSource}
            onPrepareKit={handlePrepareKit}
            onOpenVoiceForm={handleOpenVoiceForm}
            onOpenSchemeForm={handleOpenSchemeForm}
            onGoToVoice={() => navigateTab('voice')}
          />
        )}

        {activeTab === 'kit' && (
          <ShieldAndKitTab
            selectedScheme={selectedScheme}
            docs={docs}
            onDocsChange={nextDocs => {
              setDocs(nextDocs);
              setAffidavitGenerated(false);
            }}
            affidavitGenerated={affidavitGenerated}
            onGenerateAffidavit={() => setAffidavitGenerated(true)}
            formContext={formContext}
            backendUrl={BACKEND_URL}
          />
        )}

        {docFillVisited && (
          <div style={{ display: activeTab === 'docfill' ? 'block' : 'none' }}>
            <DocumentFillPage
              backendUrl={BACKEND_URL}
              selectedScheme={docFillSchemeRequest || selectedScheme}
              initialLanguage={language}
              resetToken={formFillResetKey}
              onBackToSchemes={() => navigateTab('schemes')}
              onProceedToFormFill={handleProceedToVoiceFormFill}
            />
          </div>
        )}

        {assistantVisited && (
          <div style={{ display: activeTab === 'assistant' ? 'block' : 'none' }}>
            <SchemeAssistantView
              backendUrl={BACKEND_URL}
              resetToken={formFillResetKey}
              initialSchemeRequest={assistantSchemeRequest}
            />
          </div>
        )}

        {formFillVisited && (
          <div style={{ display: activeTab === 'formfill' ? 'block' : 'none' }}>
            <FormFillTab
              selectedScheme={selectedScheme}
              resetKey={formFillResetKey}
              formContext={formContext}
              autoNotifyStatus={autoNotifyStatus}
              prefillData={voiceFormPrefill}
              onBackToSchemes={() => navigateTab('schemes')}
              onPrepareKit={() => navigateTab('kit')}
              onSendSubmittedAlert={handleSendSubmittedFromFormFill}
            />
          </div>
        )}

        {activeTab === 'help' && <HelpTab />}
      </main>

      <nav className="gs-bottom-nav" aria-label="Primary Navigation">
        <div className="gs-bottom-nav-inner" style={{ gridTemplateColumns: `repeat(${TABS.length}, 1fr)` }}>
          {TABS.map(({ id, label, Icon }) => {
            const isActive = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                className={`gs-nav-btn ${isActive ? 'active' : ''}`}
                onClick={() => navigateTab(id)}
                aria-current={isActive ? 'page' : undefined}
              >
                <span className="gs-nav-icon-wrap">
                  <Icon size={20} />
                  {id === 'schemes' && matchedCount > 0 && (
                    <span className="gs-nav-badge">{matchedCount}</span>
                  )}
                </span>
                <span className="gs-nav-label">{label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
