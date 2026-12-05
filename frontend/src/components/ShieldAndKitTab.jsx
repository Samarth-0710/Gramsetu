import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileCheck2,
  Printer,
  QrCode,
  ShieldAlert,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import NotificationAlertsCard from './NotificationAlertsCard.jsx';
import {
  DOC_SLOTS,
  SAMPLE_ID_PRESETS,
  analyzeDocumentMismatches,
  buildFastTrackAffidavitText,
  extractDocumentClientSide,
} from '../utils/nameMismatch.js';

export default function ShieldAndKitTab({
  selectedScheme,
  docs,
  onDocsChange,
  affidavitGenerated,
  onGenerateAffidavit,
  formContext,
  backendUrl,
  onAlertResult,
}) {
  const [busySlot, setBusySlot] = useState('');
  const [ocrError, setOcrError] = useState('');

  const analysis = useMemo(() => analyzeDocumentMismatches(docs), [docs]);

  const affidavitText = useMemo(
    () =>
      buildFastTrackAffidavitText({
        schemeName: selectedScheme.scheme_name,
        slaDays: selectedScheme.sla_days,
        docs,
        analysis,
      }),
    [selectedScheme, docs, analysis],
  );

  async function handleFileUpload(slotKey, file) {
    if (!file) return;
    setOcrError('');
    setBusySlot(slotKey);
    try {
      const parsed = await extractDocumentClientSide(file);
      onDocsChange({ ...docs, [slotKey]: parsed });
    } catch (err) {
      setOcrError(err?.message || `Could not scan ${file.name} locally.`);
    } finally {
      setBusySlot('');
    }
  }

  function handleNameEdit(slotKey, newName) {
    const existing = docs[slotKey] || { sourceLabel: 'Manual entry', idMasked: 'Edited locally', rawText: '' };
    onDocsChange({
      ...docs,
      [slotKey]: { ...existing, name: newName },
    });
  }

  function downloadKitSummary() {
    const blob = new Blob([affidavitText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${selectedScheme.scheme_name.replace(/\s+/g, '_')}_GramaOne_FastTrack_Kit.txt`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  return (
    <div className="gs-tab-stack">
      <section className="gs-kit-context-bar">
        <div className="gs-kit-context-left">
          <QrCode size={22} />
          <div>
            <span className="gs-benefit-eyebrow">Active Grama One Fast-Track Kit</span>
            <h3>
              {selectedScheme.scheme_name}{' '}
              <span className="gs-sla-badge inline">{selectedScheme.sla_days}d Sakala SLA</span>
            </h3>
          </div>
        </div>
        <span className="gs-pill-soft">Real-Time Client OCR</span>
      </section>

      {/* Section A — Document Mismatch Shield */}
      <section className="gs-card">
        <div className="gs-card-head">
          <div className={`gs-icon-badge ${analysis.hasMismatch ? 'gs-badge-amber' : 'gs-badge-green'}`}>
            {analysis.hasMismatch ? <ShieldAlert size={20} /> : <ShieldCheck size={20} />}
          </div>
          <div>
            <h3>Section A — Document Mismatch Shield (OCR Verification)</h3>
            <p className="gs-muted">
              Checks spelling &amp; initial swaps across Aadhaar, Ration Card, and Bank Passbook in your browser to prevent Seva Sindhu rejection.
            </p>
          </div>
        </div>

        <div className="gs-preset-row">
          <button
            type="button"
            className="gs-btn-amber-soft"
            onClick={() => onDocsChange({ ...SAMPLE_ID_PRESETS.mismatch.docs })}
          >
            {SAMPLE_ID_PRESETS.mismatch.label}
          </button>
          <button
            type="button"
            className="gs-btn-green-soft"
            onClick={() => onDocsChange({ ...SAMPLE_ID_PRESETS.aligned.docs })}
          >
            {SAMPLE_ID_PRESETS.aligned.label}
          </button>
        </div>

        <div className="gs-doc-upload-grid">
          {DOC_SLOTS.map(slot => {
            const loaded = docs[slot.key];
            const isScanning = busySlot === slot.key;
            return (
              <div key={slot.key} className="gs-doc-slot-card">
                <div className="gs-doc-slot-head">
                  <div>
                    <strong>{slot.label}</strong>
                    <span className="gs-muted-sm">{slot.hint}</span>
                  </div>
                  <label className="gs-upload-label">
                    <Upload size={14} />
                    <span>{isScanning ? 'Scanning…' : 'Upload ID'}</span>
                    <input
                      type="file"
                      accept="image/*,.pdf"
                      className="gs-hidden-input"
                      onChange={e => void handleFileUpload(slot.key, e.target.files?.[0])}
                    />
                  </label>
                </div>

                {loaded ? (
                  <div className="gs-doc-parsed">
                    <label className="gs-muted-sm" htmlFor={`doc-name-${slot.key}`}>
                      Detected Name (editable)
                    </label>
                    <input
                      id={`doc-name-${slot.key}`}
                      type="text"
                      className="gs-input"
                      value={loaded.name}
                      onChange={e => handleNameEdit(slot.key, e.target.value)}
                    />
                    <span className="gs-doc-source">
                      {loaded.sourceLabel} · {loaded.idMasked}
                    </span>
                  </div>
                ) : (
                  <p className="gs-doc-placeholder">No file uploaded yet — upload image/PDF or tap a preset above.</p>
                )}
              </div>
            );
          })}
        </div>

        {ocrError && <div className="gs-banner-error">{ocrError}</div>}

        {analysis.ready && (
          <div className={`gs-mismatch-result ${analysis.hasMismatch ? 'warning' : 'ok'}`}>
            <div className="gs-mismatch-head">
              {analysis.hasMismatch ? <AlertTriangle size={20} /> : <CheckCircle2 size={20} />}
              <strong>{analysis.summary}</strong>
            </div>
            {analysis.hasMismatch && (
              <ul className="gs-mismatch-list">
                {analysis.discrepancies.map((item, idx) => (
                  <li key={idx}>
                    <strong>{item.docA}:</strong> “{item.nameA}” vs <strong>{item.docB}:</strong> “{item.nameB}” —{' '}
                    <span>{item.issue}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        <button
          type="button"
          className="gs-btn-primary gs-btn-full"
          onClick={() => onGenerateAffidavit()}
        >
          <FileCheck2 size={18} />
          <span>Generate Grama One Name-Sync Affidavit / Fast-Track Packet</span>
        </button>

        {affidavitGenerated && (
          <div className="gs-packet-box">
            <div className="gs-packet-head">
              <div>
                <strong>Grama One Fast-Track Packet Ready</strong>
                <span className="gs-muted-sm">
                  Canonical Name: {analysis.canonicalName || 'Applicant'} · Scheme: {selectedScheme.scheme_name}
                </span>
              </div>
              <div className="gs-packet-actions">
                <button type="button" className="gs-btn-secondary" onClick={downloadKitSummary}>
                  <Download size={15} />
                  <span>Download Kit</span>
                </button>
                <button type="button" className="gs-btn-secondary" onClick={() => window.print()}>
                  <Printer size={15} />
                  <span>Print</span>
                </button>
              </div>
            </div>
            <pre className="gs-affidavit-pre">{affidavitText}</pre>
          </div>
        )}
      </section>

      {/* Section B — Twilio WhatsApp 4-Stage Automated Alerts */}
      <NotificationAlertsCard
        schemeName={selectedScheme.scheme_name}
        slaDays={selectedScheme.sla_days}
        formSummary={
          formContext?.formSummary ||
          (analysis.canonicalName ? `Applicant: ${analysis.canonicalName}` : '')
        }
        backendUrl={backendUrl}
        onAlertResult={onAlertResult}
      />
    </div>
  );
}
