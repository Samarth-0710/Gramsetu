import Sanscript from '@indic-transliteration/sanscript';

export const GEMINI_MODELS = [
  'gemini-2.5-flash-lite',
  'gemini-3.5-flash-lite',
  'gemini-3.6-flash',
  'gemini-3.8-flash',
];

export const GEMINI_NORMALIZE_MODELS = GEMINI_MODELS;

const GEMINI_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models';

let sessionGeminiKey = '';

export function setSessionGeminiApiKey(key = '') {
  sessionGeminiKey = String(key || '').trim();
}

export function getGeminiApiKey(overrideKey = '') {
  const override = String(overrideKey ?? '').trim();
  const session = String(sessionGeminiKey ?? '').trim();
  const viteEnv = typeof import.meta !== 'undefined' && import.meta.env
    ? String(import.meta.env.VITE_GEMINI_API_KEY ?? '').trim()
    : '';
  const geminiEnv = typeof import.meta !== 'undefined' && import.meta.env
    ? String(import.meta.env.GEMINI_API_KEY ?? '').trim()
    : '';
  return override || session || viteEnv || geminiEnv;
}

export function missingApiKeyMessage() {
  return 'Gemini API key is missing (VITE_GEMINI_API_KEY). Add VITE_GEMINI_API_KEY=your_key to .env and restart Vite, or enter a session key below.';
}

function parseJsonText(rawText) {
  const cleaned = String(rawText || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  if (!cleaned) throw new Error('Empty JSON response from Gemini');
  return JSON.parse(cleaned);
}

function isApiKeyError(status, message) {
  return (status === 400 || status === 401 || status === 403) &&
    /api[_ ]?key|permission_denied|unauthenticated/i.test(message);
}

const unavailableModels = new Set();
let preferredNormalizeModel = '';

export async function callGeminiWithFallback({
  parts,
  generationConfig,
  apiKey,
  fetchImpl = fetch,
  onStatus = () => {},
  timeoutMs = 8000,
  models = GEMINI_MODELS,
}) {
  const key = getGeminiApiKey(apiKey);
  if (!key) throw new Error(missingApiKeyMessage());

  const useCache = typeof window !== 'undefined' && fetchImpl === fetch;
  let ordered = useCache
    ? models.filter(m => !unavailableModels.has(m))
    : models;
  if (useCache && preferredNormalizeModel && ordered.includes(preferredNormalizeModel)) {
    ordered = [preferredNormalizeModel, ...ordered.filter(m => m !== preferredNormalizeModel)];
  }
  const modelsToTry = ordered.length ? ordered : models;

  const errors = [];
  for (const model of modelsToTry) {
    onStatus(`Scanning with ${model}…`);
    const timerController = new AbortController();
    const timer = setTimeout(() => timerController.abort(), timeoutMs);
    try {
      const response = await fetchImpl(
        `${GEMINI_ENDPOINT}/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: timerController.signal,
          body: JSON.stringify({
            contents: [{ role: 'user', parts }],
            generationConfig,
          }),
        },
      );
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        const message = payload?.error?.message || `HTTP ${response.status}`;
        if (isApiKeyError(response.status, message)) {
          throw new GeminiAuthError(`Gemini API key rejected: ${message}`);
        }
        if (response.status === 404 && useCache) {
          unavailableModels.add(model);
        }
        errors.push(`${model}: ${message}`);
        continue;
      }
      const text = payload?.candidates?.[0]?.content?.parts
        ?.map(p => p.text || '')
        .join('')
        .trim();
      if (!text) {
        errors.push(`${model}: empty response`);
        continue;
      }
      if (useCache && models === GEMINI_NORMALIZE_MODELS) {
        preferredNormalizeModel = model;
      }
      return { text, model };
    } catch (error) {
      if (error instanceof GeminiAuthError) throw error;
      const msg = error?.name === 'AbortError' ? `timed out (${timeoutMs}ms)` : (error.message || 'request failed');
      errors.push(`${model}: ${msg}`);
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error(`All Gemini models failed (${errors.join(' | ')})`);
}

class GeminiAuthError extends Error {}

function toSnakeId(raw, index) {
  const base = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return base || `field_${index + 1}`;
}

export function detectDatePart(id, label) {
  const text = `${id || ''} ${label || ''}`.toLowerCase();
  if (/\b(day|dd)\b/.test(text) && !/\b(month|mm|year|yyyy)\b/.test(text)) return 'day';
  if (/\b(month|mm)\b/.test(text) && !/\b(day|dd|year|yyyy)\b/.test(text)) return 'month';
  if (/\b(year|yyyy)\b/.test(text) && !/\b(day|dd|month|mm)\b/.test(text)) return 'year';
  return '';
}

function isCombinedDateField(id, label) {
  if (detectDatePart(id, label)) return false;
  const text = `${id || ''} ${label || ''}`.toLowerCase();
  return /\b(date\s*of\s*birth|dob|birth\s*date|declaration\s*date|dd\s*[/\\-]\s*mm\s*[/\\-]\s*yyyy|day\s*\(?dd\)?\s*[/\\-]\s*month)\b/.test(text) ||
    (/\bdate\b/.test(text) && /\b(day|month|year|dd|mm|yyyy)\b/.test(text));
}

export function expandDateFields(fields) {
  const expanded = [];
  const usedIds = new Set(fields.map(f => f.id));
  const uniqueId = candidate => {
    let id = candidate;
    let n = 2;
    while (usedIds.has(id)) id = `${candidate}_${n++}`;
    usedIds.add(id);
    return id;
  };

  for (const field of fields) {
    const existingPart = field.datePart || detectDatePart(field.id, field.label);
    if (existingPart) {
      expanded.push({ ...field, datePart: existingPart });
      continue;
    }
    if (!isCombinedDateField(field.id, field.label)) {
      expanded.push(field);
      continue;
    }

    const baseLabel = field.label.replace(/\s*\(?\s*dd\s*[/\\-]\s*mm\s*[/\\-]\s*yyyy\s*\)?/ig, '')
      .replace(/:\s*day\s*\(?dd\)?.*$/i, '')
      .trim() || 'Date of Birth';
    const [ymin, xmin, ymax, xmax] = field.box_2d;
    const width = Math.max(60, xmax - xmin);

    // Split combined date box proportionally into separate Day (DD), Month (MM), Year (YYYY) boxes
    const slices = [
      ['day', 'Day (DD)', `What is the Day (1 to 31) for ${baseLabel}?`, [ymin, xmin, ymax, Math.min(1000, xmin + Math.round(width * 0.27))]],
      ['month', 'Month (MM)', `What is the Month (1 to 12) for ${baseLabel}?`, [ymin, Math.min(1000, xmin + Math.round(width * 0.34)), ymax, Math.min(1000, xmin + Math.round(width * 0.62))]],
      ['year', 'Year (YYYY)', `What is the 4-digit Year for ${baseLabel}?`, [ymin, Math.min(1000, xmin + Math.round(width * 0.68)), ymax, xmax]],
    ];

    for (const [part, suffix, prompt, box_2d] of slices) {
      expanded.push({
        id: uniqueId(`${field.id}_${part}`),
        label: `${baseLabel} - ${suffix}`,
        prompt,
        page: field.page,
        box_2d,
        datePart: part,
      });
    }
  }
  return expanded;
}

export function normalizeExtractedFields(raw, numPages = 1) {
  const list = Array.isArray(raw) ? raw : Array.isArray(raw?.fields) ? raw.fields : [];
  const used = new Set();
  const normalized = [];

  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    if (!item || typeof item !== 'object') continue;
    const label = String(item.label || '').trim();
    if (!label) continue;
    if (/(office\s*use|for\s*official|verification\s*by|signature|thumb\s*impression|passport\s*photo|photograph)/i.test(label)) {
      continue;
    }

    let id = toSnakeId(item.id || label, i);
    while (used.has(id)) id = `${id}_${used.size + 1}`;
    used.add(id);

    const prompt = String(item.prompt || `Please tell me ${label}.`).trim();
    const pageNum = Math.min(Math.max(1, Math.round(Number(item.page) || 1)), Math.max(1, numPages));

    const box = Array.isArray(item.box_2d) ? item.box_2d.map(Number) : [0, 0, 0, 0];
    if (box.length !== 4 || box.some(Number.isNaN)) continue;
    let [ymin, xmin, ymax, xmax] = box.map(v => Math.min(1000, Math.max(0, Math.round(v))));
    if (ymax <= ymin) ymax = Math.min(1000, ymin + 24);
    if (xmax <= xmin) xmax = Math.min(1000, xmin + 120);

    normalized.push({
      id,
      label,
      prompt,
      page: pageNum,
      box_2d: [ymin, xmin, ymax, xmax],
    });
  }
  return expandDateFields(normalized);
}

export async function scanPdfWithGemini(pageImages, { apiKey, fetchImpl, onStatus } = {}) {
  if (!pageImages?.length) throw new Error('No PDF pages provided for scanning.');

  const instruction = [
    'You are analyzing a multi-page PDF form.',
    'Extract EVERY visible fillable citizen/applicant input field across all pages in top-to-bottom reading order.',
    'STRICTLY SKIP and DO NOT include:',
    '- Instructions, guidelines, eligibility criteria, notes, or explanatory paragraphs',
    '- "For Office Use Only", verification, official stamp, or receiving-office blocks',
    '- Signature boxes, thumb impression boxes, or photograph/photo boxes',
    '- Static headings, titles, or labels that have no fillable blank/box',
    '',
    'For each fillable citizen field, return an object with:',
    '- id: concise unique snake_case identifier (e.g. "district", "applicant_name", "mobile_number")',
    '- label: clear, human-readable English label (e.g. "District", "Applicant Full Name")',
    '- prompt: a concise, natural spoken question (5-10 words max, no parenthetical notes, e.g. "What is the district?")',
    '- page: 1-based page number where the fillable blank appears',
    '- box_2d: [ymin, xmin, ymax, xmax] integer coordinates normalized 0 to 1000 pointing tightly to the FILLABLE BLANK/LINE/BOX where the answer text should be stamped (not the printed question label).',
    '- IMPORTANT FOR DATES (such as Date of Birth DD/MM/YYYY or Declaration Date): ALWAYS split date fields into 3 separate entries — Day (DD), Month (MM), and Year (YYYY) — with each box_2d tightly wrapping only its own DD, MM, or YYYY box so values never spill into neighboring boxes.',
    '',
    'Return ONLY a JSON array of these field objects in top-to-bottom reading order.',
  ].join('\n');

  const parts = [{ text: instruction }];
  for (const img of pageImages) {
    parts.push({ text: `Page ${img.page} of ${pageImages.length}:` });
    parts.push({ inlineData: { mimeType: img.mimeType || 'image/jpeg', data: img.base64 } });
  }

  const generationConfig = {
    temperature: 0.1,
    responseMimeType: 'application/json',
    responseSchema: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          id: { type: 'STRING' },
          label: { type: 'STRING' },
          prompt: { type: 'STRING' },
          page: { type: 'INTEGER' },
          box_2d: { type: 'ARRAY', items: { type: 'INTEGER' } },
        },
        required: ['id', 'label', 'prompt', 'page', 'box_2d'],
      },
    },
  };

  const { text, model } = await callGeminiWithFallback({
    parts,
    generationConfig,
    apiKey,
    fetchImpl,
    onStatus,
    timeoutMs: 18000,
  });

  const parsed = parseJsonText(text);
  const fields = normalizeExtractedFields(parsed, pageImages.length);
  if (!fields.length) {
    throw new Error(`Gemini (${model}) found no fillable citizen fields in this PDF.`);
  }
  return { fields, model };
}

export function fallbackCleanEnglish(spokenText) {
  let text = String(spokenText || '').trim();
  if (!text) return '';
  text = text
    .replace(/[೦-೯]/g, d => String(d.charCodeAt(0) - 0x0ce6))
    .replace(/[०-९]/g, d => String(d.charCodeAt(0) - 0x0966))
    .replace(/[౦-౯]/g, d => String(d.charCodeAt(0) - 0x0c66));

  if (/[\u0c80-\u0cff]/.test(text)) {
    text = Sanscript.t(text, 'kannada', 'iast');
  } else if (/[\u0900-\u097f]/.test(text)) {
    text = Sanscript.t(text, 'devanagari', 'iast');
  } else if (/[\u0c00-\u0c7f]/.test(text)) {
    text = Sanscript.t(text, 'telugu', 'iast');
  }
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\x20-\x7e]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const FILLER_RE = /\b(my|is|am|i|the|this|that|please|hello|sir|madam|from|live|in|here|called|number|name)\b/i;

const MONTH_MAP = {
  january: '01', jan: '01', february: '02', feb: '02', march: '03', mar: '03',
  april: '04', apr: '04', may: '05', june: '06', jun: '06',
  july: '07', jul: '07', august: '08', aug: '08', september: '09', sep: '09', sept: '09',
  october: '10', oct: '10', november: '11', nov: '11', december: '12', dec: '12',
};

export function normalizeDatePart(raw, part) {
  const clean = String(raw || '')
    .trim()
    .replace(/[೦-೯]/g, d => String(d.charCodeAt(0) - 0x0ce6))
    .replace(/[०-९]/g, d => String(d.charCodeAt(0) - 0x0966))
    .replace(/[౦-౯]/g, d => String(d.charCodeAt(0) - 0x0c66))
    .replace(/(\d)(?:st|nd|rd|th)\b/gi, '$1')
    .replace(/[.!?।,]+$/g, '')
    .trim();

  if (part === 'month') {
    const byName = MONTH_MAP[clean.toLowerCase()];
    if (byName) return byName;
    const digits = clean.match(/\b(\d{1,2})\b/)?.[1];
    if (digits && Number(digits) >= 1 && Number(digits) <= 12) return digits.padStart(2, '0');
    return null;
  }
  if (part === 'day') {
    const digits = clean.match(/\b(\d{1,2})\b/)?.[1];
    if (digits && Number(digits) >= 1 && Number(digits) <= 31) return digits.padStart(2, '0');
    return null;
  }
  if (part === 'year') {
    const digits = clean.match(/\b(19\d{2}|20\d{2})\b/)?.[1];
    if (digits) return digits;
    return null;
  }
  return null;
}

export function fastCleanEnglishMatch(raw, { sourceLang = 'en-IN', fieldRule = 'text', options = null } = {}) {
  const text = String(raw || '').trim();
  if (!text) return null;
  if (fieldRule === 'date_day') return normalizeDatePart(text, 'day');
  if (fieldRule === 'date_month') return normalizeDatePart(text, 'month');
  if (fieldRule === 'date_year') return normalizeDatePart(text, 'year');
  if (Array.isArray(options) && options.length) {
    const matched = options.find(opt => opt.toLowerCase() === text.toLowerCase());
    if (matched) return matched;
  }
  if (/^\d{1,18}$/.test(text) || /^\d{2}\/\d{2}\/\d{4}$/.test(text) || /^[A-Z]{4}0[A-Z0-9]{6}$/.test(text)) {
    return text;
  }
  if (fieldRule === 'text' && String(sourceLang).toLowerCase().startsWith('en') && /^[\x20-\x7e]{1,40}$/.test(text)) {
    if (!FILLER_RE.test(text) && !/[.!?]$/.test(text)) {
      const alphaTokens = text.split(/\s+/).filter(t => /[A-Za-z]/.test(t));
      if (alphaTokens.length && alphaTokens.every(t => /^[A-Z][A-Za-z0-9'.-]*$/.test(t))) {
        return text;
      }
    }
  }
  return null;
}

export async function normalizeAnswerWithGemini({
  spokenText,
  sourceLang = 'en-IN',
  fieldLabel = '',
  fieldPrompt = '',
  fieldRule = 'text',
  options = null,
  apiKey,
  fetchImpl,
  onStatus = () => {},
} = {}) {
  const raw = String(spokenText || '').trim();
  if (!raw) return { value: '', source: 'empty', model: '', reason: '' };

  const fastMatch = fastCleanEnglishMatch(raw, { sourceLang, fieldRule, options });
  if (fastMatch) {
    return { value: fastMatch, source: 'fast-path', model: '', reason: '' };
  }

  const key = getGeminiApiKey(apiKey);
  if (!key) {
    const reason = 'VITE_GEMINI_API_KEY missing';
    console.warn(`[GramSetu Gemini] Normalization skipped (${reason}); using fallback for "${raw}"`);
    return { value: fallbackCleanEnglish(raw), source: 'fallback', model: '', reason };
  }

  const opts = Array.isArray(options) && options.length ? `Choices: ${options.join(', ')}.` : '';
  const dateHint = fieldRule === 'date_day' ? 'Output ONLY 2-digit Day (01-31).'
    : fieldRule === 'date_month' ? 'Output ONLY 2-digit Month (01-12).'
      : fieldRule === 'date_year' ? 'Output ONLY 4-digit Year (YYYY).'
        : 'DD/MM/YYYY dates, digits-only numbers.';
  const instruction = [
    `Normalize spoken answer (${sourceLang}) for "${fieldLabel}". ${opts}`,
    `Input: "${raw}"`,
    `Fix spelling/phonetics ("bemgaluru"->"Bengaluru", "karnataka"->"Karnataka"), translate to English, Title Case names/places, ${dateHint} Output ONLY the clean value.`,
  ].join('\n');

  try {
    const { text, model } = await callGeminiWithFallback({
      parts: [{ text: instruction }],
      generationConfig: { temperature: 0, maxOutputTokens: 32 },
      apiKey: key,
      fetchImpl,
      onStatus,
      timeoutMs: 3500,
      models: GEMINI_NORMALIZE_MODELS,
    });
    const cleaned = text
      .replace(/^["'`]+|["'`]+$/g, '')
      .replace(/[.!?।,;]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!cleaned) {
      const reason = `Gemini (${model}) returned empty output`;
      console.warn(`[GramSetu Gemini] ${reason}; using fallback for "${raw}"`);
      return { value: fallbackCleanEnglish(raw), source: 'fallback', model, reason };
    }
    const asciiSafe = cleaned
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .replace(/[^\x20-\x7e]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return { value: asciiSafe || fallbackCleanEnglish(raw), source: 'gemini', model, reason: '' };
  } catch (error) {
    const reason = error?.message || 'Gemini request failed';
    console.warn(`[GramSetu Gemini] Normalization failed (${reason}); using fallback for "${raw}"`);
    return { value: fallbackCleanEnglish(raw), source: 'fallback', model: '', reason };
  }
}

export async function translateAnswerToEnglish(params = {}) {
  const res = await normalizeAnswerWithGemini(params);
  return res.value;
}

export async function transcribeAudioWithGemini({
  wavBase64,
  mimeType = 'audio/wav',
  sourceLang = 'en-IN',
  apiKey,
  fetchImpl,
  onStatus = () => {},
} = {}) {
  if (!wavBase64) throw new Error('No audio recorded to transcribe.');
  const key = getGeminiApiKey(apiKey);
  if (!key) throw new Error(missingApiKeyMessage());

  const instruction = [
    `Transcribe this spoken citizen audio (expected language: ${sourceLang}).`,
    'Output ONLY the spoken words cleanly as plain text with no commentary or quotes.',
  ].join('\n');

  const { text, model } = await callGeminiWithFallback({
    parts: [
      { text: instruction },
      { inlineData: { mimeType, data: wavBase64 } },
    ],
    generationConfig: { temperature: 0, maxOutputTokens: 64 },
    apiKey: key,
    fetchImpl,
    onStatus,
    timeoutMs: 12000,
    models: GEMINI_NORMALIZE_MODELS,
  });
  const transcript = text.replace(/^["'`]+|["'`]+$/g, '').trim();
  if (!transcript) throw new Error(`Gemini (${model}) returned an empty transcription.`);
  return { transcript, model };
}

export async function translatePrompts(fields, targetLocale, { apiKey, fetchImpl } = {}) {
  const short = String(targetLocale || 'en').split('-')[0].toLowerCase();
  if (short === 'en' || !fields?.length) {
    return Object.fromEntries((fields || []).map(f => [f.id, f.prompt]));
  }
  const key = getGeminiApiKey(apiKey);
  if (!key) return Object.fromEntries(fields.map(f => [f.id, f.prompt]));

  const langNames = { te: 'Telugu', kn: 'Kannada', hi: 'Hindi' };
  const langName = langNames[short] || 'English';
  const payload = fields.map(f => ({ id: f.id, label: f.label, prompt: f.prompt }));
  const instruction = [
    `Translate each form question into concise, natural spoken ${langName} (5-10 words).`,
    'Keep separate Day, Month, and Year date questions clearly distinct.',
    'Return ONLY a JSON array of objects with { "id": "...", "prompt": "..." } preserving every id.',
    JSON.stringify(payload),
  ].join('\n');

  try {
    const { text } = await callGeminiWithFallback({
      parts: [{ text: instruction }],
      generationConfig: {
        temperature: 0.1,
        maxOutputTokens: 1024,
        responseMimeType: 'application/json',
      },
      apiKey: key,
      fetchImpl,
      timeoutMs: 6000,
      models: GEMINI_NORMALIZE_MODELS,
    });
    const parsed = parseJsonText(text);
    const items = Array.isArray(parsed) ? parsed : [];
    const map = Object.fromEntries(fields.map(f => [f.id, f.prompt]));
    for (const item of items) {
      if (item?.id && item?.prompt) map[item.id] = String(item.prompt).trim();
    }
    return map;
  } catch {
    return Object.fromEntries(fields.map(f => [f.id, f.prompt]));
  }
}
