function extractFilledSummary(filename) {
  const pairs = [];
  const seen = new Set();

  // Dynamic PDF mode fields
  document.querySelectorAll('.dynamic-field').forEach(card => {
    if (pairs.length >= 4) return;
    const rawLabel = card.querySelector('label')?.textContent || '';
    const input = card.querySelector('input, select, textarea');
    const val = (input?.value || '').trim();
    if (!val) return;
    const cleanLabel = rawLabel.replace(/^\d+\.\s*/, '').trim();
    const entry = cleanLabel ? `${cleanLabel}: ${val}` : val;
    if (!seen.has(entry)) {
      seen.add(entry);
      pairs.push(entry);
    }
  });

  // Calibrated PM-KISAN paper overlay blanks / review rows
  if (!pairs.length) {
    document.querySelectorAll('.review-row').forEach(row => {
      if (pairs.length >= 4) return;
      const label = row.querySelector('strong')?.textContent?.trim();
      const val = row.querySelector('span')?.textContent?.trim();
      if (!label || !val || val.startsWith('••••')) return;
      const entry = `${label}: ${val}`;
      if (!seen.has(entry)) {
        seen.add(entry);
        pairs.push(entry);
      }
    });
  }

  if (!pairs.length) {
    document.querySelectorAll('[data-ui="paper"] .blank[title]').forEach(blank => {
      if (pairs.length >= 4) return;
      const text = (blank.textContent || '').trim();
      const fieldName = (blank.getAttribute('data-field') || '').trim();
      if (!text || /aadhaar/i.test(fieldName)) return;
      const entry = fieldName ? `${fieldName}: ${text}` : text;
      if (!seen.has(entry)) {
        seen.add(entry);
        pairs.push(entry);
      }
    });
  }

  return pairs.length
    ? `${pairs.join(', ')} (${filename})`
    : `Completed PDF exported as ${filename}`;
}

if (typeof HTMLAnchorElement !== 'undefined' && typeof window !== 'undefined') {
  const originalClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function patchedDownloadClick(...args) {
    const filename = this.download || '';
    const result = originalClick.apply(this, args);
    if (filename && /\.pdf$/i.test(filename) && window.parent && window.parent !== window) {
      const formSummary = extractFilledSummary(filename);
      window.parent.postMessage(
        {
          type: 'gramsetu:form-submitted',
          filename,
          formSummary,
        },
        window.location.origin,
      );
    }
    return result;
  };
}

import '../../features/pm-kisan-form/src/main.js';
