import React, { useEffect, useMemo, useState } from 'react';
import { Bell, CheckCircle2, Clock3, FileCheck, MessageSquare, RotateCcw, Send, Smartphone, Sparkles } from 'lucide-react';

function addDaysFormatted(days) {
  const date = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  return date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function buildDefaultTimeline(slaDays) {
  const safeSla = Number(slaDays) || 21;
  return [
    {
      stage: 1,
      key: 'registration_completed',
      title: 'Scheme Registration Completed Successfully',
      subtitle: 'Immediate Grama One Fast-Track receipt confirmation',
      scheduled_date: 'Immediate',
      status: 'Pending',
    },
    {
      stage: 2,
      key: 'one_week_left',
      title: '1-Week Left for Approval',
      subtitle: 'Sakala milestone reminder (approval_date - 7 days)',
      scheduled_date: addDaysFormatted(Math.max(1, safeSla - 7)),
      status: 'Pending',
    },
    {
      stage: 3,
      key: 'one_day_left',
      title: '1-Day Left for Approval',
      subtitle: 'DBT & Aadhaar-seeding readiness check (approval_date - 1 day)',
      scheduled_date: addDaysFormatted(Math.max(1, safeSla - 1)),
      status: 'Pending',
    },
    {
      stage: 4,
      key: 'scheme_approved',
      title: 'Scheme Approved (Final Confirmation)',
      subtitle: 'Sakala Guarantee SLA completion & DBT activation',
      scheduled_date: addDaysFormatted(safeSla),
      status: 'Pending',
    },
  ];
}

function buildSubmissionTemplate({ schemeName, formSummary, slaDays, approvalDate }) {
  return [
    '📋 *GramSetu — Form Submitted*',
    '',
    `Your form for *${schemeName}* has been submitted successfully.`,
    `• Filled Details: *${formSummary}*`,
    `• Sakala SLA: *${slaDays} Days*`,
    `• Expected Approval: *${approvalDate}*`,
    '',
    'Thank you for using GramSetu.',
  ].join('\n');
}

export default function NotificationAlertsCard({
  schemeName,
  slaDays,
  formSummary = '',
  backendUrl,
  onAlertResult,
}) {
  const [phone, setPhone] = useState('');
  const [channel, setChannel] = useState('whatsapp');
  const [demoInstant, setDemoInstant] = useState(true);
  const [sending, setSending] = useState('');
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [sentPreview, setSentPreview] = useState('');
  const [timeline, setTimeline] = useState(() => buildDefaultTimeline(slaDays));

  const expectedApprovalDate = useMemo(() => addDaysFormatted(Number(slaDays) || 21), [slaDays]);
  const effectiveSummary = useMemo(
    () => (formSummary || '').trim() || 'Verified applicant details & required documents',
    [formSummary],
  );
  const defaultCustomTemplate = useMemo(
    () =>
      buildSubmissionTemplate({
        schemeName,
        formSummary: effectiveSummary,
        slaDays: Number(slaDays) || 21,
        approvalDate: expectedApprovalDate,
      }),
    [schemeName, effectiveSummary, slaDays, expectedApprovalDate],
  );

  const [customMessage, setCustomMessage] = useState(defaultCustomTemplate);
  const [isCustomEdited, setIsCustomEdited] = useState(false);

  useEffect(() => {
    if (!isCustomEdited) {
      setCustomMessage(defaultCustomTemplate);
    }
  }, [defaultCustomTemplate, isCustomEdited]);

  const effectiveTimeline = useMemo(() => {
    if (timeline.some(item => item.status !== 'Pending')) return timeline;
    return buildDefaultTimeline(slaDays);
  }, [timeline, slaDays]);

  async function dispatchNotify(mode, extraBody) {
    setError('');
    setFeedback('');
    setSentPreview('');

    const digits = phone.replace(/\D/g, '');
    if (digits.length !== 10 || !/^[6-9]/.test(digits)) {
      setError('Enter a valid 10-digit Indian mobile number starting with 6–9.');
      return;
    }

    setSending(mode);
    try {
      const response = await fetch(`${backendUrl}/api/notify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: digits,
          channel,
          scheme_name: schemeName,
          sla_days: Number(slaDays) || 21,
          ...extraBody,
        }),
      });

      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(payload?.detail || `Failed to dispatch alert (${response.status}).`);
      }

      if (Array.isArray(payload.stages)) {
        setTimeline(payload.stages);
      } else if (mode === 'custom') {
        setTimeline(prev =>
          prev.map((item, idx) =>
            idx === 0
              ? {
                  ...item,
                  status: 'Sent ✓',
                  scheduled_date: 'Sent now',
                  sid: payload.sid || item.sid,
                }
              : item,
          ),
        );
      }

      const previewBody = payload.preview || payload.message_body || (mode === 'custom' ? extraBody.custom_message : '');
      if (previewBody) {
        setSentPreview(previewBody);
      }

      if ((payload.status === 'whatsapp_demo_delivered' || payload.status === 'demo_sent') && payload.message) {
        setFeedback(payload.message);
      } else if (mode === 'custom') {
        const sidSuffix = payload.sid ? ` (Twilio SID: ${payload.sid.slice(0, 14)}…)` : '';
        setFeedback(`WhatsApp/SMS submission message sent to ${payload.phone || `+91${digits}`} via ${channel.toUpperCase()}${sidSuffix}.`);
      } else {
        const sentCount = (payload.stages || []).filter(s => s.status === 'Sent ✓').length;
        setFeedback(
          demoInstant
            ? `Dispatched all ${sentCount} lifecycle alerts to ${payload.phone} via ${channel.toUpperCase()}.`
            : `Sent Stage 1 alert to ${payload.phone} and scheduled 3 Sakala reminders.`,
        );
      }
      onAlertResult?.(payload);
    } catch (err) {
      setError(err.message || 'Unable to reach GramSetu backend on http://127.0.0.1:8000.');
    } finally {
      setSending('');
    }
  }

  function handleSendLifecycleAlerts(e) {
    e.preventDefault();
    void dispatchNotify('lifecycle', { demo_instant: demoInstant });
  }

  function handleSendCustomSubmission() {
    if (!customMessage.trim()) {
      setError('Enter a custom submission message before sending.');
      return;
    }
    void dispatchNotify('custom', {
      demo_instant: false,
      custom_message: customMessage,
      form_submitted: true,
      form_summary: effectiveSummary,
    });
  }

  return (
    <section id="alerts-card" className="gs-card gs-card-alerts">
      <div className="gs-card-head">
        <div className="gs-icon-badge gs-badge-teal">
          <Bell size={20} />
        </div>
        <div>
          <h3>Twilio WhatsApp &amp; SMS 4-Stage Automated Alerts</h3>
          <p className="gs-muted">
            Target Scheme: <strong>{schemeName}</strong> · Expected Sakala Approval:{' '}
            <strong>{expectedApprovalDate}</strong> ({slaDays}d SLA)
          </p>
        </div>
      </div>

      <form onSubmit={handleSendLifecycleAlerts} className="gs-alert-form">
        <div className="gs-field-group">
          <label htmlFor="alert-phone" className="gs-label">
            Citizen Mobile Number (10-Digit)
          </label>
          <div className="gs-phone-input-wrap">
            <span className="gs-prefix-box">+91</span>
            <input
              id="alert-phone"
              type="tel"
              inputMode="numeric"
              maxLength={10}
              placeholder="9876543210"
              value={phone}
              onChange={e => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
              className="gs-input gs-phone-input"
            />
          </div>
        </div>

        <div className="gs-field-group">
          <span className="gs-label">Preferred Alert Channel</span>
          <div className="gs-channel-grid" role="radiogroup" aria-label="Preferred Alert Channel">
            <button
              type="button"
              className={`gs-channel-btn ${channel === 'whatsapp' ? 'active' : ''}`}
              onClick={() => setChannel('whatsapp')}
            >
              <MessageSquare size={18} />
              <span>WhatsApp Notification</span>
            </button>
            <button
              type="button"
              className={`gs-channel-btn ${channel === 'sms' ? 'active' : ''}`}
              onClick={() => setChannel('sms')}
            >
              <Smartphone size={18} />
              <span>Normal SMS</span>
            </button>
          </div>
        </div>

        <div className="gs-custom-msg-box">
          <div className="gs-custom-msg-head">
            <label htmlFor="custom-submission-message" className="gs-label">
              Custom Submission Message
            </label>
            {isCustomEdited && (
              <button
                type="button"
                className="gs-link-reset"
                onClick={() => {
                  setIsCustomEdited(false);
                  setCustomMessage(defaultCustomTemplate);
                }}
              >
                <RotateCcw size={13} />
                <span>Reset template</span>
              </button>
            )}
          </div>
          <textarea
            id="custom-submission-message"
            rows={6}
            className="gs-textarea gs-custom-msg-textarea"
            value={customMessage}
            onChange={e => {
              setIsCustomEdited(true);
              setCustomMessage(e.target.value);
            }}
          />
          <button
            type="button"
            className="gs-btn-secondary gs-btn-full gs-btn-custom-submit"
            disabled={Boolean(sending) || !customMessage.trim()}
            onClick={handleSendCustomSubmission}
          >
            <FileCheck size={18} />
            <span>{sending === 'custom' ? 'Sending Form Submitted Message…' : 'Send Form Submitted Message'}</span>
          </button>
        </div>

        <label className="gs-demo-toggle-box">
          <input
            type="checkbox"
            checked={demoInstant}
            onChange={e => setDemoInstant(e.target.checked)}
          />
          <div>
            <strong>Demo Mode: Send All 4 Lifecycle Milestones Now</strong>
            <span>Dispatches all 4 timeline alerts immediately for live demo verification</span>
          </div>
        </label>

        {error && <div className="gs-banner-error" role="alert">{error}</div>}
        {feedback && (
          <div className="gs-banner-success" role="status">
            <strong>{feedback}</strong>
            {sentPreview && <pre className="gs-sent-preview">{sentPreview}</pre>}
          </div>
        )}

        <button type="submit" className="gs-btn-primary gs-btn-full" disabled={Boolean(sending)}>
          <Send size={18} />
          <span>{sending === 'lifecycle' ? 'Dispatching Lifecycle Alerts…' : 'Send Automated Alerts'}</span>
        </button>
      </form>

      <div className="gs-timeline-card">
        <div className="gs-timeline-head">
          <div className="gs-timeline-title">
            <Sparkles size={16} />
            <span>Automated 4-Stage Alert Timeline</span>
          </div>
          <span className="gs-sla-pill">Expected Approval: {expectedApprovalDate}</span>
        </div>

        <div className="gs-timeline-list">
          {effectiveTimeline.map(item => {
            const isSent = item.status === 'Sent ✓';
            return (
              <div key={item.stage} className={`gs-timeline-row ${isSent ? 'sent' : ''}`}>
                <div className="gs-stage-dot">{item.stage}</div>
                <div className="gs-stage-body">
                  <div className="gs-stage-top">
                    <strong>Stage {item.stage}: {item.title}</strong>
                    <span className={`gs-stage-badge ${isSent ? 'sent' : 'scheduled'}`}>
                      {isSent ? <CheckCircle2 size={14} /> : <Clock3 size={14} />}
                      <span>{item.status}</span>
                    </span>
                  </div>
                  <p className="gs-stage-meta">
                    Scheduled: <strong>{item.scheduled_date}</strong>
                    {item.sid ? ` · Twilio SID: ${item.sid.slice(0, 14)}…` : ''}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
