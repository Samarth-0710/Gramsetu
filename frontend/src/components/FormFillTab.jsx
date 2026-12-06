import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, CheckCircle2, Mic, Send, ShieldCheck } from 'lucide-react';

export default function FormFillTab({
  selectedScheme,
  resetKey,
  formContext,
  autoNotifyStatus,
  prefillData,
  onBackToSchemes,
  onPrepareKit,
  onSendSubmittedAlert,
}) {
  const [iframeHeight, setIframeHeight] = useState(420);
  const iframeRef = useRef(null);

  useEffect(() => {
    const onMsg = event => {
      if (event.origin !== window.location.origin) return;
      if (event.data?.type === 'gramsetu:iframe-height' && Number(event.data.height) > 150) {
        setIframeHeight(Math.ceil(event.data.height));
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, []);

  function syncPrefillToIframe() {
    if (!prefillData || !iframeRef.current?.contentWindow) return;
    iframeRef.current.contentWindow.postMessage(
      { type: 'gramsetu:prefill', ...prefillData },
      window.location.origin,
    );
  }

  useEffect(() => {
    if (prefillData?.nonce) {
      syncPrefillToIframe();
    }
  }, [prefillData?.nonce]);

  const prefilledCount = Object.values(prefillData?.rawValues || {}).filter(v => String(v || '').trim()).length;

  return (
    <div className="gs-tab-stack gs-formfill-wrap">
      <div className="gs-formfill-bar">
        <div className="gs-formfill-info">
          <Mic size={18} />
          <div>
            <strong>
              Voice PDF Form Filler — {selectedScheme?.scheme_name || 'PM-KISAN & Custom PDFs'}
            </strong>
            <span className="gs-muted-sm">
              Integrated guided voice + any-PDF filler (English/Kannada, 10s no-voice re-prompt, Gemini cleanup, filled PDF download).
            </span>
          </div>
        </div>
        <div className="gs-formfill-actions">
          <button type="button" className="gs-btn-secondary" onClick={onBackToSchemes}>
            <ArrowLeft size={15} />
            <span>Schemes</span>
          </button>
          <button type="button" className="gs-btn-secondary" onClick={onPrepareKit}>
            <ShieldCheck size={15} />
            <span>Prepare Kit</span>
            <ArrowRight size={15} />
          </button>
          <button type="button" className="gs-btn-primary" onClick={() => onSendSubmittedAlert()}>
            <Send size={15} />
            <span>Notify Submission</span>
          </button>
        </div>
      </div>

      {(prefilledCount > 0 || prefillData?.photoDataUrl) && (
        <div className="gs-banner-success" role="status">
          <strong>
            OCR Data Pre-Filled ({prefilledCount} fields{prefillData?.photoDataUrl ? ' + Photo ✓' : ''}):
          </strong>
          <span>
            Uploaded document details{prefillData?.photoDataUrl ? ' and applicant photograph' : ''} are carried into Guided application below—choose English or ಕನ್ನಡ to answer only the remaining questions.
          </span>
        </div>
      )}

      {autoNotifyStatus && (
        <div
          className={/error|unable|failed/i.test(autoNotifyStatus) ? 'gs-banner-amber' : 'gs-banner-success'}
          role="status"
          style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}
        >
          <span><strong>Notification Status:</strong> {autoNotifyStatus}</span>
          <button type="button" className="gs-btn-secondary" onClick={onPrepareKit}>
            <span>Customize / Re-send in Shield &amp; Kit →</span>
          </button>
        </div>
      )}

      {formContext?.submittedFilename && (
        <div className="gs-form-submitted-banner" role="status">
          <div className="gs-form-submitted-text">
            <CheckCircle2 size={20} />
            <div>
              <strong>Filled PDF Ready: {formContext.submittedFilename}</strong>
              <span>{formContext.formSummary}</span>
            </div>
          </div>
          <button
            type="button"
            className="gs-btn-primary"
            onClick={() => onSendSubmittedAlert()}
          >
            <Send size={15} />
            <span>Re-send Alert to +91 9353134180</span>
          </button>
        </div>
      )}

      <div className="gs-iframe-shell">
        <iframe
          ref={iframeRef}
          key={resetKey}
          src="/voice-form.html"
          title="GramSetu Voice PDF Form Filler"
          className="gs-voice-iframe"
          style={{ height: `${iframeHeight}px` }}
          scrolling="no"
          allow="microphone"
          onLoad={syncPrefillToIframe}
        />
      </div>
    </div>
  );
}
