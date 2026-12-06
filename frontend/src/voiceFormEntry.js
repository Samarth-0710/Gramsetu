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

if (typeof document !== 'undefined' && typeof window !== 'undefined' && window.parent && window.parent !== window) {
  const style = document.createElement('style');
  style.textContent = `
    header.site { display: none !important; }
    main { max-width: 100% !important; padding: 12px 14px 20px !important; }
    .document-tools { margin-bottom: 10px !important; padding: 8px 14px !important; }
    .paper-scroll, .dynamic-fields, .review { height: auto !important; max-height: none !important; min-height: 0 !important; overflow: visible !important; }
    .paper-sheets { width: 100% !important; max-width: 100% !important; }
    .paper-sheet { width: 100% !important; max-width: 100% !important; }
    .paper-sheet canvas { width: 100% !important; max-width: 100% !important; height: auto !important; display: block !important; }
  `;
  document.head.appendChild(style);

  const postHeight = () => {
    const h = Math.max(document.body?.scrollHeight || 0, document.documentElement?.scrollHeight || 0);
    if (h > 150) {
      window.parent.postMessage({ type: 'gramsetu:iframe-height', height: h + 16 }, window.location.origin);
    }
  };
  const ro = new ResizeObserver(postHeight);
  window.addEventListener('DOMContentLoaded', () => {
    const docTools = document.querySelector('.document-tools');
    if (docTools) {
      docTools.removeAttribute('open');
      const summary = docTools.querySelector('summary');
      if (summary) summary.textContent = 'Upload Custom PDF or Optional ID Scans (Expand)';
      docTools.addEventListener('toggle', () => setTimeout(postHeight, 40));
    }
    ro.observe(document.body);
    postHeight();
  });
  setInterval(postHeight, 700);
}

import '../../features/pm-kisan-form/src/main.js';
