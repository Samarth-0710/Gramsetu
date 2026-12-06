import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  ClipboardCheck,
  ExternalLink,
  FileDown,
  FileText,
  FileUp,
  Mic,
  MicOff,
  Send,
  ShieldAlert,
  Sparkles,
  Volume2,
} from 'lucide-react';
import { SUPPORTED_LANGUAGES, t } from '../../utils/i18nDictionary.js';
import { DEFAULT_SUBMIT_NOTIFY_PHONE, sendFormSubmittedNotification } from '../../utils/notifyHelper.js';
import { downloadApplicationKitPDF } from '../../utils/pdfGenerator.js';
import {
  base64ToUint8Array,
  detectDynamicBoxesIfNeeded,
  renderOriginalCalibratedOrDynamicPdf,
} from '../../utils/pdfFillerBridge.js';
import { speakLocalized, startRecognitionOnce } from '../../utils/speechUtils.js';

export default function SchemeFormFiller({
  lang,
  onLangChange,
  backendUrl,
  scheme,
  values,
  provenance,
  photoDataUrl,
  customPdf,
  onCustomPdfChange,
  onFieldChange,
  onGoToReview,
  onBackToDocs,
  renderDocsNode,
  hideStatusCard = false,
  pdfOnLeft = false,
}) {
  const [focusedFieldId, setFocusedFieldId] = useState('');
  const [listeningFieldId, setListeningFieldId] = useState('');
  const [guidedVoiceActive, setGuidedVoiceActive] = useState(false);
  const [micStatus, setMicStatus] = useState('Microphone off');
  const [voiceCaption, setVoiceCaption] = useState('');
  const [guidedQueueState, setGuidedQueueState] = useState([]);
  const [ttsNotice, setTtsNotice] = useState('');
  const [pdfPreviews, setPdfPreviews] = useState([]);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [notifyStatus, setNotifyStatus] = useState('');
  const [notifyError, setNotifyError] = useState('');
  const [pdfError, setPdfError] = useState('');
  const inputRefs = useRef({});
  const stopListeningRef = useRef(null);
  const guidedActiveRef = useRef(false);

  const fields = scheme?.fields || [];
  const autoFilledFields = fields.filter(f => provenance?.[f.id]?.kind === 'auto' && String(values?.[f.id] || '').trim());
  const portalFields = fields.filter(f => f.portalVerification);
  const stillRequiredFields = fields.filter(
    f => f.required && !f.portalVerification && !String(values?.[f.id] || '').trim(),
  );
  const remainingFields = fields.filter(
    f => !f.portalVerification && !String(values?.[f.id] || '').trim(),
  );
  const populatedFields = fields.filter(
    f => !f.portalVerification && Boolean(String(values?.[f.id] || '').trim()),
  );
  // Keep user-edited/unfilled fields cleanly above OCR-auto-filled fields so typing never jumps DOM nodes
  const manualOrUnfilledFields = fields.filter(
    f => !f.portalVerification && provenance?.[f.id]?.kind !== 'auto',
  );
  const ocrPopulatedFields = fields.filter(
    f => !f.portalVerification && provenance?.[f.id]?.kind === 'auto' && Boolean(String(values?.[f.id] || '').trim()),
  );
  const orderedFields = pdfOnLeft
    ? [...manualOrUnfilledFields, ...ocrPopulatedFields, ...portalFields]
    : fields;

  useEffect(() => {
    guidedActiveRef.current = guidedVoiceActive;
    return () => {
      if (!guidedActiveRef.current) stopListeningRef.current?.();
    };
  }, [guidedVoiceActive]);

  useEffect(() => {
    return () => {
      guidedActiveRef.current = false;
      stopListeningRef.current?.();
    };
  }, []);

  function buildPdfFillEndpointAndPayload(renderPreviews) {
    if (customPdf?.pdf_base64) {
      const widgetValues = {};
      const widgetNamesSet = new Set((customPdf.widgets || []).map(w => w.field_name));
      const placements = [];
      for (const f of fields) {
        const v = values?.[f.id];
        if (!v || !String(v).trim()) continue;
        if (f.widgetName) widgetValues[f.widgetName] = String(v).trim();
        // Only send template overlay coordinates if this custom PDF matches scheme's AcroForm template widgets
        if (f.pdf && widgetNamesSet.has(f.widgetName)) {
          placements.push({ id: f.id, widgetName: f.widgetName || '', value: String(v).trim(), ...f.pdf });
        }
      }
      return {
        url: `${backendUrl}/fill-pdf${renderPreviews ? '' : '?download=1'}`,
        outFilename: customPdf.filename.replace(/\.pdf$/i, '') + '_Filled.pdf',
        body: {
          pdf_base64: customPdf.pdf_base64,
          fields: widgetValues,
          placements,
          photo_base64: photoDataUrl || null,
          photo_box: widgetNamesSet.size > 0 ? scheme.photoBox || null : null,
          render_previews: renderPreviews,
        },
      };
    }
    return {
      url: `${backendUrl}/api/fill-official-pdf/${scheme.id}${renderPreviews ? '' : '?download=1'}`,
      outFilename: scheme.official_pdf_filename || `${scheme.id}_Filled.pdf`,
      body: {
        values,
        photo_base64: photoDataUrl || null,
        render_previews: renderPreviews,
      },
    };
  }

  // Live side-by-side PDF stamp preview (calibrated PM-KISAN / dynamic boxes / AcroForm)
  useEffect(() => {
    if (!scheme?.id) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      setPdfLoading(true);
      setPdfError('');
      try {
        if (customPdf?.pdf_base64 && (customPdf.isCalibrated || customPdf.dynamicFields?.length)) {
          const bytes = base64ToUint8Array(customPdf.pdf_base64);
          const rendered = await renderOriginalCalibratedOrDynamicPdf({
            pdfBytes: bytes,
            values,
            isCalibrated: customPdf.isCalibrated,
            dynamicFields: customPdf.dynamicFields,
            renderPreviews: true,
          });
          if (!cancelled && rendered?.previewPages?.length) {
            setPdfPreviews(rendered.previewPages);
            setPdfLoading(false);
            return;
          }
        }

        const { url, body } = buildPdfFillEndpointAndPayload(true);
        const resp = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });

        if (!resp.ok) {
          const msg = await resp.text();
          let readable = msg || `PDF service error (${resp.status})`;
          try {
            const parsed = JSON.parse(msg);
            if (parsed?.detail) readable = String(parsed.detail);
          } catch {
            // keep raw text if non-JSON
          }
          if (resp.status === 503 || /8001|connection attempts failed/i.test(readable)) {
            readable =
              'PDF preview requires the OCR helper on port 8001 (run: cd backend && ./.venv-ocr/bin/uvicorn ocr_service:app --port 8001). You can still select files, fill fields by voice/keyboard, and download the filled PDF.';
          }
          throw new Error(readable);
        }
        const data = await resp.json();
        if (!cancelled) {
          setPdfPreviews(data.preview_pages || []);
        }
      } catch (err) {
        if (!cancelled) {
          setPdfError(err.message || 'Could not render live PDF preview.');
        }
      } finally {
        if (!cancelled) setPdfLoading(false);
      }
    }, 240);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [scheme?.id, values, photoDataUrl, customPdf?.pdf_base64, customPdf?.isCalibrated, customPdf?.dynamicFields, backendUrl]);

  async function handleCustomPdfUpload(file) {
    if (!file) return;
    setPdfError('');
    setPdfLoading(true);
    try {
      const form = new FormData();
      form.append('file', file);
      const inspectResp = await fetch(`${backendUrl}/inspect-pdf`, { method: 'POST', body: form }).catch(() => null);
      const inspectData = inspectResp && inspectResp.ok ? await inspectResp.json() : {};
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let binary = '';
      for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
      const pdf_base64 = btoa(binary);
      const { isCalibrated, dynamicFields } = await detectDynamicBoxesIfNeeded(bytes, inspectData.widgets || []);
      onCustomPdfChange?.({
        filename: file.name,
        pdf_base64,
        is_fillable: Boolean(inspectData.is_fillable),
        widget_count: inspectData.widget_count || 0,
        widgets: inspectData.widgets || [],
        isCalibrated,
        dynamicFields,
      });
    } catch (err) {
      setPdfError(err?.message || 'Failed to load custom PDF.');
      setPdfLoading(false);
    }
  }

  async function handleDownloadFilledPdf() {
    if (!scheme?.id) return false;
    setPdfError('');
    setDownloadingPdf(true);
    try {
      if (customPdf?.pdf_base64 && (customPdf.isCalibrated || customPdf.dynamicFields?.length)) {
        const bytes = base64ToUint8Array(customPdf.pdf_base64);
        const rendered = await renderOriginalCalibratedOrDynamicPdf({
          pdfBytes: bytes,
          values,
          isCalibrated: customPdf.isCalibrated,
          dynamicFields: customPdf.dynamicFields,
          renderPreviews: false,
        });
        if (rendered?.pdfBytes) {
          const blobUrl = URL.createObjectURL(new Blob([rendered.pdfBytes], { type: 'application/pdf' }));
          const link = document.createElement('a');
          link.href = blobUrl;
          link.download = customPdf.filename.replace(/\.pdf$/i, '') + '_Filled.pdf';
          link.click();
          setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);
          return true;
        }
      }

      const { url, outFilename, body } = buildPdfFillEndpointAndPayload(false);
      const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!resp.ok) throw new Error(await resp.text());
      const blob = await resp.blob();
      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = outFilename;
      link.click();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);
      return true;
    } catch {
      // Fallback to client-side filled PDF kit if the Python PDF service (port 8001) is offline
      await downloadApplicationKitPDF({
        scheme,
        values,
        provenance,
        documents: {},
        photoDataUrl,
      });
      return true;
    } finally {
      setDownloadingPdf(false);
    }
  }

  async function handleSubmitAndNotify() {
    setNotifyError('');
    setSubmitting(true);
    try {
      await handleDownloadFilledPdf();
      const filledSummary = fields
        .filter(f => String(values?.[f.id] || '').trim())
        .slice(0, 4)
        .map(f => `${f.label}: ${f.id === 'aadhaar_number' ? 'XXXX-' + String(values[f.id]).slice(-4) : values[f.id]}`)
        .join(', ');
      const payload = await sendFormSubmittedNotification({
        backendUrl,
        phone: DEFAULT_SUBMIT_NOTIFY_PHONE,
        channel: 'whatsapp',
        schemeName: scheme.name,
        slaDays: scheme.sla_days || 21,
        formSummary: filledSummary,
      });
      setNotifyStatus(
        payload?.message ||
          `Notification sent to ${payload?.phone || `+91${DEFAULT_SUBMIT_NOTIFY_PHONE}`} (${payload?.delivery_mode || payload?.channel || 'whatsapp'}${payload?.sid ? ` · SID: ${payload.sid}` : ''}).`,
      );
    } catch (err) {
      setNotifyError(`Form submitted, but notification to +91${DEFAULT_SUBMIT_NOTIFY_PHONE} reported: ${err?.message || 'error'}`);
    } finally {
      setSubmitting(false);
    }
  }

  function normalizeVoiceValueForField(field, text) {
    const clean = String(text || '').trim();
    if (!clean || field.type !== 'select' || !Array.isArray(field.options)) return clean;
    const exact = field.options.find(opt => opt.toLowerCase() === clean.toLowerCase());
    if (exact) return exact;
    if (field.id === 'gender') {
      if (/\bfemale\b|\bwoman\b|\bgirl\b|ಮಹಿಳೆ|महिला/i.test(clean)) return 'Female';
      if (/\bmale\b|\bman\b|\bboy\b|ಪುರುಷ|पुरुष/i.test(clean)) return 'Male';
      if (/\btrans/i.test(clean)) return 'Transgender';
    }
    return field.options.find(opt => clean.toLowerCase().includes(opt.toLowerCase())) || clean;
  }

  async function askAndListenForField(field, { chainNext = false, currentQueue = [] } = {}) {
    setFocusedFieldId(field.id);
    inputRefs.current[field.id]?.focus();
    setTtsNotice('');

    const promptText = `${t(lang, 'voiceAskFieldPrefix')} ${field.label}`;
    setVoiceCaption(promptText);
    setMicStatus(`Speaking prompt (${lang})...`);
    const speakRes = await speakLocalized(promptText, lang);
    if (!speakRes.spoken && speakRes.reason === 'voice_unavailable') {
      setTtsNotice(`${t(lang, 'voiceMissingWarn')} (${promptText})`);
    }

    if (chainNext && !guidedActiveRef.current) {
      setMicStatus('Microphone off');
      return;
    }

    setListeningFieldId(field.id);
    setGuidedQueueState(currentQueue);
    setMicStatus(`Listening (${lang}) · microphone on`);
    let captured = false;
    stopListeningRef.current = startRecognitionOnce({
      locale: lang,
      onInterim: text => {
        setVoiceCaption(`Hearing: "${text}"`);
        onFieldChange(field.id, normalizeVoiceValueForField(field, text), 'voice');
      },
      onResult: text => {
        captured = true;
        setVoiceCaption(`${field.label}: "${text}"`);
        onFieldChange(field.id, normalizeVoiceValueForField(field, text), 'voice');
      },
      onError: errCode => {
        setMicStatus(`Microphone off · ${errCode || 'stopped'}`);
      },
      onEnd: () => {
        setListeningFieldId('');
        if (chainNext && guidedActiveRef.current) {
          const remaining = captured ? currentQueue.slice(1) : currentQueue;
          setGuidedQueueState(remaining);
          if (remaining.length && captured) {
            void askAndListenForField(remaining[0], { chainNext: true, currentQueue: remaining });
          } else {
            guidedActiveRef.current = false;
            setGuidedVoiceActive(false);
            setMicStatus('Microphone off');
          }
        } else {
          setMicStatus('Microphone off');
        }
      },
    });
  }

  async function handleAskLanguageAloud() {
    setTtsNotice('');
    const prompt = 'Choose a language: English, Kannada, Telugu, Hindi, or Tamil.';
    setVoiceCaption(prompt);
    setMicStatus(`Speaking prompt (${lang})...`);
    await speakLocalized(prompt, lang);
    setMicStatus(`Listening (${lang}) · microphone on`);
    stopListeningRef.current?.();
    stopListeningRef.current = startRecognitionOnce({
      locale: lang,
      onInterim: text => setVoiceCaption(`Hearing language: "${text}"`),
      onResult: text => {
        const lower = text.toLowerCase();
        let next = lang;
        if (/kannada|ಕನ್ನಡ/i.test(lower)) next = 'kn-IN';
        else if (/telugu|తెలుగు/i.test(lower)) next = 'te-IN';
        else if (/hindi|हिन्दी|हिंदी/i.test(lower)) next = 'hi-IN';
        else if (/tamil|தமிழ்/i.test(lower)) next = 'ta-IN';
        else if (/english|ಅಂಗ್ಲ/i.test(lower)) next = 'en-IN';
        setVoiceCaption(`Language selected: ${next}`);
        onLangChange?.(next);
      },
      onError: errCode => setMicStatus(`Microphone off · ${errCode || 'stopped'}`),
      onEnd: () => setMicStatus('Microphone off'),
    });
  }

  function handleSkipCurrentVoiceField() {
    if (!guidedVoiceActive || guidedQueueState.length <= 1) {
      guidedActiveRef.current = false;
      setGuidedVoiceActive(false);
      stopListeningRef.current?.();
      setMicStatus('Microphone off');
      return;
    }
    stopListeningRef.current?.();
    const nextQueue = guidedQueueState.slice(1);
    setGuidedQueueState(nextQueue);
    void askAndListenForField(nextQueue[0], { chainNext: true, currentQueue: nextQueue });
  }

  function handleToggleGuidedVoice() {
    if (guidedVoiceActive) {
      guidedActiveRef.current = false;
      setGuidedVoiceActive(false);
      setGuidedQueueState([]);
      setMicStatus('Microphone off');
      stopListeningRef.current?.();
      setListeningFieldId('');
      return;
    }
    const queue = fields.filter(f => !f.portalVerification && (!String(values?.[f.id] || '').trim()));
    if (!queue.length) {
      setTtsNotice('All form fields are already filled. Click Download Filled Form (PDF) or Submit.');
      return;
    }
    guidedActiveRef.current = true;
    setGuidedVoiceActive(true);
    setGuidedQueueState(queue);
    void askAndListenForField(queue[0], { chainNext: true, currentQueue: queue });
  }

  function focusFieldPill(field) {
    setFocusedFieldId(field.id);
    const el = inputRefs.current[field.id];
    if (el) {
      el.focus();
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }

  const customPdfChooser = (
    <div className="gs-file-select-pane">
      <label className="gs-file-select-item">
        <strong>1. Select Scheme Form (.pdf)</strong>
        <input
          type="file"
          accept=".pdf,application/pdf"
          className="gs-file-native-input"
          aria-label="Choose Scheme PDF file"
          onChange={e => void handleCustomPdfUpload(e.target.files?.[0])}
        />
        {customPdf?.filename && (
          <span className="gs-status-chip ok">Selected: {customPdf.filename}</span>
        )}
      </label>
    </div>
  );

  const supportingManualFields = fields.filter(
    f => !f.portalVerification && !provenance?.[f.id]?.kind?.startsWith('auto') && String(values?.[f.id] || '').trim(),
  );

  const actionControls = (
    <div className="gs-formfill-actions" style={{ flexWrap: 'wrap' }}>
      <button
        type="button"
        className={`gs-btn-secondary ${guidedVoiceActive ? 'gs-listening-btn' : ''}`}
        onClick={handleToggleGuidedVoice}
      >
        {guidedVoiceActive ? <MicOff size={16} /> : <Mic size={16} />}
        <span>{guidedVoiceActive ? 'Stop Voice Fill' : 'Start Step-by-Step Voice Fill'}</span>
      </button>
      <button
        type="button"
        className="gs-btn-secondary"
        disabled={downloadingPdf}
        onClick={() => void handleDownloadFilledPdf()}
      >
        <FileDown size={16} />
        <span>{downloadingPdf ? 'Preparing PDF…' : 'Download Filled Form (PDF)'}</span>
      </button>
      <button
        type="button"
        className="gs-btn-primary"
        disabled={submitting || downloadingPdf}
        onClick={() => void handleSubmitAndNotify()}
      >
        <Send size={16} />
        <span>{submitting ? 'Submitting…' : 'Submit'}</span>
      </button>
      {onGoToReview && (
        <button
          type="button"
          className="gs-btn-secondary"
          onClick={onGoToReview}
        >
          <ClipboardCheck size={17} />
          <span>{t(lang, 'reviewBtn')}</span>
        </button>
      )}
    </div>
  );

  const pdfPreviewSection = (
    <section className="gs-card gs-live-pdf-panel">
      <div className="gs-section-title-row">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <FileText size={18} />
          <h4>Live Official PDF Preview</h4>
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
          <label className="gs-upload-label">
            <FileUp size={14} />
            <span>Upload Scheme Form (.pdf)</span>
            <input
              type="file"
              accept=".pdf,application/pdf"
              className="gs-hidden-input"
              onChange={e => void handleCustomPdfUpload(e.target.files?.[0])}
            />
          </label>
          <span className="gs-pill-soft">
            {pdfLoading
              ? 'Stamping PDF…'
              : customPdf?.filename
                ? `Custom: ${customPdf.filename}`
                : scheme.is_fillable_pdf
                  ? 'AcroForm + Photo'
                  : 'Prep Sheet + Photo'}
          </span>
        </div>
      </div>

      {pdfError && <div className="gs-banner-error">{pdfError}</div>}

      <div className="gs-pdf-preview-stack">
        {pdfPreviews.map((src, idx) => (
          <img
            key={idx}
            src={src}
            alt={`Official form preview page ${idx + 1}`}
            className="gs-pdf-preview-img"
          />
        ))}
        {!pdfPreviews.length && !pdfLoading && !pdfError && (
          <p className="gs-muted">Upload a scheme PDF or fill fields on the right to preview the stamped form.</p>
        )}
      </div>
    </section>
  );

  const formFieldsSection = (
    <section className="gs-card">
      <div className="gs-section-title-row" style={{ flexWrap: 'wrap', gap: 10 }}>
        <div>
          <h4>
            {pdfOnLeft
              ? `Remaining & Extracted Fields (${remainingFields.length} left · ${populatedFields.length} filled)`
              : 'Interactive Voice & Keyboard Fields'}
          </h4>
          {pdfOnLeft && (
            <span className="gs-muted-sm">
              Fill remaining fields via Voice or typing; OCR-filled fields stay populated unless edited.
            </span>
          )}
        </div>
        {!pdfOnLeft && onBackToDocs && (
          <button type="button" className="gs-btn-secondary" onClick={onBackToDocs}>
            ← Documents
          </button>
        )}
      </div>

      {hideStatusCard && (
        <div className="gs-guided-voice-box">
          <div className="gs-section-title-row" style={{ marginBottom: 6 }}>
            <strong>Guided application — Choose a language / ಭಾಷೆಯನ್ನು ಆಯ್ಕೆಮಾಡಿ</strong>
            <span className={`gs-mic-status ${micStatus.includes('microphone on') ? 'listening' : ''}`} role="status">
              {micStatus}
            </span>
          </div>

          <div className="gs-lang-row" style={{ marginBottom: 8 }}>
            {SUPPORTED_LANGUAGES.map(item => (
              <button
                key={item.code}
                type="button"
                className={`gs-chip-btn ${lang === item.code ? 'active' : ''}`}
                onClick={() => {
                  onLangChange?.(item.code);
                  if (guidedVoiceActive && guidedQueueState[0]) {
                    stopListeningRef.current?.();
                    void askAndListenForField(guidedQueueState[0], { chainNext: true, currentQueue: guidedQueueState });
                  }
                }}
              >
                <span>{item.nativeLabel}</span>
              </button>
            ))}
            <button
              type="button"
              className="gs-chip-btn"
              onClick={() => void handleAskLanguageAloud()}
            >
              <Volume2 size={14} />
              <span>Ask language aloud</span>
            </button>
          </div>

          <div className="gs-guided-progress-row">
            <progress
              className="gs-guided-progress"
              max={Math.max(1, populatedFields.length + remainingFields.length)}
              value={populatedFields.length}
            />
            <span className="gs-muted-sm">
              {populatedFields.length} of {populatedFields.length + remainingFields.length} fields filled ({remainingFields.length} remaining)
            </span>
          </div>

          {voiceCaption && (
            <div className="gs-guided-caption" role="status">
              {voiceCaption}
            </div>
          )}

          <div style={{ marginTop: 10 }}>
            <div className="gs-formfill-actions" style={{ flexWrap: 'wrap' }}>
              {actionControls}
              {guidedVoiceActive && remainingFields.length > 1 && (
                <button type="button" className="gs-btn-secondary" onClick={handleSkipCurrentVoiceField}>
                  Skip Field →
                </button>
              )}
            </div>
          </div>

          {notifyStatus && (
            <div className="gs-banner-success" style={{ marginTop: 10 }} role="status">
              <strong>Notification Sent to +91{DEFAULT_SUBMIT_NOTIFY_PHONE}:</strong>
              <span>{notifyStatus}</span>
            </div>
          )}
          {notifyError && <div className="gs-banner-amber" style={{ marginTop: 10 }}>{notifyError}</div>}
        </div>
      )}

      <div className="gs-form-fields-stack">
        {orderedFields.map(field => {
          const val = values?.[field.id] || '';
          const prov = provenance?.[field.id];
          const isFocused = focusedFieldId === field.id;
          const isListening = listeningFieldId === field.id;

          if (field.portalVerification && field.type === 'portal') {
            return (
              <div key={field.id} className="gs-portal-field-box">
                <div>
                  <strong>{field.label}</strong>
                  <span className="gs-muted-sm">Completed live on the official portal with OTP / CAPTCHA.</span>
                </div>
                <a
                  href={scheme.official_portal_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="gs-btn-secondary"
                >
                  <span>Portal</span>
                  <ExternalLink size={14} />
                </a>
              </div>
            );
          }

          return (
            <div key={field.id} className={`gs-assistant-field ${isFocused ? 'focused' : ''}`}>
              <div className="gs-assistant-field-head">
                <label htmlFor={`sa-input-${field.id}`} className="gs-label">
                  {field.label} {field.required && <span className="gs-req-star">*</span>}
                </label>
                {prov?.label ? (
                  <span className={`gs-prov-badge ${prov.kind === 'auto' ? 'auto' : 'manual'}`}>
                    <Sparkles size={11} /> {prov.label}
                  </span>
                ) : (
                  <span className="gs-status-chip warn">Remaining · Voice or Type</span>
                )}
              </div>

              <div className="gs-assistant-field-input-row">
                {field.type === 'select' && Array.isArray(field.options) ? (
                  <select
                    id={`sa-input-${field.id}`}
                    ref={el => { inputRefs.current[field.id] = el; }}
                    className="gs-input"
                    value={
                      field.options.find(opt => opt.toLowerCase() === String(val).trim().toLowerCase()) || val
                    }
                    onFocus={() => setFocusedFieldId(field.id)}
                    onChange={e => onFieldChange(field.id, e.target.value, 'manual')}
                  >
                    <option value="">Select…</option>
                    {field.options.map(opt => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </select>
                ) : (
                  <input
                    id={`sa-input-${field.id}`}
                    ref={el => { inputRefs.current[field.id] = el; }}
                    type="text"
                    className="gs-input"
                    value={val}
                    placeholder={`Enter ${field.label}`}
                    onFocus={() => setFocusedFieldId(field.id)}
                    onChange={e => onFieldChange(field.id, e.target.value, 'manual')}
                  />
                )}

                <button
                  type="button"
                  className={`gs-mic-mini-btn ${isListening ? 'listening' : ''}`}
                  title={t(lang, 'askByVoice')}
                  aria-label={`Speak ${field.label}`}
                  onClick={() => void askAndListenForField(field)}
                >
                  {isListening ? <MicOff size={16} /> : <Mic size={16} />}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );

  return (
    <div className="gs-tab-stack">
      {renderDocsNode && renderDocsNode(customPdfChooser)}

      {/* Optional Application Form Status Summary Panel (omitted on /doc-fill) */}
      {!hideStatusCard && (
        <section className="gs-card gs-card-hero">
          <div className="gs-section-title-row">
            <div>
              <h3>Application Form Status — {scheme.name}</h3>
              <p className="gs-muted">
                {autoFilledFields.length} auto-filled from documents · {stillRequiredFields.length} required fields remaining
              </p>
            </div>
            {actionControls}
          </div>
          {notifyStatus && (
            <div className="gs-banner-success" style={{ marginBottom: 10 }} role="status">
              <strong>Notification Sent to +91{DEFAULT_SUBMIT_NOTIFY_PHONE}:</strong>
              <span>{notifyStatus}</span>
            </div>
          )}
          {notifyError && <div className="gs-banner-amber" style={{ marginBottom: 10 }}>{notifyError}</div>}

          <div className="gs-status-buckets">
            <div className="gs-status-bucket ok">
              <strong>{t(lang, 'autoFilledGroup')} ({autoFilledFields.length})</strong>
              <div className="gs-doc-chips">
                {autoFilledFields.map(f => (
                  <span key={f.id} className="gs-status-chip ok">
                    <CheckCircle2 size={12} /> {f.label}
                  </span>
                ))}
                {!autoFilledFields.length && <span className="gs-muted-sm">No documents uploaded — fill step-by-step via voice or keyboard below.</span>}
              </div>
            </div>

            <div className="gs-status-bucket">
              <strong>{t(lang, 'photoStatusLabel')}</strong>
              <div>
                <span className={`gs-status-chip ${photoDataUrl ? 'ok' : 'warn'}`}>
                  <Camera size={12} /> {photoDataUrl ? 'Cropped Photo Attached ✓' : 'Optional / Not Attached'}
                </span>
              </div>
            </div>

            <div className="gs-status-bucket warn">
              <strong>{t(lang, 'stillRequiredGroup')} ({stillRequiredFields.length})</strong>
              <div className="gs-doc-chips">
                {stillRequiredFields.map(f => (
                  <button
                    key={f.id}
                    type="button"
                    className="gs-pill-clickable"
                    onClick={() => focusFieldPill(f)}
                  >
                    + {f.label}
                  </button>
                ))}
                {!stillRequiredFields.length && (
                  <span className="gs-status-chip ok">All non-portal required fields completed ✓</span>
                )}
              </div>
            </div>

            <div className="gs-status-bucket">
              <strong>{t(lang, 'supportingDocGroup')} ({supportingManualFields.length})</strong>
              <div className="gs-doc-chips">
                {supportingManualFields.map(f => (
                  <span key={f.id} className="gs-status-chip">{f.label}</span>
                ))}
                {!supportingManualFields.length && <span className="gs-muted-sm">Voice or manually entered fields appear here.</span>}
              </div>
            </div>

            {portalFields.length > 0 && (
              <div className="gs-status-bucket portal">
                <strong>{t(lang, 'portalVerifyGroup')} ({portalFields.length})</strong>
                <div className="gs-doc-chips">
                  {portalFields.map(f => (
                    <span key={f.id} className="gs-status-chip portal">
                      <ShieldAlert size={12} /> {f.label}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {ttsNotice && <div className="gs-banner-amber">{ttsNotice}</div>}

      {/* Side-by-Side PDF Preview & Form Inputs (PDF on Left when pdfOnLeft is enabled) */}
      <div id="docfill-form-fields" className={`gs-side-by-side ${pdfOnLeft ? 'gs-side-by-side-pdf-left' : ''}`}>
        {pdfOnLeft ? (
          <>
            {pdfPreviewSection}
            {formFieldsSection}
          </>
        ) : (
          <>
            {formFieldsSection}
            {pdfPreviewSection}
          </>
        )}
      </div>
    </div>
  );
}
