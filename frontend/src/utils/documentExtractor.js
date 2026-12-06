import { createWorker } from 'tesseract.js';
import ocrWorker from 'tesseract.js/dist/worker.min.js?url';
import core from 'tesseract.js-core/tesseract-core-lstm.wasm.js?url';

export const ASSISTANT_DOC_SLOTS = [
  { key: 'aadhaar', label: 'Aadhaar Card', accept: '.pdf,.jpg,.jpeg,.png' },
  { key: 'pan', label: 'PAN Card', accept: '.pdf,.jpg,.jpeg,.png' },
  { key: 'ration', label: 'Ration Card', accept: '.pdf,.jpg,.jpeg,.png' },
  { key: 'caste', label: 'Caste Certificate', accept: '.pdf,.jpg,.jpeg,.png' },
  { key: 'income', label: 'Income Certificate', accept: '.pdf,.jpg,.jpeg,.png' },
  { key: 'passbook', label: 'Bank Passbook', accept: '.pdf,.jpg,.jpeg,.png' },
];

export const SAMPLE_ASSISTANT_DOCUMENTS = {
  aadhaar: {
    docType: 'aadhaar',
    filename: 'sample_aadhaar_front.png',
    engine: 'sample_verified',
    confidence: 0.98,
    rawText: [
      'Government of India',
      'Latha R',
      'DOB: 14/05/1991',
      'Female',
      '4821 7742 9012',
    ].join('\n'),
  },
  aadhaar_back: {
    docType: 'aadhaar',
    filename: 'sample_aadhaar_back.png',
    engine: 'sample_verified',
    confidence: 0.98,
    rawText: [
      'Unique Identification Authority of India',
      'D/O Ramesh Gowda',
      'Mother Name: Lakshmi Devi',
      'Address: #42, 3rd Cross, Jayanagar 4th Block',
      'Bengaluru South, Bengaluru Urban - 560011',
      '4821 7742 9012',
    ].join('\n'),
  },
  pan: {
    docType: 'pan',
    filename: 'sample_pan.png',
    engine: 'sample_verified',
    confidence: 0.97,
    rawText: [
      'INCOME TAX DEPARTMENT GOVT. OF INDIA',
      'Permanent Account Number Card',
      'BPLPK4821M',
      'Name: LATHA R',
      'Father Name: RAMESH GOWDA',
      '14/05/1991',
    ].join('\n'),
  },
  caste: {
    docType: 'caste',
    filename: 'sample_caste_certificate.pdf',
    engine: 'sample_verified',
    confidence: 0.96,
    rawText: [
      'Government of Karnataka - Nadakacheri / Atalji Janasnehi Kendra',
      'CASTE CERTIFICATE',
      'Certificate No: RD0038123456789',
      'Applicant Name: Latha R',
      'Father Name: Ramesh Gowda',
      'Caste: Vokkaliga',
      'Category: Category-3A',
      'Address: #42, 3rd Cross, Jayanagar, Bengaluru South Taluk, Bengaluru Urban District',
      'Date of Issue: 12/08/2025',
      'Issuing Authority: Tahsildar, Bengaluru South',
    ].join('\n'),
  },
  income: {
    docType: 'income',
    filename: 'sample_income_certificate.pdf',
    engine: 'sample_verified',
    confidence: 0.96,
    rawText: [
      'Government of Karnataka',
      'INCOME CERTIFICATE',
      'Certificate No: RD0038987654321',
      'Applicant Name: Latha R',
      'Father / Husband Name: Ramesh Gowda',
      'Annual Income: Rs. 45,000',
      'Taluk: Bengaluru South',
      'District: Bengaluru Urban',
      'Date of Issue: 14/08/2025',
      'Issuing Authority: Tahsildar, Bengaluru South',
    ].join('\n'),
  },
  passbook: {
    docType: 'passbook',
    filename: 'sample_passbook.png',
    engine: 'sample_verified',
    confidence: 0.95,
    rawText: [
      'CANARA BANK - JAYANAGAR BRANCH',
      'Account Holder Name: Latha R',
      'Account No: 0421101048291',
      'IFSC: CNRB0000421',
      'Mobile: 9876543210',
    ].join('\n'),
  },
  ration: {
    docType: 'ration',
    filename: 'sample_ration_card.png',
    engine: 'sample_verified',
    confidence: 0.96,
    rawText: [
      'Karnataka Food & Civil Supplies',
      'Ration Card No: BPL-KA-902114',
      'Applicant Name: Latha R',
      'Taluk: Bengaluru South',
      'District: Bengaluru Urban',
    ].join('\n'),
  },
};

function cleanLineVal(str) {
  return String(str || '').replace(/\s+/g, ' ').trim();
}

function titleCaseIfAllCaps(str) {
  const s = cleanLineVal(str);
  if (!s) return '';
  if (s === s.toUpperCase() && /[A-Z]/.test(s)) {
    return s
      .toLowerCase()
      .split(' ')
      .map(w => (w.length <= 2 ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1)))
      .join(' ');
  }
  return s;
}

const NON_PERSON_NAME_LINE_RE =
  /(?:^|\b)(?:receipt|form|section|part|serial|sl\.?\s*no|sr\.?\s*no|declaration|signature|thumb|impression|passport|photo|photograph|application|applicant|farmer|account|holder|address|ration|scheme|yojana|village|taluk|district|state|pin\s*code|mobile|phone|gender|father|mother|husband|spouse|category|caste|income|aadhaar|uidai|unique|identification|authority|enrollment|enrolment|vid|pan\s*card|permanent|number|tax|department|ifsc|bank|branch|total|amount|annual|rupees|status|office|government|govemment|goverment|govt|india|indi|bharat|sarkar|republic|ministry|karnataka|bengaluru|mysuru|tahsildar|certificate|nadakacheri|atalji|janasnehi|kendra|dob|birth|year|date|issue|issued|valid|female|male|transgender|page\s*\d|enclosure|annexure|beneficiary|download|help|verified|original|digital|signed|your|bpl|apl|of|the|and|for|from)(?:\b|$)/i;

function isInstitutionalOrHeaderNoise(str) {
  const s = cleanLineVal(str).toLowerCase();
  if (!s) return true;
  if (NON_PERSON_NAME_LINE_RE.test(s)) return true;
  // Catch OCR distortions of "Government of India", "Income Tax Department", "Unique Identification Authority"
  if (/\bgov[a-z]{2,10}\b/i.test(s)) return true;
  if (/\bindi[a-z]{0,3}\b/i.test(s)) return true;
  if (/\bof\s+[a-z]{2,}/i.test(s)) return true;
  if (/(?:auth[oa]r[il]t|ident[il]f|dep[ao]rt|perm[ae]n|cert[il]f|republ|bhar[ao]t|sark[ao]r|aa?dha+r|karnat)/i.test(s)) return true;
  return false;
}

function hasWeirdMixedCase(word) {
  if (/^(?:Mc|Mac)[A-Z]/.test(word)) return false;
  return /[a-z][A-Z]/.test(word);
}

export function isPlausiblePersonName(candidate, { allowSingleLowercase = false } = {}) {
  const s = cleanLineVal(candidate);
  if (!s || s.length < 2 || s.length > 48) return false;
  if (/\d/.test(s)) return false;
  if (/[|_=+~`@#$%^&*<>[\]{}\\/()]/.test(s)) return false;
  if (isInstitutionalOrHeaderNoise(s)) return false;
  if (/^(?:no\.?|na|n\/a|nil|none|yes|ok|to)$/i.test(s)) return false;
  const words = s.split(/\s+/).filter(Boolean);
  if (!words.length || words.length > 5) return false;
  if (!allowSingleLowercase && words.length === 1 && s === s.toLowerCase()) return false;
  for (const w of words) {
    if (!/^[A-Za-z][A-Za-z.\-']*$/.test(w)) return false;
    if (hasWeirdMixedCase(w)) return false;
    const lettersOnly = w.replace(/[^A-Za-z]/g, '');
    if (lettersOnly.length >= 4 && !/[aeiouy]/i.test(lettersOnly)) return false;
  }
  return words.some(w => /^[A-Za-z.]{2,}$/.test(w));
}

function scoreNameCandidate(line, idx, { docType, dobIdx, relIdx, panIdx, toIdx, conf }) {
  const words = line.split(/\s+/).filter(Boolean);
  let score = 1;
  if (words.length >= 2 && words.length <= 4) score += 3;
  if (/^(?:[A-Z][A-Za-z.\-']*\s*)+$/.test(line) || line === line.toUpperCase()) score += 2;
  if (typeof conf === 'number') {
    if (conf < 0.55) return -10;
    if (conf >= 0.78) score += 2;
  }
  if (dobIdx >= 0 && idx < dobIdx && dobIdx - idx <= 4) {
    score += docType === 'pan' ? 5 : 4 + Math.max(0, 4 - (dobIdx - idx));
  }
  if (relIdx >= 0 && idx < relIdx && relIdx - idx <= 3) score += 5;
  if (docType === 'pan' && panIdx >= 0 && idx > panIdx && idx - panIdx <= 4) {
    score += 5 + Math.max(0, 4 - (idx - panIdx));
  }
  if (toIdx >= 0 && idx > toIdx && idx - toIdx <= 2) score += 4;
  if ((docType === 'aadhaar' || docType === 'pan') && idx <= 1 && words.length === 1) score -= 3;
  return score;
}

export function parseDocumentFields(rawText, docType = 'auto', ocrLines = []) {
  const text = String(rawText || '');
  const lines = text.split(/\r?\n/).map(l => cleanLineVal(l)).filter(Boolean);
  const fields = {};
  const lineConfMap = new Map();
  if (Array.isArray(ocrLines)) {
    for (const item of ocrLines) {
      const key = cleanLineVal(item?.text || '').toLowerCase();
      const c = Number(item?.confidence);
      if (key && Number.isFinite(c)) {
        lineConfMap.set(key, Math.max(lineConfMap.get(key) || 0, c));
      }
    }
  }

  // Aadhaar 12 digits
  const aadhaarMatch = text.match(/\b(\d{4}[\s-]?\d{4}[\s-]?\d{4})\b/);
  if (aadhaarMatch) {
    fields.aadhaar_number = aadhaarMatch[1].replace(/\D/g, '');
  }

  // PAN 10-char
  const panMatch = text.match(/\b([A-Z]{5}\d{4}[A-Z])\b/i);
  if (panMatch) {
    fields.pan_number = panMatch[1].toUpperCase();
  }

  // DOB / Dates
  const dobLabeled = text.match(/(?:DOB|Date of Birth|Birth)\s*[:\-]?\s*(\d{2}[\/\-]\d{2}[\/\-]\d{4})/i);
  if (dobLabeled) {
    fields.dob = dobLabeled[1].replace(/-/g, '/');
  } else if (docType === 'aadhaar' || docType === 'pan') {
    const anyDate = text.match(/\b(\d{2}[\/\-]\d{2}[\/\-]\d{4})\b/);
    if (anyDate) fields.dob = anyDate[1].replace(/-/g, '/');
  }

  // Gender (case-insensitive English/Kannada/Hindi + Aadhaar relationship cue fallback)
  if (/(?:\bfemale\b|fema[l1]e|\bmahila\b|\bstree\b|ಮಹಿಳೆ|ಸ್ತ್ರೀ|महिला|\bgender\s*[:\-]\s*f\b|\bsex\s*[:\-]\s*f\b|\b(?:d\/o|w\/o)\b)/i.test(text)) {
    fields.gender = 'Female';
  } else if (/(?:\bmale\b|ma[l1]e|ಪುರುಷ|पुरुष|\bgender\s*[:\-]\s*m\b|\bsex\s*[:\-]\s*m\b|\b(?:s\/o)\b)/i.test(text)) {
    fields.gender = 'Male';
  } else if (/\btransgender\b/i.test(text)) {
    fields.gender = 'Transgender';
  }

  // Father / Spouse Name (same-line or next-line label, plus S/O D/O W/O C/O with optional colon)
  const fatherLabeled = text.match(/(?:Father(?:'s)?(?:[ \t]*\/[ \t]*(?:Husband|Spouse))?[ \t]*Name|\b(?:S\/O|D\/O|W\/O|C\/O)\b)[ \t]*[:\-]?[ \t]*([A-Za-z. \t]{2,48})/i);
  if (fatherLabeled) {
    const cleanedFather = cleanLineVal(fatherLabeled[1].split(',')[0]);
    if (isPlausiblePersonName(cleanedFather, { allowSingleLowercase: true })) {
      fields.father_spouse_name = titleCaseIfAllCaps(cleanedFather);
    }
  } else {
    for (let i = 0; i < lines.length - 1; i++) {
      if (/^(?:Father(?:'s)?(?:[ \t]*\/[ \t]*(?:Husband|Spouse))?[ \t]*Name|S\/O|D\/O|W\/O|C\/O)(?:[ \t]*\/.*)?[ \t]*[:\-]?$/i.test(lines[i])) {
        const nextLine = cleanLineVal(lines[i + 1].split(',')[0]);
        if (isPlausiblePersonName(nextLine, { allowSingleLowercase: true })) {
          fields.father_spouse_name = titleCaseIfAllCaps(nextLine);
          break;
        }
      }
    }
  }

  // Mother Name (same-line or next-line label)
  const motherLabeled = text.match(/Mother(?:'s)?[ \t]*Name[ \t]*[:\-]?[ \t]*([A-Za-z. \t]{2,48})/i);
  if (motherLabeled) {
    const cleanedMother = cleanLineVal(motherLabeled[1].split(',')[0]);
    if (isPlausiblePersonName(cleanedMother, { allowSingleLowercase: true })) {
      fields.mother_name = titleCaseIfAllCaps(cleanedMother);
    }
  } else {
    for (let i = 0; i < lines.length - 1; i++) {
      if (/^Mother(?:'s)?[ \t]*Name(?:[ \t]*\/.*)?[ \t]*[:\-]?$/i.test(lines[i])) {
        const nextLine = cleanLineVal(lines[i + 1].split(',')[0]);
        if (isPlausiblePersonName(nextLine, { allowSingleLowercase: true })) {
          fields.mother_name = titleCaseIfAllCaps(nextLine);
          break;
        }
      }
    }
  }

  // Full Name (explicit label first, then next-line label, then anchored person-name scoring)
  const nameLabeled = text.match(/(?:^|\b)(?!(?:Father|Mother|Husband|Spouse|Parent|Guardian|Bank|Branch|Village|Taluk|District|Scheme|Caste|Authority|Department)(?:'s)?[ \t]+Name)(?:Applicant'?s?[ \t]*Name|Account[ \t]*Holder'?s?[ \t]*Name|Holder'?s?[ \t]*Name|Beneficiary[ \t]*Name|Name)[ \t]*[:\-][ \t]*([A-Za-z. \t]{2,48})/i);
  if (nameLabeled && isPlausiblePersonName(nameLabeled[1], { allowSingleLowercase: true })) {
    fields.full_name = titleCaseIfAllCaps(nameLabeled[1]);
  } else {
    for (let i = 0; i < lines.length - 1; i++) {
      if (/^(?:Applicant'?s?[ \t]*Name|Account[ \t]*Holder'?s?[ \t]*Name|Holder'?s?[ \t]*Name|Beneficiary[ \t]*Name|Name)(?:[ \t]*\/.*)?[ \t]*[:\-]?$/i.test(lines[i])) {
        const nextLine = lines[i + 1];
        if (isPlausiblePersonName(nextLine, { allowSingleLowercase: true })) {
          fields.full_name = titleCaseIfAllCaps(nextLine);
          break;
        }
      }
    }
  }

  const dobIdx = lines.findIndex(l => /(?:DOB|Date of Birth|Birth|Year of Birth|YOB|\d{2}[\/\-]\d{2}[\/\-]\d{4})/i.test(l));
  const relIdx = lines.findIndex(l => /(?:S\/O|D\/O|W\/O|C\/O|Father)/i.test(l));
  const panIdx = lines.findIndex(l => /\b[A-Z]{5}\d{4}[A-Z]\b/i.test(l));
  const toIdx = lines.findIndex(l => /^To[,:\s]*$/i.test(l));
  const fatherNorm = cleanLineVal(fields.father_spouse_name || '').toLowerCase();
  const motherNorm = cleanLineVal(fields.mother_name || '').toLowerCase();

  if (!fields.full_name) {
    let bestCandidate = '';
    let bestIdx = -1;
    let bestScore = 0;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (fatherNorm && line.toLowerCase() === fatherNorm) continue;
      if (motherNorm && line.toLowerCase() === motherNorm) continue;
      if (i > 0 && /(?:Father|Mother|Husband|Spouse|S\/O|D\/O|W\/O|C\/O)/i.test(lines[i - 1])) continue;
      if (!isPlausiblePersonName(line)) continue;
      if (!/^[A-Za-z. \t\-']{3,42}$/.test(line)) continue;
      const conf = lineConfMap.get(line.toLowerCase());
      const score = scoreNameCandidate(line, i, { docType, dobIdx, relIdx, panIdx, toIdx, conf });
      if (score > bestScore) {
        bestScore = score;
        bestCandidate = line;
        bestIdx = i;
      }
    }
    if (bestCandidate && bestScore > 0) {
      fields.full_name = titleCaseIfAllCaps(bestCandidate);
    }

    // Classic PAN layout fallback for Father Name (line right after Applicant Name and before DOB)
    if (docType === 'pan' && !fields.father_spouse_name && bestIdx >= 0) {
      const stopIdx = dobIdx > bestIdx ? dobIdx : Math.min(lines.length, bestIdx + 3);
      for (let j = bestIdx + 1; j < stopIdx; j++) {
        const cand = lines[j];
        if (isPlausiblePersonName(cand) && /^[A-Za-z. \t\-']{3,42}$/.test(cand)) {
          fields.father_spouse_name = titleCaseIfAllCaps(cand);
          break;
        }
      }
    }
  }

  // PIN code
  const pinMatch = text.match(/\b([1-9]\d{5})\b/);
  if (pinMatch) fields.pin_code = pinMatch[1];

  // Mobile number
  const mobileMatch = text.match(/(?:Mobile|Phone|Mob)\s*[:\-]?\s*(?:\+91[\s-]?)?([6-9]\d{9})\b/i);
  if (mobileMatch) fields.mobile_number = mobileMatch[1];

  // Ration Card Number
  const rationMatch = text.match(/(?:Ration[ \t]*Card(?:[ \t]*No\.?)?|RC)[ \t]*[:\-]?[ \t]*([A-Z0-9\-]{6,20})/i);
  if (rationMatch) fields.ration_card_number = rationMatch[1].toUpperCase();

  // Karnataka RD certificate number (RD + digits)
  const rdMatch = text.match(/\b(RD\d{9,16})\b/i);
  if (rdMatch) {
    if (docType === 'income') fields.income_rd_number = rdMatch[1].toUpperCase();
    else fields.rd_certificate_no = rdMatch[1].toUpperCase();
  }

  // Caste & Category (e.g. Category-3A)
  const casteMatch = text.match(/Caste[ \t]*[:\-][ \t]*([A-Za-z0-9 \t\-()]{2,40})/i);
  if (casteMatch) fields.caste_name = cleanLineVal(casteMatch[1]);

  const catMatch = text.match(/(?:Backward[ \t]*Class[ \t]*)?Category[ \t]*[:\-]?[ \t]*(Category[- \t]*[123][AB]?|Cat[- \t]*[123][AB]?|OBC|SC|ST|General)/i);
  if (catMatch) {
    fields.caste_category = cleanLineVal(catMatch[1]).replace(/^Cat[- \t]*/i, 'Category-');
    if (/\b(?:Category|OBC)\b/i.test(fields.caste_category)) {
      fields.social_category = 'OBC / Category-3A';
    } else if (/^SC$/i.test(fields.caste_category)) {
      fields.social_category = 'SC';
    } else if (/^ST$/i.test(fields.caste_category)) {
      fields.social_category = 'ST';
    }
  }

  // Annual Income
  const incMatch = text.match(/(?:Annual[ \t]*Income|Total[ \t]*Income|Income)[ \t]*[:\-]?[ \t]*(?:Rs\.?|INR|₹)?[ \t]*([\d,]{3,12})/i);
  if (incMatch) {
    fields.annual_income = incMatch[1].replace(/,/g, '');
  }

  // Taluk & District (e.g., Bengaluru South / Bengaluru Urban)
  const talukMatch = text.match(/Taluk[ \t]*[:\-][ \t]*([A-Za-z \t]{3,28})/i) || text.match(/([A-Za-z]+(?:[ \t]+[A-Za-z]+){0,2})[ \t]+Taluk\b/i);
  if (talukMatch) fields.taluk = cleanLineVal(talukMatch[1]);

  const distMatch = text.match(/District[ \t]*[:\-][ \t]*([A-Za-z \t]{3,28})/i) || text.match(/([A-Za-z]+(?:[ \t]+[A-Za-z]+){0,2})[ \t]+District\b/i);
  if (distMatch) fields.district = cleanLineVal(distMatch[1]);

  if (!fields.district && /bengaluru\s+urban/i.test(text)) fields.district = 'Bengaluru Urban';
  if (!fields.taluk && /bengaluru\s+south/i.test(text)) fields.taluk = 'Bengaluru South';

  // Issue Date & Issuing Authority
  const issueDateMatch = text.match(/(?:Date of Issue|Issue Date|Issued on)\s*[:\-]\s*(\d{2}[\/\-]\d{2}[\/\-]\d{4})/i);
  if (issueDateMatch) fields.certificate_issue_date = issueDateMatch[1].replace(/-/g, '/');

  const authMatch = text.match(/Issuing Authority\s*[:\-]\s*([^\n\r]+)/i);
  if (authMatch) fields.issuing_authority = cleanLineVal(authMatch[1]);

  // Address subfields (House / Street)
  const addrLine = lines.find(l => /(?:#\d+|house|flat|cross|main|road|street|block|ward|nagar|village)/i.test(l) && !/address\s*[:\-]?\s*$/i.test(l));
  if (addrLine) {
    const cleanedAddr = addrLine
      .replace(/^Address\s*[:\-]\s*/i, '')
      .replace(/^(?:S\/O|D\/O|W\/O|C\/O)\s*[:\-]?\s*[^,]+,\s*/i, '');
    const parts = cleanedAddr.split(',').map(p => p.trim()).filter(Boolean);
    if (parts.length >= 2) {
      fields.house_building = parts[0];
      fields.street_locality = parts.slice(1, 3).join(', ');
    } else if (parts.length === 1) {
      fields.street_locality = parts[0];
    }
  }

  // Bank Account & IFSC
  const ifscMatch = text.match(/\b([A-Z]{4}0[A-Z0-9]{6})\b/i);
  if (ifscMatch) fields.ifsc_code = ifscMatch[1].toUpperCase();

  const acctMatch = text.match(/(?:Account\s*(?:No|Number)|A\/C)\s*[:\-]?\s*(\d{9,18})/i);
  if (acctMatch) fields.bank_account_number = acctMatch[1];

  return fields;
}

async function runTesseractFallback(file) {
  if (!file.type?.startsWith('image/')) {
    return {
      engine: 'tesseract_js_filename_fallback',
      confidence: 0.4,
      text: `Uploaded document: ${file.name}`,
      orientation_used: 0,
      passes_run: ['client_fallback'],
    };
  }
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
    return {
      engine: 'tesseract_js_fallback',
      confidence: (result?.data?.confidence || 65) / 100,
      text: result?.data?.text || '',
      orientation_used: 0,
      passes_run: ['tesseract_fallback'],
    };
  } finally {
    if (worker) await worker.terminate().catch(() => {});
    URL.revokeObjectURL(url);
  }
}

export async function runDocumentOcr(file, docType, backendBaseUrl = 'http://127.0.0.1:8000') {
  const form = new FormData();
  form.append('file', file);
  form.append('doc_type', docType || 'auto');

  let ocrData;
  try {
    const resp = await fetch(`${backendBaseUrl}/api/ocr`, {
      method: 'POST',
      body: form,
    });
    if (!resp.ok) throw new Error(`OCR API returned ${resp.status}`);
    ocrData = await resp.json();
  } catch {
    ocrData = await runTesseractFallback(file);
  }

  const fields = parseDocumentFields(ocrData.text || '', docType, ocrData.lines || []);
  return {
    docType,
    filename: file.name,
    engine: ocrData.engine || 'rapidocr+opencv+pymupdf',
    confidence: ocrData.confidence || 0,
    orientationUsed: ocrData.orientation_used || 0,
    passesRun: ocrData.passes_run || [],
    rawText: ocrData.text || '',
    fields,
  };
}

export function mergeAadhaarSides(frontDoc, backDoc) {
  const frontFields = frontDoc?.fields || {};
  const backFields = backDoc?.fields || {};
  const mergedFields = { ...backFields, ...frontFields };

  for (const key of ['father_spouse_name', 'mother_name', 'address', 'house_building', 'street_locality', 'pin_code', 'district', 'taluk']) {
    if (!mergedFields[key] && backFields[key]) {
      mergedFields[key] = backFields[key];
    }
  }
  for (const key of ['full_name', 'dob', 'gender', 'aadhaar_number']) {
    if (frontFields[key]) mergedFields[key] = frontFields[key];
    else if (backFields[key]) mergedFields[key] = backFields[key];
  }

  const labelParts = [];
  if (frontDoc?.filename) labelParts.push(`Front: ${frontDoc.filename}`);
  if (backDoc?.filename) labelParts.push(`Back: ${backDoc.filename}`);

  return {
    docType: 'aadhaar',
    filename: labelParts.join(' · ') || 'Aadhaar Card',
    engine: frontDoc?.engine || backDoc?.engine || 'rapidocr+opencv+pymupdf',
    confidence: Math.max(frontDoc?.confidence || 0, backDoc?.confidence || 0),
    orientationUsed: frontDoc?.orientationUsed || backDoc?.orientationUsed || 0,
    passesRun: Array.from(new Set([...(frontDoc?.passesRun || []), ...(backDoc?.passesRun || [])])),
    rawText: [frontDoc?.rawText, backDoc?.rawText].filter(Boolean).join('\n'),
    fields: mergedFields,
    front: frontDoc || null,
    back: backDoc || null,
  };
}
