import React, { useEffect, useRef, useState } from 'react';
import { Globe, Lock, Volume2 } from 'lucide-react';
import { SUPPORTED_LANGUAGES, t } from '../../utils/i18nDictionary.js';
import { getSavedLanguage, setSavedLanguage, speakLocalized } from '../../utils/speechUtils.js';
import { carryFieldsAcrossSchemes, mapDocumentsToSchemeFields } from '../../utils/formFieldMapper.js';
import SchemeSelector from './SchemeSelector.jsx';
import DocumentUploader from './DocumentUploader.jsx';
import SchemeFormFiller from './SchemeFormFiller.jsx';
import ApplicationReview from './ApplicationReview.jsx';

const FALLBACK_SCHEMES = [
  {
    id: 'pmjdy',
    name: 'Pradhan Mantri Jan Dhan Yojana (PMJDY)',
    authority: 'Department of Financial Services, Ministry of Finance',
    benefit: 'Zero-balance bank account + RuPay Debit Card + ₹2,00,000 accident insurance',
    is_downloadable_pdf: true,
    is_fillable_pdf: true,
    requires_portal_otp_captcha: false,
    official_portal_url: 'https://pmjdy.gov.in/scheme',
    official_pdf_filename: 'PMJDY_Account_Opening_Form_Filled.pdf',
    docSlots: ['aadhaar', 'pan', 'income', 'passbook'],
    eligibility: ['Indian resident aged 10+ years', 'Valid KYC document + Passport Photo'],
    required_documents: ['Aadhaar Card', 'PAN Card', 'Passport Photograph', 'Income Certificate', 'Bank Passbook'],
    fields: [
      { id: 'full_name', label: 'Full Name of Applicant', type: 'text', required: true, autoFrom: ['aadhaar', 'pan', 'caste', 'passbook'] },
      { id: 'father_spouse_name', label: 'Father / Spouse Name', type: 'text', required: true, autoFrom: ['aadhaar', 'pan', 'caste'] },
      { id: 'dob', label: 'Date of Birth (DD/MM/YYYY)', type: 'text', required: true, autoFrom: ['aadhaar', 'pan'] },
      { id: 'gender', label: 'Gender', type: 'select', options: ['Female', 'Male', 'Transgender'], required: true, autoFrom: ['aadhaar'] },
      { id: 'aadhaar_number', label: 'Aadhaar Number (12 digits)', type: 'aadhaar', required: true, autoFrom: ['aadhaar'] },
      { id: 'pan_number', label: 'PAN Number', type: 'pan', required: false, autoFrom: ['pan'] },
      { id: 'district', label: 'District', type: 'text', required: true, autoFrom: ['caste', 'income', 'aadhaar'] },
      { id: 'annual_income_slab', label: 'Annual Income Slab', type: 'select', options: ['Up to ₹1,00,000', '₹1,00,001 – ₹2,50,000', '₹2,50,001 – ₹5,00,000', 'Above ₹5,00,000'], required: true, autoFrom: ['income'] },
    ],
  },
];

export default function SchemeAssistantView({
  backendUrl = 'http://127.0.0.1:8000',
  resetToken = 0,
  initialSchemeRequest = null,
}) {
  const [lang, setLang] = useState(() => getSavedLanguage());
  const [step, setStep] = useState('select'); // 'select' | 'docs' | 'fill' | 'review'
  const [schemes, setSchemes] = useState(FALLBACK_SCHEMES);
  const [selectedScheme, setSelectedScheme] = useState(FALLBACK_SCHEMES[0]);
  const [searching, setSearching] = useState(false);
  const [langPromptNotice, setLangPromptNotice] = useState('');

  const [documents, setDocuments] = useState({});
  const [photoDataUrl, setPhotoDataUrl] = useState('');
  const [customPdf, setCustomPdf] = useState(null);
  const [values, setValues] = useState({});
  const [provenance, setProvenance] = useState({});
  const requestedSchemeIdRef = useRef(initialSchemeRequest?.id || '');

  useEffect(() => {
    setSavedLanguage(lang);
  }, [lang]);

  useEffect(() => {
    if (resetToken > 0) {
      setStep('select');
      setDocuments({});
      setPhotoDataUrl('');
      setCustomPdf(null);
      setValues({});
      setProvenance({});
      setLangPromptNotice('');
    }
  }, [resetToken]);

  async function triggerLanguageWelcome(targetLang = lang) {
    const promptText = t(targetLang, 'voiceAskSchemePrompt');
    const res = await speakLocalized(promptText, targetLang);
    if (!res.spoken && res.reason === 'voice_unavailable') {
      setLangPromptNotice(t(targetLang, 'voiceMissingWarn'));
    } else {
      setLangPromptNotice('');
    }
  }

  async function fetchSchemes(query = '', targetSchemeId = '') {
    setSearching(true);
    try {
      const resp = await fetch(`${backendUrl}/api/match-form`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query, language: lang }),
      });
      if (!resp.ok) throw new Error('match-form failed');
      const data = await resp.json();
      if (Array.isArray(data.schemes) && data.schemes.length) {
        setSchemes(data.schemes);
        const wantedId = targetSchemeId || requestedSchemeIdRef.current;
        const target =
          (wantedId && data.schemes.find(s => s.id === wantedId)) ||
          (!wantedId && (data.matched_scheme || data.schemes[0]));
        if (target) handleSelectScheme(target);
      }
    } catch {
      // keep existing/fallback catalog
    } finally {
      setSearching(false);
    }
  }

  useEffect(() => {
    void fetchSchemes('', initialSchemeRequest?.id || '');
  }, []);

  // When redirected from Available Schemes (SchemesTab), select that exact scheme immediately, fetch its full schema, jump directly to its Docs/Form page, and trigger the language prompt
  useEffect(() => {
    if (!initialSchemeRequest?.id) return;
    requestedSchemeIdRef.current = initialSchemeRequest.id;
    let active = true;
    const match = schemes.find(s => s.id === initialSchemeRequest.id);
    if (match) {
      handleSelectScheme(match);
    } else {
      handleSelectScheme({
        ...selectedScheme,
        id: initialSchemeRequest.id,
        name: initialSchemeRequest.scheme_name || initialSchemeRequest.id,
        sla_days: initialSchemeRequest.sla_days || 21,
      });
      (async () => {
        try {
          const resp = await fetch(`${backendUrl}/api/collect-form`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ scheme_id: initialSchemeRequest.id }),
          });
          if (resp.ok) {
            const data = await resp.json();
            if (active && data?.scheme && requestedSchemeIdRef.current === initialSchemeRequest.id) {
              handleSelectScheme(data.scheme);
            }
            return;
          }
        } catch {
          // fallback to catalog match below
        }
        if (active && requestedSchemeIdRef.current === initialSchemeRequest.id) {
          void fetchSchemes(initialSchemeRequest.scheme_name || initialSchemeRequest.id, initialSchemeRequest.id);
        }
      })();
    }
    setCustomPdf(null);
    setStep('fill');
    void triggerLanguageWelcome(lang);
    return () => {
      active = false;
    };
  }, [initialSchemeRequest?.nonce]);

  function handleSelectScheme(nextScheme) {
    if (!nextScheme) return;
    requestedSchemeIdRef.current = nextScheme.id;
    if (selectedScheme?.id && selectedScheme.id !== nextScheme.id && Object.keys(values).length) {
      const carried = carryFieldsAcrossSchemes(values, provenance, nextScheme);
      const mapped = mapDocumentsToSchemeFields(nextScheme, documents, carried.values, carried.provenance);
      setValues(mapped.values);
      setProvenance(mapped.provenance);
    } else if (Object.keys(documents).length) {
      const mapped = mapDocumentsToSchemeFields(nextScheme, documents, values, provenance);
      setValues(mapped.values);
      setProvenance(mapped.provenance);
    }
    setSelectedScheme(nextScheme);
  }

  async function handleProceedFromSelector() {
    try {
      const resp = await fetch(`${backendUrl}/api/collect-form`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scheme_id: selectedScheme.id }),
      });
      if (resp.ok) {
        const data = await resp.json();
        if (data?.scheme) setSelectedScheme(data.scheme);
      }
    } catch {
      // continue smoothly with already loaded scheme object
    }
    setStep('fill');
    void triggerLanguageWelcome(lang);
  }

  function handleDocumentsUpdated(nextDocs) {
    setDocuments(nextDocs);
    const mapped = mapDocumentsToSchemeFields(selectedScheme, nextDocs, values, provenance);
    setValues(mapped.values);
    setProvenance(mapped.provenance);
  }

  function handleBulkFieldFill(extractedFields, sourceLabel = 'PDF') {
    if (!extractedFields) return;
    const nextValues = { ...values };
    const nextProv = { ...provenance };
    for (const f of selectedScheme?.fields || []) {
      const val = extractedFields[f.id];
      if (val && !String(nextValues[f.id] || '').trim()) {
        nextValues[f.id] = val;
        nextProv[f.id] = { kind: 'auto', docKey: 'pdf', label: `Extracted from ${sourceLabel}` };
      }
    }
    setValues(nextValues);
    setProvenance(nextProv);
  }

  function handleConfirmDocuments() {
    const mapped = mapDocumentsToSchemeFields(selectedScheme, documents, values, provenance);
    setValues(mapped.values);
    setProvenance(mapped.provenance);
    setStep('fill');
  }

  function handleResolveMismatch(fieldId, chosenValue, chosenDoc) {
    setValues(prev => ({ ...prev, [fieldId]: chosenValue }));
    setProvenance(prev => ({
      ...prev,
      [fieldId]: {
        kind: 'auto',
        docKey: chosenDoc,
        label: `Resolved from ${chosenDoc.toUpperCase()}`,
      },
    }));
  }

  function handleFieldChange(fieldId, newVal, kind = 'manual') {
    setValues(prev => ({ ...prev, [fieldId]: newVal }));
    setProvenance(prev => ({
      ...prev,
      [fieldId]: {
        kind,
        label: kind === 'voice' ? 'Entered by voice' : 'Edited manually',
      },
    }));
  }

  const steps = [
    { id: 'select', label: t(lang, 'stepSelect') },
    { id: 'docs', label: t(lang, 'stepDocs') },
    { id: 'fill', label: t(lang, 'stepFill') },
    { id: 'review', label: t(lang, 'stepReview') },
  ];

  return (
    <div className="gs-tab-stack gs-assistant-root">
      <section className="gs-card gs-assistant-topbar">
        <div className="gs-assistant-top-info">
          <div>
            <h2>{t(lang, 'title')}</h2>
            <span className="gs-muted-sm">
              <Lock size={12} style={{ verticalAlign: 'middle' }} /> Zero-Disk PII · Active Language: <strong>{lang}</strong>
            </span>
          </div>

          <div className="gs-lang-row" role="group" aria-label="Select Assistant Language" style={{ marginBottom: 0 }}>
            <Globe size={16} style={{ alignSelf: 'center', color: '#2563EB' }} />
            {SUPPORTED_LANGUAGES.map(item => (
              <button
                key={item.code}
                type="button"
                data-assistant-lang={item.code}
                className={`gs-chip-btn ${lang === item.code ? 'active' : ''}`}
                onClick={() => {
                  setLang(item.code);
                  void triggerLanguageWelcome(item.code);
                }}
              >
                <span>{item.nativeLabel}</span>
              </button>
            ))}
            <button
              type="button"
              className="gs-chip-btn"
              onClick={() => void triggerLanguageWelcome(lang)}
            >
              <Volume2 size={14} />
              <span>Speak Prompt</span>
            </button>
          </div>
        </div>

        {langPromptNotice && <div className="gs-banner-amber">{langPromptNotice}</div>}

        <div className="gs-stepper-bar" role="tablist" aria-label="Scheme Assistant Steps">
          {steps.map(s => (
            <button
              key={s.id}
              type="button"
              className={`gs-step-pill ${step === s.id ? 'active' : ''}`}
              onClick={() => setStep(s.id)}
            >
              {s.label}
            </button>
          ))}
        </div>
      </section>

      {step === 'select' && (
        <SchemeSelector
          lang={lang}
          schemes={schemes}
          selectedScheme={selectedScheme}
          values={values}
          onSelectScheme={handleSelectScheme}
          onSearchQuery={q => fetchSchemes(q)}
          onConfirmProceed={() => void handleProceedFromSelector()}
          searching={searching}
        />
      )}

      {step === 'docs' && (
        <DocumentUploader
          lang={lang}
          backendUrl={backendUrl}
          scheme={selectedScheme}
          documents={documents}
          onDocumentsChange={handleDocumentsUpdated}
          photoDataUrl={photoDataUrl}
          onPhotoChange={setPhotoDataUrl}
          onConfirmAndAutoFill={handleConfirmDocuments}
          onSkipDocsToVoice={() => setStep('fill')}
          onResolveMismatch={handleResolveMismatch}
          onBack={() => setStep('select')}
        />
      )}

      {step === 'fill' && selectedScheme && (
        <SchemeFormFiller
          lang={lang}
          backendUrl={backendUrl}
          scheme={selectedScheme}
          values={values}
          provenance={provenance}
          photoDataUrl={photoDataUrl}
          customPdf={customPdf}
          onCustomPdfChange={setCustomPdf}
          onFieldChange={handleFieldChange}
          onBulkFieldFill={handleBulkFieldFill}
          onGoToReview={() => setStep('review')}
          onBackToDocs={() => setStep('docs')}
          renderDocsNode={customPdfControl => (
            <DocumentUploader
              lang={lang}
              backendUrl={backendUrl}
              scheme={selectedScheme}
              documents={documents}
              onDocumentsChange={handleDocumentsUpdated}
              photoDataUrl={photoDataUrl}
              onPhotoChange={setPhotoDataUrl}
              onConfirmAndAutoFill={handleConfirmDocuments}
              onResolveMismatch={handleResolveMismatch}
              onBack={() => setStep('select')}
              embeddedInForm
              customPdfControl={customPdfControl}
            />
          )}
        />
      )}

      {step === 'review' && selectedScheme && (
        <ApplicationReview
          lang={lang}
          backendUrl={backendUrl}
          scheme={selectedScheme}
          values={values}
          provenance={provenance}
          documents={documents}
          photoDataUrl={photoDataUrl}
          customPdf={customPdf}
          onEdit={() => setStep('fill')}
        />
      )}
    </div>
  );
}
