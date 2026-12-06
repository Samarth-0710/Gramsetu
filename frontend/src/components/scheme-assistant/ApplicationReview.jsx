import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ClipboardCopy,
  Download,
  Edit3,
  ExternalLink,
  FileDown,
  QrCode,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { t } from '../../utils/i18nDictionary.js';
import { DEFAULT_SUBMIT_NOTIFY_PHONE, sendFormSubmittedNotification } from '../../utils/notifyHelper.js';
import {
  downloadApplicationKitPDF,
  formatValueForDraft,
  generateVerificationQrDataUrl,
  maskAadhaar,
} from '../../utils/pdfGenerator.js';

export default function ApplicationReview({
  lang,
  backendUrl,
  scheme,
  values,
  provenance,
  documents,
  photoDataUrl,
  customPdf,
  onEdit,
}) {
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [downloadingOriginal, setDownloadingOriginal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [notifyStatus, setNotifyStatus] = useState('');
  const [notifyError, setNotifyError] = useState('');
  const [downloadErr, setDownloadErr] = useState('');
  const [copied, setCopied] = useState(false);

  const fields = scheme?.fields || [];
  const autoRows = fields.filter(f => provenance?.[f.id]?.kind === 'auto' && String(values?.[f.id] || '').trim());
  const manualRows = fields.filter(f => provenance?.[f.id]?.kind !== 'auto' && String(values?.[f.id] || '').trim());
  const missingFields = fields.filter(f => f.required && !String(values?.[f.id] || '').trim());

  const summaryString = [...autoRows, ...manualRows]
    .slice(0, 4)
    .map(f => `${f.label}: ${formatValueForDraft(f.id, values[f.id])}`)
    .join(', ');

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const url = await generateVerificationQrDataUrl({
          scheme: scheme.id,
          applicant: values.full_name || 'Citizen',
          aadhaar: maskAadhaar(values.aadhaar_number),
          fieldsFilled: autoRows.length + manualRows.length,
        });
        if (active) setQrDataUrl(url);
      } catch {
        // ignore qr error
      }
    })();
    return () => {
      active = false;
    };
  }, [scheme.id, values.full_name, values.aadhaar_number, autoRows.length, manualRows.length]);

  async function triggerAutoNotification() {
    setNotifyError('');
    try {
      const payload = await sendFormSubmittedNotification({
        backendUrl,
        phone: DEFAULT_SUBMIT_NOTIFY_PHONE,
        channel: 'whatsapp',
        schemeName: scheme.name,
        slaDays: scheme.sla_days || 21,
        formSummary: summaryString,
      });
      setNotifyStatus(
        payload.message ||
          `Confirmation alert sent to ${payload.phone || `+91${DEFAULT_SUBMIT_NOTIFY_PHONE}`} (${payload.delivery_mode || payload.channel}${payload.sid ? ` · ID: ${payload.sid}` : ''}).`,
      );
    } catch (err) {
      setNotifyError(`Form submitted, but auto-alert to +91${DEFAULT_SUBMIT_NOTIFY_PHONE} reported: ${err.message}`);
    }
  }

  async function handleDownloadOriginalPdf({ autoNotify = false } = {}) {
    setDownloadErr('');
    setDownloadingOriginal(true);
    try {
      let resp;
      let outFilename = scheme.official_pdf_filename || `${scheme.id}_Filled.pdf`;
      if (customPdf?.pdf_base64) {
        const widgetValues = {};
        const placements = [];
        for (const f of fields) {
          const v = values?.[f.id];
          if (!v || !String(v).trim()) continue;
          if (f.widgetName) widgetValues[f.widgetName] = String(v).trim();
          if (f.pdf) placements.push({ id: f.id, widgetName: f.widgetName || '', value: String(v).trim(), ...f.pdf });
        }
        resp = await fetch(`${backendUrl}/fill-pdf?download=1`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            pdf_base64: customPdf.pdf_base64,
            fields: widgetValues,
            placements,
            photo_base64: photoDataUrl || null,
            photo_box: scheme.photoBox || null,
            render_previews: false,
          }),
        });
        outFilename = customPdf.filename.replace(/\.pdf$/i, '') + '_Filled.pdf';
      } else {
        resp = await fetch(`${backendUrl}/api/fill-official-pdf/${scheme.id}?download=1`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            values,
            photo_base64: photoDataUrl || null,
            render_previews: false,
          }),
        });
      }

      if (!resp.ok) {
        const errText = await resp.text();
        throw new Error(errText || `Download failed (${resp.status})`);
      }
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = outFilename;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);

      if (autoNotify) {
        await triggerAutoNotification();
      }
    } catch (err) {
      setDownloadErr(err.message || 'Could not download filled official PDF.');
    } finally {
      setDownloadingOriginal(false);
    }
  }

  async function handleSubmitAndNotify() {
    setSubmitting(true);
    try {
      await handleDownloadOriginalPdf({ autoNotify: true });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDownloadDraftKit() {
    await downloadApplicationKitPDF({
      scheme,
      values,
      provenance,
      documents,
      photoDataUrl,
      missingFields,
    });
  }

  async function handleCopyPortalFields() {
    const lines = fields
      .filter(f => values?.[f.id])
      .map(f => `${f.label}: ${values[f.id]}`);
    await navigator.clipboard.writeText(lines.join('\n')).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  }

  return (
    <div className="gs-tab-stack">
      <section className="gs-card gs-card-hero">
        <div className="gs-review-top-grid">
          <div>
            <span className="gs-pill-soft">Application Review &amp; Submit</span>
            <h2 style={{ marginTop: 6 }}>{scheme.name}</h2>
            <p className="gs-muted">
              Submitting downloads your filled PDF and automatically dispatches confirmation to +91 {DEFAULT_SUBMIT_NOTIFY_PHONE}.
            </p>
            <div className="gs-review-actions-grid" style={{ marginTop: 14 }}>
              <button
                type="button"
                className="gs-btn-primary"
                disabled={submitting || downloadingOriginal}
                onClick={() => void handleSubmitAndNotify()}
              >
                <Send size={17} />
                <span>{submitting ? 'Submitting & Notifying…' : 'Submit Form & Send Notification'}</span>
              </button>

              <button
                type="button"
                className="gs-btn-secondary"
                disabled={downloadingOriginal}
                onClick={() => void handleDownloadOriginalPdf({ autoNotify: false })}
              >
                <FileDown size={17} />
                <span>{downloadingOriginal ? 'Generating PDF…' : t(lang, 'downloadOriginalBtn')}</span>
              </button>

              <button
                type="button"
                className="gs-btn-secondary"
                onClick={() => void handleDownloadDraftKit()}
              >
                <Download size={17} />
                <span>{t(lang, 'downloadDraftBtn')}</span>
              </button>

              <button type="button" className="gs-btn-secondary" onClick={onEdit}>
                <Edit3 size={16} />
                <span>{t(lang, 'editInfoBtn')}</span>
              </button>

              <button type="button" className="gs-btn-secondary" onClick={() => void handleCopyPortalFields()}>
                <ClipboardCopy size={16} />
                <span>{copied ? t(lang, 'copiedLabel') : t(lang, 'copyPortalReadyBtn')}</span>
              </button>

              {scheme.official_portal_url && (
                <a
                  href={scheme.official_portal_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="gs-btn-green-soft"
                  style={{ textDecoration: 'none' }}
                >
                  <ExternalLink size={16} />
                  <span>{t(lang, 'openPortalBtn')}</span>
                </a>
              )}
            </div>
            {notifyStatus && (
              <div className="gs-banner-success" style={{ marginTop: 10 }} role="status">
                <strong>Notification Sent to +91{DEFAULT_SUBMIT_NOTIFY_PHONE}:</strong>
                <span>{notifyStatus}</span>
              </div>
            )}
            {notifyError && <div className="gs-banner-amber" style={{ marginTop: 10 }}>{notifyError}</div>}
            {downloadErr && <div className="gs-banner-error" style={{ marginTop: 10 }}>{downloadErr}</div>}
          </div>

          <div className="gs-review-media-cards">
            {photoDataUrl && (
              <div className="gs-mini-preview-card">
                <img src={photoDataUrl} alt="Applicant photograph" className="gs-review-photo-img" />
                <span>Applicant Photo</span>
              </div>
            )}
            {qrDataUrl && (
              <div className="gs-mini-preview-card">
                <img src={qrDataUrl} alt="Preparation verification QR slip" className="gs-review-qr-img" />
                <span><QrCode size={12} /> Prep QR Slip</span>
              </div>
            )}
          </div>
        </div>
      </section>

      <div className="gs-help-two-col">
        <section className="gs-card">
          <div className="gs-card-head">
            <div className="gs-icon-badge gs-badge-green"><ShieldCheck size={18} /></div>
            <div><h3>{t(lang, 'autoFilledGroup')} ({autoRows.length})</h3></div>
          </div>
          <div className="gs-review-table">
            {autoRows.map(f => (
              <div key={f.id} className="gs-review-table-row">
                <div>
                  <strong>{f.label}</strong>
                  <span className="gs-muted-sm">{provenance[f.id]?.label}</span>
                </div>
                <span className="gs-review-val">{formatValueForDraft(f.id, values[f.id])}</span>
              </div>
            ))}
            {!autoRows.length && <p className="gs-muted-sm">No auto-filled fields recorded.</p>}
          </div>
        </section>

        <section className="gs-card">
          <div className="gs-card-head">
            <div className="gs-icon-badge gs-badge-teal"><CheckCircle2 size={18} /></div>
            <div><h3>Manually / Voice Entered ({manualRows.length})</h3></div>
          </div>
          <div className="gs-review-table">
            {manualRows.map(f => (
              <div key={f.id} className="gs-review-table-row">
                <div>
                  <strong>{f.label}</strong>
                  <span className="gs-muted-sm">{provenance?.[f.id]?.label || 'Entered by citizen'}</span>
                </div>
                <span className="gs-review-val">{formatValueForDraft(f.id, values[f.id])}</span>
              </div>
            ))}
            {!manualRows.length && <p className="gs-muted-sm">No manual or voice fields entered.</p>}
          </div>
        </section>
      </div>

      <div className="gs-help-two-col">
        <section className="gs-card">
          <h3>Uploaded Documents ({Object.keys(documents || {}).length})</h3>
          <div className="gs-doc-chips" style={{ marginTop: 8 }}>
            {Object.entries(documents || {}).map(([k, v]) => (
              <span key={k} className="gs-status-chip ok">
                <CheckCircle2 size={13} /> {k.toUpperCase()}: {v.filename}
              </span>
            ))}
            {!Object.keys(documents || {}).length && <p className="gs-muted-sm">No supporting documents uploaded.</p>}
          </div>
        </section>

        <section className="gs-card">
          <h3>Missing / Portal Items ({missingFields.length})</h3>
          <div className="gs-doc-chips" style={{ marginTop: 8 }}>
            {missingFields.map(f => (
              <span key={f.id} className={`gs-status-chip ${f.portalVerification ? 'portal' : 'warn'}`}>
                {f.label} {f.portalVerification ? '(Portal OTP/CAPTCHA)' : ''}
              </span>
            ))}
            {!missingFields.length && <span className="gs-status-chip ok">Zero missing fields ✓</span>}
          </div>
        </section>
      </div>
    </div>
  );
}
