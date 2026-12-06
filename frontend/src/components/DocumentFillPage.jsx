import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Globe, Lock, Volume2 } from 'lucide-react';
import { SUPPORTED_LANGUAGES, t } from '../utils/i18nDictionary.js';
import { getSavedLanguage, setSavedLanguage, speakLocalized } from '../utils/speechUtils.js';
import { mapDocumentsToSchemeFields } from '../utils/formFieldMapper.js';
import DocumentUploader from './scheme-assistant/DocumentUploader.jsx';
import SchemeFormFiller from './scheme-assistant/SchemeFormFiller.jsx';

function buildFallbackSchema(selectedScheme) {
  const id = selectedScheme?.id || 'gruha-lakshmi';
  const name = selectedScheme?.scheme_name || selectedScheme?.name || 'GramSetu Scheme';
  return {
    id,
    name,
    shortName: name,
    sla_days: selectedScheme?.sla_days || 21,
    docSlots: ['aadhaar', 'pan', 'caste', 'passbook'],
    fields: [
      { id: 'full_name', label: 'Applicant Full Name', type: 'text', required: true, autoFrom: ['aadhaar', 'pan', 'caste', 'passbook'] },
      { id: 'father_spouse_name', label: 'Father / Spouse Name', type: 'text', required: true, autoFrom: ['aadhaar', 'pan', 'caste'] },
      { id: 'dob', label: 'Date of Birth (DD/MM/YYYY)', type: 'text', required: true, autoFrom: ['aadhaar', 'pan'] },
      { id: 'aadhaar_number', label: 'Aadhaar Number', type: 'aadhaar', required: true, autoFrom: ['aadhaar'] },
      { id: 'pan_number', label: 'PAN Number', type: 'pan', required: false, autoFrom: ['pan'] },
      { id: 'caste_category', label: 'Caste / Category', type: 'text', required: false, autoFrom: ['caste'] },
      { id: 'bank_account', label: 'Bank Account Number', type: 'bank', required: true, autoFrom: ['passbook'] },
      { id: 'ifsc_code', label: 'IFSC Code', type: 'text', required: true, autoFrom: ['passbook'] },
      { id: 'address', label: 'Residential Address', type: 'text', required: true, autoFrom: ['aadhaar', 'caste'] },
      { id: 'mobile_number', label: 'Mobile Number', type: 'text', required: true, autoFrom: ['passbook'] },
    ],
  };
}

/**
 * Clean 2-stage flow at `/doc-fill`:
 * Stage 1 ('docs'): Focused document/form PDF selection + OCR + mismatch resolution.
 * Stage 2 ('fill'): Redirects into clean Form Fill split view carrying all OCR-extracted values & PDF preview.
 */
export default function DocumentFillPage({
  backendUrl = 'http://127.0.0.1:8000',
  selectedScheme,
  initialLanguage,
  resetToken = 0,
  onBackToSchemes,
  onProceedToFormFill,
}) {
  const [lang, setLang] = useState(() => initialLanguage || getSavedLanguage());
  const [stage, setStage] = useState('docs'); // 'docs' | 'fill'
  const [schemeSchema, setSchemeSchema] = useState(() => buildFallbackSchema(selectedScheme));
  const [documents, setDocuments] = useState({});
  const [photoDataUrl, setPhotoDataUrl] = useState('');
  const [customPdf, setCustomPdf] = useState(null);
  const [values, setValues] = useState({});
  const [provenance, setProvenance] = useState({});
  const [langPromptNotice, setLangPromptNotice] = useState('');

  const prevSchemeIdRef = useRef(selectedScheme?.id || '');
  const valuesRef = useRef(values);
  const provenanceRef = useRef(provenance);
  const schemeSchemaRef = useRef(schemeSchema);

  useEffect(() => {
    valuesRef.current = values;
    provenanceRef.current = provenance;
    schemeSchemaRef.current = schemeSchema;
  }, [values, provenance, schemeSchema]);

  useEffect(() => {
    if (initialLanguage) setLang(initialLanguage);
  }, [initialLanguage]);

  useEffect(() => {
    setSavedLanguage(lang);
  }, [lang]);

  useEffect(() => {
    if (resetToken > 0) {
      setStage('docs');
      setDocuments({});
      setPhotoDataUrl('');
      setCustomPdf(null);
      setValues({});
      setProvenance({});
      setLangPromptNotice('');
    }
  }, [resetToken]);

  async function triggerLanguagePrompt(targetLang = lang, targetSchemeName = schemeSchema?.name) {
    const promptText = `${t(targetLang, 'uploadTitle')} — ${targetSchemeName || 'GramSetu'}`;
    const res = await speakLocalized(promptText, targetLang);
    if (!res.spoken && res.reason === 'voice_unavailable') {
      setLangPromptNotice(t(targetLang, 'voiceMissingWarn'));
    } else {
      setLangPromptNotice('');
    }
  }

  useEffect(() => {
    const targetId = selectedScheme?.id || 'gruha-lakshmi';
    let active = true;
    const isNewScheme = prevSchemeIdRef.current !== targetId;
    prevSchemeIdRef.current = targetId;

    const initialFallback = buildFallbackSchema(selectedScheme);
    setSchemeSchema(initialFallback);
    if (isNewScheme) {
      setStage('docs');
      setCustomPdf(null);
      setDocuments({});
      setValues({});
      setProvenance({});
    }

    (async () => {
      try {
        const resp = await fetch(`${backendUrl}/api/collect-form`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ scheme_id: targetId }),
        });
        if (resp.ok) {
          const data = await resp.json();
          if (active && data?.scheme) {
            setSchemeSchema(data.scheme);
            void triggerLanguagePrompt(lang, data.scheme.name);
            return;
          }
        }
      } catch {
        // Fallback schema already set cleanly
      }
      if (active) {
        void triggerLanguagePrompt(lang, initialFallback.name);
      }
    })();

    return () => {
      active = false;
    };
  }, [selectedScheme?.id, selectedScheme?.nonce, backendUrl]);

  function handleDocumentsUpdated(nextDocs) {
    setDocuments(nextDocs);
    const mapped = mapDocumentsToSchemeFields(
      schemeSchemaRef.current,
      nextDocs,
      valuesRef.current,
      provenanceRef.current,
    );
    setValues(mapped.values);
    setProvenance(mapped.provenance);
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

  function handleProceedToFormFill() {
    const mapped = mapDocumentsToSchemeFields(
      schemeSchemaRef.current,
      documents,
      valuesRef.current,
      provenanceRef.current,
    );
    setValues(mapped.values);
    setProvenance(mapped.provenance);
    if (onProceedToFormFill) {
      onProceedToFormFill({
        scheme: schemeSchemaRef.current,
        values: mapped.values,
        provenance: mapped.provenance,
        documents,
        photoDataUrl,
        lang,
      });
      return;
    }
    setStage('fill');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  return (
    <div className="gs-tab-stack gs-docfill-page">
      <section className="gs-card gs-assistant-topbar">
        <div className="gs-assistant-top-info">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 4 }}>
              <button type="button" className="gs-btn-secondary" onClick={onBackToSchemes}>
                <ArrowLeft size={15} />
                <span>Back to Schemes</span>
              </button>
              {stage === 'fill' && (
                <button type="button" className="gs-btn-secondary" onClick={() => setStage('docs')}>
                  <ArrowLeft size={15} />
                  <span>Back to Documents</span>
                </button>
              )}
              <span className="gs-pill-soft">Sakala SLA: {schemeSchema.sla_days || 21} Days</span>
            </div>
            <h2>
              {schemeSchema.name} — {stage === 'docs' ? 'Documents & Form Selection' : 'Form Fill'}
            </h2>
            <span className="gs-muted-sm">
              <Lock size={12} style={{ verticalAlign: 'middle' }} /> Zero-Disk PII · Active Language: <strong>{lang}</strong>
            </span>
          </div>

          {stage === 'docs' && (
            <div className="gs-lang-row" role="group" aria-label="Select Language" style={{ marginBottom: 0 }}>
              <Globe size={16} style={{ alignSelf: 'center', color: '#2563EB' }} />
              {SUPPORTED_LANGUAGES.map(item => (
                <button
                  key={item.code}
                  type="button"
                  data-docfill-lang={item.code}
                  className={`gs-chip-btn ${lang === item.code ? 'active' : ''}`}
                  onClick={() => {
                    setLang(item.code);
                    void triggerLanguagePrompt(item.code, schemeSchema.name);
                  }}
                >
                  <span>{item.nativeLabel}</span>
                </button>
              ))}
              <button
                type="button"
                className="gs-chip-btn"
                onClick={() => void triggerLanguagePrompt(lang, schemeSchema.name)}
              >
                <Volume2 size={14} />
                <span>Speak Prompt</span>
              </button>
            </div>
          )}
        </div>
        {langPromptNotice && <div className="gs-banner-amber">{langPromptNotice}</div>}
      </section>

      {stage === 'docs' ? (
        <DocumentUploader
          lang={lang}
          backendUrl={backendUrl}
          scheme={schemeSchema}
          documents={documents}
          onDocumentsChange={handleDocumentsUpdated}
          photoDataUrl={photoDataUrl}
          onPhotoChange={setPhotoDataUrl}
          onConfirmAndAutoFill={handleProceedToFormFill}
          onSkipDocsToVoice={handleProceedToFormFill}
          onResolveMismatch={handleResolveMismatch}
          confirmBtnLabel="Continue to Form Fill →"
        />
      ) : (
        <SchemeFormFiller
          lang={lang}
          onLangChange={nextLang => {
            setLang(nextLang);
            void triggerLanguagePrompt(nextLang, schemeSchema.name);
          }}
          backendUrl={backendUrl}
          scheme={schemeSchema}
          values={values}
          provenance={provenance}
          photoDataUrl={photoDataUrl}
          customPdf={customPdf}
          onCustomPdfChange={setCustomPdf}
          onFieldChange={handleFieldChange}
          onBackToDocs={() => setStage('docs')}
          hideStatusCard
          pdfOnLeft
        />
      )}
    </div>
  );
}
