import React from 'react';
import { ArrowLeft, ArrowRight, CheckCircle2, Mic, Send, ShieldCheck } from 'lucide-react';

export default function FormFillTab({
  selectedScheme,
  resetKey,
  formContext,
  onBackToSchemes,
  onPrepareKit,
  onSendSubmittedAlert,
}) {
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
            <span>Send Form Submitted Message →</span>
          </button>
        </div>
      )}

      <div className="gs-iframe-shell">
        <iframe
          key={resetKey}
          src="/voice-form.html"
          title="GramSetu Voice PDF Form Filler"
          className="gs-voice-iframe"
          allow="microphone"
        />
      </div>
    </div>
  );
}
