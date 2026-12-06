export const DEFAULT_SUBMIT_NOTIFY_PHONE = '9353134180';

export function buildSubmissionMessage({ schemeName, formSummary, slaDays = 21, approvalDate }) {
  const safeSummary = (formSummary || '').trim() || 'Verified applicant details & required documents';
  const expectedDate =
    approvalDate ||
    new Date(Date.now() + Number(slaDays || 21) * 24 * 60 * 60 * 1000).toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });

  return [
    '📋 *GramSetu — Form Submitted*',
    '',
    `Your form for *${schemeName}* has been submitted successfully.`,
    `• Filled Details: *${safeSummary}*`,
    `• Sakala SLA: *${slaDays} Days*`,
    `• Expected Approval: *${expectedDate}*`,
    '',
    'Thank you for using GramSetu.',
  ].join('\n');
}

export async function sendFormSubmittedNotification({
  backendUrl = 'http://127.0.0.1:8000',
  phone = DEFAULT_SUBMIT_NOTIFY_PHONE,
  channel = 'whatsapp',
  schemeName,
  slaDays = 21,
  formSummary = '',
}) {
  const digits = String(phone || DEFAULT_SUBMIT_NOTIFY_PHONE).replace(/\D/g, '').slice(-10) || DEFAULT_SUBMIT_NOTIFY_PHONE;
  const customMessage = buildSubmissionMessage({ schemeName, formSummary, slaDays });

  const resp = await fetch(`${backendUrl}/api/notify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      phone: digits,
      channel,
      scheme_name: schemeName || 'GramSetu Welfare Application',
      sla_days: Number(slaDays) || 21,
      demo_instant: false,
      custom_message: customMessage,
      form_submitted: true,
      form_summary: formSummary || 'Verified applicant details & required documents',
    }),
  });

  const payload = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(payload?.detail || `Notification error (${resp.status})`);
  }
  return payload;
}
