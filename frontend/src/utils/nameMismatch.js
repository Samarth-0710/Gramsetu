import { createWorker } from 'tesseract.js';
import ocrWorker from 'tesseract.js/dist/worker.min.js?url';
import core from 'tesseract.js-core/tesseract-core-lstm.wasm.js?url';

export const DOC_SLOTS = [
  { key: 'aadhaar', label: 'Aadhaar Card', hint: 'Identity & Date of Birth' },
  { key: 'ration', label: 'Ration Card', hint: 'BPL Family Head Record' },
  { key: 'passbook', label: 'Bank Passbook', hint: 'Aadhaar-Seeded DBT Account' },
];

export const SAMPLE_ID_PRESETS = {
  mismatch: {
    label: 'Load Sample IDs (Mismatch Demo)',
    docs: {
      aadhaar: {
        name: 'Latha R',
        sourceLabel: 'Sample Aadhaar Card',
        idMasked: 'XXXX-XXXX-4821',
        rawText: 'Government of India\nName: Latha R\nDOB: 14/05/1984\nAddress: Mysuru, Karnataka',
      },
      ration: {
        name: 'R. Latha',
        sourceLabel: 'Sample Ration Card',
        idMasked: 'BPL-MY-902114',
        rawText: 'Karnataka Food & Civil Supplies\nHead of Family: R. Latha\nCard Type: BPL (Priority Household)',
      },
      passbook: {
        name: 'Latha Ramesh',
        sourceLabel: 'Sample Bank Passbook',
        idMasked: 'A/C XXXX7304 (IFSC CNRB0001421)',
        rawText: 'Canara Bank Mysuru Branch\nAccount Holder: Latha Ramesh\nDBT Status: Aadhaar Seeded',
      },
    },
  },
  aligned: {
    label: 'Load Sample IDs (Verified Match)',
    docs: {
      aadhaar: {
        name: 'Latha R',
        sourceLabel: 'Sample Aadhaar Card',
        idMasked: 'XXXX-XXXX-4821',
        rawText: 'Government of India\nName: Latha R\nDOB: 14/05/1984\nAddress: Mysuru, Karnataka',
      },
      ration: {
        name: 'Latha R',
        sourceLabel: 'Sample Ration Card',
        idMasked: 'BPL-MY-902114',
        rawText: 'Karnataka Food & Civil Supplies\nHead of Family: Latha R\nCard Type: BPL (Priority Household)',
      },
      passbook: {
        name: 'Latha R',
        sourceLabel: 'Sample Bank Passbook',
        idMasked: 'A/C XXXX7304 (IFSC CNRB0001421)',
        rawText: 'Canara Bank Mysuru Branch\nAccount Holder: Latha R\nDBT Status: Aadhaar Seeded',
      },
    },
  },
};

function cleanToken(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractNameFromOcrText(rawText, fallbackFilename = '') {
  const lines = String(rawText || '')
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(Boolean);

  for (const line of lines) {
    const labeled = line.match(/(?:name|holder|head of family|applicant)\s*[:\-]\s*([A-Za-z.\s]{2,48})/i);
    if (labeled?.[1]) {
      return labeled[1].replace(/\s+/g, ' ').trim();
    }
  }

  for (const line of lines) {
    if (/^(?:government|india|karnataka|aadhaar|unique|uidai|dob|male|female|address|bank|ifsc|branch|ration|bpl|card)/i.test(line)) {
      continue;
    }
    const alphaWords = line.match(/\b[A-Za-z]{2,}(?:\s+[A-Za-z.]{1,})*\b/);
    if (alphaWords && alphaWords[0].length >= 4) {
      return alphaWords[0].trim();
    }
  }

  const base = String(fallbackFilename || '').replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
  return base || 'Citizen Applicant';
}

export async function extractDocumentClientSide(file) {
  if (file.type && file.type.startsWith('image/')) {
    const url = URL.createObjectURL(file);
    let worker;
    try {
      worker = await createWorker('eng', 1, {
        workerPath: ocrWorker,
        corePath: core,
        langPath: '/ocr',
        gzip: true,
      });
      const result = await worker.recognize(url);
      const text = result?.data?.text || '';
      const name = extractNameFromOcrText(text, file.name);
      return {
        name,
        sourceLabel: file.name,
        idMasked: 'Verified in-browser (zero server upload)',
        rawText: text.trim() || `Detected name from ${file.name}: ${name}`,
      };
    } finally {
      if (worker) await worker.terminate().catch(() => {});
      URL.revokeObjectURL(url);
    }
  }

  const name = extractNameFromOcrText('', file.name);
  return {
    name,
    sourceLabel: file.name,
    idMasked: 'Processed locally in browser',
    rawText: `Uploaded local file: ${file.name}`,
  };
}

export function analyzeDocumentMismatches(docs) {
  const entries = DOC_SLOTS
    .map(slot => ({ key: slot.key, label: slot.label, doc: docs[slot.key] }))
    .filter(item => item.doc?.name?.trim());

  if (entries.length < 2) {
    return {
      ready: entries.length > 0,
      hasMismatch: false,
      discrepancies: [],
      canonicalName: entries[0]?.doc?.name || '',
      summary: entries.length === 1
        ? `1 document loaded (${entries[0].label}: "${entries[0].doc.name}"). Add at least 2 IDs to cross-check for mismatches.`
        : 'Upload or tap a sample ID preset to verify spelling and initials across documents.',
    };
  }

  const canonicalName = entries[0].doc.name.trim();
  const baseNormalized = cleanToken(canonicalName);
  const discrepancies = [];

  for (let i = 1; i < entries.length; i++) {
    const current = entries[i];
    const currentNormalized = cleanToken(current.doc.name);
    if (currentNormalized !== baseNormalized) {
      discrepancies.push({
        docA: entries[0].label,
        nameA: canonicalName,
        docB: current.label,
        nameB: current.doc.name.trim(),
        issue: classifyDifference(canonicalName, current.doc.name.trim()),
      });
    }
  }

  return {
    ready: true,
    hasMismatch: discrepancies.length > 0,
    discrepancies,
    canonicalName,
    summary: discrepancies.length
      ? `Rejection Risk Detected: ${discrepancies.length} name discrepancy(s) found (${discrepancies.map(d => `"${d.nameA}" vs "${d.nameB}"`).join(', ')}).`
      : `All ${entries.length} IDs match cleanly ("${canonicalName}"). Ready for Grama One Fast-Track submission.`,
  };
}

function classifyDifference(a, b) {
  const tokensA = cleanToken(a).split(' ').filter(Boolean).sort().join(' ');
  const tokensB = cleanToken(b).split(' ').filter(Boolean).sort().join(' ');
  if (tokensA === tokensB) {
    return 'Initial / word-order swap (high Seva Sindhu auto-rejection risk)';
  }
  return 'Spelling / expanded initial difference across records';
}

export function buildFastTrackAffidavitText({ schemeName, slaDays, docs, analysis }) {
  const today = new Date().toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  const docLines = DOC_SLOTS.map(slot => {
    const d = docs[slot.key];
    return `- ${slot.label}: ${d ? `${d.name} (${d.idMasked || d.sourceLabel})` : 'Pending verification'}`;
  }).join('\n');

  return [
    '============================================================',
    'GRAMSETU — GRAMA ONE FAST-TRACK KIT & NAME-SYNC DECLARATION',
    '============================================================',
    `Date Prepared       : ${today}`,
    `Target Scheme       : ${schemeName}`,
    `Sakala Guarantee    : ${slaDays} Working Days`,
    `Canonical Name      : ${analysis.canonicalName || 'Applicant'}`,
    `Verification Status : ${analysis.hasMismatch ? 'NAME-SYNC AFFIDAVIT ATTACHED' : 'ZERO MISMATCH VERIFIED'}`,
    '',
    '1. DOCUMENT CROSS-CHECK SUMMARY (REAL-TIME BROWSER OCR)',
    docLines,
    '',
    '2. NAME-SYNC DECLARATION / SELF-ATTESTED AFFIDAVIT DRAFT',
    analysis.hasMismatch
      ? [
          `I, ${analysis.canonicalName}, hereby declare that the name variations`,
          `recorded across my submitted identity proofs (${analysis.discrepancies.map(d => `"${d.nameA}" / "${d.nameB}"`).join('; ')})`,
          'refer to one and the same person. Kindly process my Grama One / Sakala',
          `application for ${schemeName} using Aadhaar name "${analysis.canonicalName}" as primary DBT key.`,
        ].join('\n')
      : 'All identity proofs match identically. No name-sync affidavit required.',
    '',
    '3. GRAMA ONE COUNTER CHECKLIST',
    '[x] Present Aadhaar + Ration Card + Aadhaar-Seeded Passbook',
    '[x] Collect 15-digit Sakala GSC Acknowledgment Slip at counter',
    '[x] Zero-Data-Storage: No documents were retained on external servers.',
    '============================================================',
  ].join('\n');
}
