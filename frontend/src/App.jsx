import React, { useCallback, useEffect, useState } from 'react';
import {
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
import { matchHouseholdOffline } from './utils/offlineMatcher.js';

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
  { id: 'formfill', label: 'Form Fill', Icon: FileText },
  { id: 'help', label: 'Help', Icon: HelpCircle },
];

export default function App() {
  const [activeTab, setActiveTab] = useState('voice');
  const [backendOnline, setBackendOnline] = useState(false);

  const [language, setLanguage] = useState('en-IN');
  const [transcript, setTranscript] = useState('');
  const [discovering, setDiscovering] = useState(false);
  const [matchResult, setMatchResult] = useState(null);
  const [matchSource, setMatchSource] = useState('api');

  const [selectedScheme, setSelectedScheme] = useState(DEFAULT_SCHEME);
  const [docs, setDocs] = useState({});
  const [affidavitGenerated, setAffidavitGenerated] = useState(false);

  const [formFillVisited, setFormFillVisited] = useState(false);
  const [formFillResetKey, setFormFillResetKey] = useState(0);
  const [formContext, setFormContext] = useState({ submittedFilename: '', formSummary: '' });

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
    if (activeTab === 'formfill') {
      setFormFillVisited(true);
    }
  }, [activeTab]);

  useEffect(() => {
    const onMessage = event => {
      if (event.origin !== window.location.origin) return;
      if (event.data?.type === 'gramsetu:form-submitted') {
        setFormContext({
          submittedFilename: event.data.filename || 'filled_form.pdf',
          formSummary: event.data.formSummary || `Submitted ${event.data.filename || 'form'}`,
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
      setActiveTab('schemes');
    }
  }

  function handlePrepareKit(scheme) {
    setSelectedScheme({
      id: scheme.id,
      scheme_name: scheme.scheme_name,
      sla_days: scheme.sla_days || 21,
    });
    setActiveTab('kit');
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
    setActiveTab('formfill');
  }

  function handleResetDemo() {
    setActiveTab('voice');
    setLanguage('en-IN');
    setTranscript('');
    setMatchResult(null);
    setMatchSource('api');
    setSelectedScheme(DEFAULT_SCHEME);
    setDocs({});
    setAffidavitGenerated(false);
    setFormFillVisited(false);
    setFormFillResetKey(prev => prev + 1);
    setFormContext({ submittedFilename: '', formSummary: '' });
    void checkHealth();
  }

  function handleSendSubmittedFromFormFill() {
    setActiveTab('kit');
    setTimeout(() => {
      document.getElementById('alerts-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
  }

  const matchedCount = matchResult?.matched_schemes?.length || 0;

  return (
    <div className="gs-shell">
      <header className="gs-header">
        <div className="gs-header-inner">
          <div className="gs-brand">
            <div className="gs-logo-badge" aria-hidden="true">GS</div>
            <div>
              <h1 className="gs-brand-title">GramSetu</h1>
              <p className="gs-brand-subtitle">Voice Welfare &amp; Grama One Prep</p>
            </div>
          </div>

          <div className="gs-header-actions">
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

      <main className={`gs-main ${activeTab === 'formfill' ? 'gs-main-wide' : ''}`}>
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
            onGoToVoice={() => setActiveTab('voice')}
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

        {formFillVisited && (
          <div style={{ display: activeTab === 'formfill' ? 'block' : 'none' }}>
            <FormFillTab
              selectedScheme={selectedScheme}
              resetKey={formFillResetKey}
              formContext={formContext}
              onBackToSchemes={() => setActiveTab('schemes')}
              onPrepareKit={() => setActiveTab('kit')}
              onSendSubmittedAlert={handleSendSubmittedFromFormFill}
            />
          </div>
        )}

        {activeTab === 'help' && <HelpTab />}
      </main>

      <nav className="gs-bottom-nav" aria-label="Primary Navigation">
        <div className="gs-bottom-nav-inner">
          {TABS.map(({ id, label, Icon }) => {
            const isActive = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                className={`gs-nav-btn ${isActive ? 'active' : ''}`}
                onClick={() => setActiveTab(id)}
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
