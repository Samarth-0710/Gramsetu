import { command, readback } from './commands.js';
import { concisePrompt } from './voice.js';
import { renderAllPdfPages } from './documents.js';
import {
  getGeminiApiKey,
  missingApiKeyMessage,
  normalizeAnswerWithGemini,
  normalizeDatePart,
  scanPdfWithGemini,
  setSessionGeminiApiKey,
  translatePrompts,
} from './gemini.js';
import { filledPdfFilename, stampDynamicPdf } from './pdf.js';

const VOICE_LANGUAGES = [
  { locale: 'te-IN', label: 'తెలుగు · Telugu (te-IN)' },
  { locale: 'kn-IN', label: 'ಕನ್ನಡ · Kannada (kn-IN)' },
  { locale: 'hi-IN', label: 'हिन्दी · Hindi (hi-IN)' },
  { locale: 'en-IN', label: 'English (en-IN)' },
];

const CONFIRM_TEXT = {
  'en-IN': v => `${readback(v, 'en')}. Say yes or no.`,
  'kn-IN': v => `${readback(v, 'kn')}. ಹೌದು ಅಥವಾ ಇಲ್ಲ ಹೇಳಿ.`,
  'hi-IN': v => `${readback(v, 'hi')}. हाँ या नहीं कहें।`,
  'te-IN': v => `${readback(v, 'te')}. అవును లేదా కాదు చెప్పండి.`,
};

function make(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function button(text, action, className) {
  const node = make('button', text, className);
  node.type = 'button';
  node.onclick = action;
  return node;
}

export function createDynamicFlow({
  host,
  paperHost,
  voice,
  onStatus,
  onDownload,
  onUseCalibrated,
}) {
  let active = true;
  let pdf = null;
  let fields = [];
  let values = {};
  let lang = 'en-IN';
  let activeIndex = 0;
  let phase = 'idle';
  let voiceAutoResume = false;
  let interimTranscript = '';
  let pendingConfirm = null;
  let modelUsed = '';
  let scanError = '';
  let sessionApiKey = '';
  let loopToken = 0;
  let confirmRetries = 0;
  let noVoiceReprompts = 0;
  let silenceTimer = null;
  let previewRevision = 0;
  let previewTimer = null;
  let zoom = 100;
  let externalPrefill = {};
  let externalPhotoDataUrl = '';
  const localizedPrompts = new Map();

  function matchExternalPrefillValue(field, prefill) {
    if (!prefill || !field) return '';
    const direct = prefill[field.id];
    if (direct && String(direct).trim()) return String(direct).trim();
    const label = String(field.label || '').toLowerCase();
    const aliasGroups = [
      [/name|applicant|farmer|holder/, ['name', 'full_name', 'holder']],
      [/father|husband|guardian|spouse/, ['guardian', 'father_spouse_name']],
      [/birth|dob/, ['dob']],
      [/gender|sex/, ['gender']],
      [/aadhaar/, ['aadhaar', 'aadhaar_number']],
      [/pan/, ['pan', 'pan_number']],
      [/mobile|phone/, ['mobile', 'mobile_number']],
      [/address|locality|street|house/, ['address', 'street_locality', 'house_building']],
      [/village|panchayat/, ['village', 'street_locality']],
      [/taluk|tehsil|block/, ['tehsil', 'taluk', 'block']],
      [/district/, ['district']],
      [/pin/, ['pin', 'pin_code']],
      [/category|caste/, ['category', 'social_category', 'caste_category']],
      [/ifsc/, ['ifsc', 'ifsc_code']],
      [/account/, ['account', 'bank_account_number', 'bank_account']],
    ];
    for (const [re, keys] of aliasGroups) {
      if (!re.test(label) && !re.test(String(field.id || '').toLowerCase())) continue;
      for (const k of keys) {
        if (prefill[k] && String(prefill[k]).trim()) return String(prefill[k]).trim();
      }
    }
    return '';
  }

  function applyExternalPrefillToFields() {
    if (!fields.length || !externalPrefill || !Object.keys(externalPrefill).length) return;
    for (const f of fields) {
      if (String(values[f.id] || '').trim()) continue;
      const val = matchExternalPrefillValue(f, externalPrefill);
      if (val) values[f.id] = val;
    }
  }

  const effectiveKey = () => getGeminiApiKey(sessionApiKey);

  function stopLoop(nextPhase = 'paused', { notifyOff = true } = {}) {
    loopToken++;
    clearTimeout(silenceTimer);
    noVoiceReprompts = 0;
    confirmRetries = 0;
    if (notifyOff) voice.stop();
    phase = nextPhase;
  }

  async function askLanguageAloud(existingToken) {
    if (!active) return;
    const token = existingToken ?? ++loopToken;
    if (existingToken == null) noVoiceReprompts = 0;
    phase = 'asking_language';
    pendingConfirm = null;
    onStatus('Asking language aloud (English or Kannada)...');
    render();
    await voice.prompt(
      [
        ['Which language would you like? Say English or Kannada.', 'en-IN'],
        ['ನಿಮಗೆ ಯಾವ ಭಾಷೆ ಬೇಕು? ಇಂಗ್ಲಿಷ್ ಅಥವಾ ಕನ್ನಡ ಎಂದು ಹೇಳಿ.', 'kn-IN'],
      ],
      'en-IN',
      answer => {
        if (!active || token !== loopToken) return;
        noVoiceReprompts = 0;
        if (/kannada|ಕನ್ನಡ|\bkn\b/i.test(answer)) {
          lang = 'kn-IN';
          void startFieldFromGesture(nextUnfilledIndex(0) >= 0 ? nextUnfilledIndex(0) : 0);
        } else if (/english|ಇಂಗ್ಲಿಷ್|\ben\b/i.test(answer)) {
          lang = 'en-IN';
          void startFieldFromGesture(nextUnfilledIndex(0) >= 0 ? nextUnfilledIndex(0) : 0);
        } else if (/hindi|हिन्दी|\bhi\b/i.test(answer)) {
          lang = 'hi-IN';
          void startFieldFromGesture(nextUnfilledIndex(0) >= 0 ? nextUnfilledIndex(0) : 0);
        } else if (/telugu|తెలుగు|\bte\b/i.test(answer)) {
          lang = 'te-IN';
          void startFieldFromGesture(nextUnfilledIndex(0) >= 0 ? nextUnfilledIndex(0) : 0);
        } else if (noVoiceReprompts < 2) {
          noVoiceReprompts++;
          void askLanguageAloud(token);
        } else {
          phase = 'paused';
          onStatus('Microphone off · Choose English or Kannada using the buttons.');
          render();
        }
      },
      { continueOnTtsFailure: true, timeoutMs: 10000, onNoSpeech: reason => handleNoSpeech(reason, token) },
    );
  }

  async function startFieldFromGesture(index) {
    voiceAutoResume = true;
    const ok = await voice.requestMicAccess({ onlyIfNeeded: true });
    if (!active) return;
    if (!ok) {
      phase = 'paused';
      render();
      return;
    }
    await runField(index);
  }

  function nextUnfilledIndex(from = 0) {
    for (let i = from; i < fields.length; i++) {
      if (!String(values[fields[i].id] || '').trim()) return i;
    }
    return fields.findIndex(f => !String(values[f.id] || '').trim());
  }

  function warmLocalizedPrompts(targetLocale) {
    if (localizedPrompts.has(targetLocale) || !fields.length) return;
    const short = String(targetLocale || 'en').split('-')[0].toLowerCase();
    if (short === 'en') {
      localizedPrompts.set(targetLocale, Object.fromEntries(fields.map(f => [f.id, f.prompt])));
      return;
    }
    if (localizedPrompts.has(`__promise:${targetLocale}`)) return;
    const promise = translatePrompts(fields, targetLocale, { apiKey: effectiveKey() })
      .then(translated => {
        localizedPrompts.set(targetLocale, translated);
        return translated;
      })
      .catch(() => null);
    localizedPrompts.set(`__promise:${targetLocale}`, promise);
  }

  async function ensureLocalizedPrompts(targetLocale) {
    if (localizedPrompts.has(targetLocale) || !fields.length) return;
    const short = String(targetLocale || 'en').split('-')[0].toLowerCase();
    if (short === 'en') {
      localizedPrompts.set(targetLocale, Object.fromEntries(fields.map(f => [f.id, f.prompt])));
      return;
    }
    warmLocalizedPrompts(targetLocale);
    const inFlight = localizedPrompts.get(`__promise:${targetLocale}`);
    if (inFlight) {
      await Promise.race([inFlight, new Promise(resolve => setTimeout(resolve, 3000))]);
    }
  }

  function schedulePreview(immediate = false) {
    clearTimeout(previewTimer);
    if (immediate) {
      void updatePaperPreview();
      return;
    }
    previewTimer = setTimeout(() => { void updatePaperPreview(); }, 220);
  }

  async function updatePaperPreview() {
    if (!active || !pdf) return;
    paperHost.hidden = false;
    const token = ++previewRevision;
    try {
      const hasValues = Boolean(externalPhotoDataUrl) || Object.values(values).some(v => String(v || '').trim());
      const bytes = hasValues && fields.length
        ? await stampDynamicPdf(pdf.bytes, fields, values, externalPhotoDataUrl)
        : pdf.bytes;
      if (!active || token !== previewRevision) return;
      const canvases = await renderAllPdfPages(bytes);
      if (!active || token !== previewRevision) return;
      renderPaperDOM(canvases);
    } catch {
      // Keep previous preview if rendering fails mid-edit
    }
  }

  function renderPaperDOM(canvases) {
    let viewport = paperHost.querySelector('.paper-scroll');
    let tools = paperHost.querySelector('.zoom-tools');
    if (!viewport || !tools) {
      paperHost.replaceChildren();
      tools = make('div', '', 'zoom-tools');
      for (const [label, delta] of [['−', -25], ['Fit width', 0], ['+', 25]]) {
        tools.append(button(label, () => {
          zoom = delta ? Math.max(75, Math.min(225, zoom + delta)) : 100;
          const sheets = paperHost.querySelector('.paper-sheets');
          if (sheets) sheets.style.width = `${zoom}%`;
          tools.dataset.zoom = `${zoom}%`;
        }));
      }
      tools.dataset.zoom = `${zoom}%`;
      viewport = make('div', '', 'paper-scroll');
      const sheets = make('div', '', 'paper-sheets');
      sheets.style.width = `${zoom}%`;
      viewport.append(sheets);
      paperHost.append(tools, viewport);
    }

    const sheets = viewport.querySelector('.paper-sheets');
    sheets.replaceChildren(...canvases.map((canvas, pageIdx) => {
      const sheet = make('div', '', 'paper-sheet');
      sheet.append(canvas);
      const pageNum = pageIdx + 1;
      fields.forEach((field, idx) => {
        if (field.page !== pageNum || !Array.isArray(field.box_2d)) return;
        const [ymin, xmin, ymax, xmax] = field.box_2d;
        const boxBtn = make('button', '', 'blank dynamic-blank');
        boxBtn.type = 'button';
        if (idx === activeIndex) boxBtn.classList.add('selected');
        boxBtn.dataset.field = field.id;
        boxBtn.title = `${field.label}${values[field.id] ? `: ${values[field.id]}` : ''}`;
        boxBtn.setAttribute('aria-label', `Edit ${field.label}`);
        Object.assign(boxBtn.style, {
          left: `${xmin / 10}%`,
          top: `${ymin / 10}%`,
          width: `${Math.max(3, (xmax - xmin) / 10)}%`,
          height: `${Math.max(1.6, (ymax - ymin) / 10)}%`,
        });
        boxBtn.onclick = () => {
          stopLoop('paused');
          activeIndex = idx;
          pendingConfirm = null;
          render();
          const input = host.querySelector(`[data-field-input="${CSS.escape(field.id)}"]`);
          input?.focus();
          input?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        };
        sheet.append(boxBtn);
      });
      return sheet;
    }));
  }

  function highlightActiveOverlay() {
    paperHost.querySelectorAll('.dynamic-blank').forEach(node => {
      const current = fields[activeIndex];
      const isSelected = current && node.dataset.field === current.id;
      node.classList.toggle('selected', Boolean(isSelected));
      if (isSelected) node.scrollIntoView({ block: 'center', behavior: 'smooth' });
    });
  }

  function handleNoSpeech(reason, token) {
    if (!active || token !== loopToken) return;
    if (reason === 'timeout' || reason === 'no-speech' || reason === 'empty') {
      if (noVoiceReprompts < 2) {
        noVoiceReprompts++;
        if (phase === 'asking_language') {
          onStatus('No voice for 10s · repeating language prompt...');
          void askLanguageAloud(token);
        } else if (pendingConfirm) {
          onStatus(`No voice for 10s · repeating confirmation (${noVoiceReprompts}/2)...`);
          void askConfirmation(fields[activeIndex], pendingConfirm.englishValue, token, pendingConfirm.warning, { isReprompt: true });
        } else {
          onStatus(`No voice for 10s · repeating question (${noVoiceReprompts}/2)...`);
          void askCurrentQuestion(token);
        }
        return;
      }
      phase = 'paused';
      onStatus(pendingConfirm
        ? 'Waiting for confirmation · Click Yes / No above or Retry.'
        : 'Microphone off · No voice detected after repeats. Click Start / Resume or type directly.');
      render();
      return;
    }
    phase = 'paused';
    if (reason === 'unsupported') {
      onStatus(`Error · microphone off · ${lang} speech recognition requires Chrome/Edge or VITE_GEMINI_API_KEY.`);
    }
    render();
  }

  async function handleAnswerTranscript(transcript, token) {
    if (!active || token !== loopToken) return;
    noVoiceReprompts = 0;
    clearTimeout(silenceTimer);
    const field = fields[activeIndex];
    if (!field) return;

    const nav = command(transcript, false);
    if (nav === 'pause') {
      stopLoop('paused');
      render();
      return;
    }
    if (nav === 'skip') {
      void runField(activeIndex + 1);
      return;
    }
    if (nav === 'back') {
      void runField(Math.max(0, activeIndex - 1));
      return;
    }
    if (nav === 'repeat') {
      void runField(activeIndex);
      return;
    }

    phase = 'translating';
    interimTranscript = '';
    pendingConfirm = { fieldId: field.id, rawTranscript: transcript, englishValue: '', warning: '' };
    onStatus(`Heard: "${transcript}" · Normalizing...`);
    render();

    const fieldRule = field.datePart ? `date_${field.datePart}` : 'text';
    const norm = await normalizeAnswerWithGemini({
      spokenText: transcript,
      sourceLang: lang,
      fieldLabel: field.label,
      fieldPrompt: field.prompt,
      fieldRule,
      apiKey: effectiveKey(),
    });
    if (!active || token !== loopToken) return;

    let finalValue = norm.value;
    if (field.datePart) {
      finalValue = normalizeDatePart(finalValue, field.datePart) || finalValue;
    }

    const warning = norm.source === 'fallback'
      ? `Gemini normalization skipped (${norm.reason}) — check spelling before confirming.`
      : '';
    values[field.id] = finalValue;
    pendingConfirm = { fieldId: field.id, rawTranscript: transcript, englishValue: finalValue, warning };
    schedulePreview(true);
    await askConfirmation(field, finalValue, token, warning);
  }

  async function askConfirmation(field, english, token, warning = pendingConfirm?.warning || '', { isReprompt = false, reasonText = '' } = {}) {
    if (!active || token !== loopToken || !field) return;
    if (!isReprompt) {
      noVoiceReprompts = 0;
      confirmRetries = 0;
    }
    phase = 'speaking_confirm';
    const statusText = reasonText
      ? `Waiting for confirmation · ${reasonText} — repeating...`
      : isReprompt
        ? `Waiting for confirmation · No voice for 10s, repeating (${noVoiceReprompts}/2)...`
        : warning
          ? `Waiting for confirmation · ${warning}`
          : `Waiting for confirmation · "${english}"`;
    onStatus(statusText);
    render();

    const formatter = CONFIRM_TEXT[lang] || CONFIRM_TEXT['en-IN'];
    const spokenConfirm = formatter(english || 'blank');
    const caption = `${field.label}: "${english}" — Say Yes or No`;

    await voice.prompt(
      [[spokenConfirm, lang, caption]],
      lang,
      reply => { void handleConfirmTranscript(reply, token); },
      { continueOnTtsFailure: true, confirming: true, timeoutMs: 10000, onNoSpeech: reason => handleNoSpeech(reason, token) },
    );
    if (active && token === loopToken && phase === 'speaking_confirm') {
      phase = 'listening_confirm';
      render();
    }
  }

  async function handleConfirmTranscript(reply, token) {
    if (!active || token !== loopToken) return;
    noVoiceReprompts = 0;
    clearTimeout(silenceTimer);
    const field = fields[activeIndex];
    if (!field) return;

    const action = command(reply, true);
    if (action === 'confirm') {
      confirmCurrentField();
      return;
    }
    if (action === 'correct') {
      retryCurrentField();
      return;
    }
    if (action === 'pause') {
      stopLoop('paused');
      render();
      return;
    }
    if (action === 'skip') {
      void runField(activeIndex + 1);
      return;
    }
    if (action === 'repeat') {
      const value = pendingConfirm?.englishValue ?? values[field.id] ?? '';
      await askConfirmation(field, value, token);
      return;
    }

    if (confirmRetries < 1) {
      confirmRetries++;
      const value = pendingConfirm?.englishValue ?? values[field.id] ?? '';
      await askConfirmation(field, value, token, pendingConfirm?.warning || '', {
        isReprompt: true,
        reasonText: 'Did not hear Yes or No',
      });
      return;
    }

    phase = 'paused';
    onStatus('Waiting for confirmation · Click Yes / No above or Retry.');
    render();
  }

  function confirmCurrentField() {
    const field = fields[activeIndex];
    if (!field) return;
    const confirmedValue = values[field.id] || '';
    onStatus(`Confirmed: "${field.label}: ${confirmedValue}"`);
    confirmRetries = 0;
    noVoiceReprompts = 0;
    pendingConfirm = null;
    const nextIdx = nextUnfilledIndex(activeIndex + 1);
    if (nextIdx >= 0 && nextIdx !== activeIndex) {
      stopLoop('idle', { notifyOff: false });
      void runField(nextIdx);
    } else if (activeIndex + 1 < fields.length) {
      stopLoop('idle', { notifyOff: false });
      void runField(activeIndex + 1);
    } else {
      stopLoop('complete', { notifyOff: false });
      onStatus('All fields confirmed · Ready to download filled PDF');
      render();
      void voice.prompt(
        [['All fields are complete. Please review and download your filled PDF.', 'en-IN']],
        null,
        () => {},
        { continueOnTtsFailure: true },
      );
    }
  }

  function retryCurrentField() {
    const field = fields[activeIndex];
    if (!field) return;
    confirmRetries = 0;
    values[field.id] = '';
    pendingConfirm = null;
    schedulePreview(true);
    void runField(activeIndex);
  }

  function localizedFallbackPrompt(field) {
    const short = String(lang || 'en').split('-')[0].toLowerCase();
    if (short === 'kn') {
      if (field.datePart === 'day') return `${field.label.replace(/\s*-?\s*Day.*/i, '')} ದಿನ ಹೇಳಿ.`;
      if (field.datePart === 'month') return `${field.label.replace(/\s*-?\s*Month.*/i, '')} ತಿಂಗಳು ಹೇಳಿ.`;
      if (field.datePart === 'year') return `${field.label.replace(/\s*-?\s*Year.*/i, '')} ವರ್ಷ ಹೇಳಿ.`;
      return `${field.label} ಹೇಳಿ.`;
    }
    return concisePrompt(field.prompt) || field.label;
  }

  async function askCurrentQuestion(token) {
    if (!active || token !== loopToken) return;
    const field = fields[activeIndex];
    if (!field) return;
    const rawPrompt = localizedPrompts.get(lang)?.[field.id];
    const spokenPrompt = rawPrompt ? concisePrompt(rawPrompt) : localizedFallbackPrompt(field);
    phase = 'speaking_prompt';
    await voice.prompt(
      [[spokenPrompt, lang, `${field.label}: ${spokenPrompt}`]],
      lang,
      transcript => { void handleAnswerTranscript(transcript, token); },
      { continueOnTtsFailure: true, timeoutMs: 10000, onNoSpeech: reason => handleNoSpeech(reason, token) },
    );
    if (active && token === loopToken && phase === 'speaking_prompt') {
      phase = 'listening_answer';
      render();
    }
  }

  async function runField(index) {
    if (!active || !fields.length) return;
    if (index >= fields.length || index < 0) {
      const next = nextUnfilledIndex(0);
      if (next < 0) {
        stopLoop('complete');
        render();
        return;
      }
      index = next;
    }
    const token = ++loopToken;
    confirmRetries = 0;
    noVoiceReprompts = 0;
    interimTranscript = '';
    clearTimeout(silenceTimer);
    activeIndex = index;
    pendingConfirm = null;
    phase = 'speaking_prompt';
    onStatus(lang.startsWith('kn') ? 'Preparing Kannada question...' : 'Starting voice · speaking question...');
    render();
    highlightActiveOverlay();

    await ensureLocalizedPrompts(lang);
    if (!active || token !== loopToken) return;
    await askCurrentQuestion(token);
  }

  async function scanCurrentPdf() {
    if (!pdf) return;
    stopLoop('scanning');
    scanError = '';
    modelUsed = '';
    fields = [];
    values = {};
    localizedPrompts.clear();
    render();

    try {
      const result = await scanPdfWithGemini(pdf.pageImages, {
        apiKey: effectiveKey(),
        onStatus: msg => {
          onStatus(msg);
          const badge = host.querySelector('[data-scan-status]');
          if (badge) badge.textContent = msg;
        },
      });
      if (!active) return;
      fields = result.fields;
      applyExternalPrefillToFields();
      modelUsed = result.model;
      const firstUnfilled = nextUnfilledIndex(0);
      activeIndex = firstUnfilled >= 0 ? firstUnfilled : 0;
      pendingConfirm = null;
      noVoiceReprompts = 0;
      phase = 'paused';
      onStatus(`Extracted ${fields.length} citizen fields (${modelUsed}) · asking language aloud...`);
      render();
      schedulePreview(true);
      warmLocalizedPrompts('kn-IN');
      if (voiceAutoResume && fields.length) {
        await startFieldFromGesture(0);
      } else if (fields.length) {
        void askLanguageAloud();
      }
    } catch (error) {
      if (!active) return;
      scanError = error.message || 'Failed to scan PDF with Gemini.';
      phase = 'idle';
      onStatus('Microphone off · PDF scan needs attention');
      render();
      schedulePreview(true);
    }
  }

  function addManualField() {
    const num = fields.length + 1;
    fields.push({
      id: `custom_field_${num}`,
      label: `Field ${num}`,
      prompt: `Please enter value for field ${num}.`,
      page: 1,
      box_2d: [120 + ((num - 1) % 10) * 60, 120, 155 + ((num - 1) % 10) * 60, 520],
    });
    activeIndex = fields.length - 1;
    render();
    schedulePreview(true);
  }

  function render() {
    if (!active) return;
    host.replaceChildren();
    if (!pdf) return;

    const header = make('div', '', 'dynamic-header');
    const titleWrap = make('div');
    titleWrap.append(
      make('p', 'Dynamic PDF + Hands-Free Voice Form', 'eyebrow'),
      make('h3', `${pdf.name} (${pdf.numPages} ${pdf.numPages === 1 ? 'page' : 'pages'})`),
    );
    const metaParts = [];
    if (modelUsed) metaParts.push(`Scanned with ${modelUsed}`);
    if (fields.length) metaParts.push(`${Object.values(values).filter(v => String(v || '').trim()).length} / ${fields.length} filled`);
    if (metaParts.length) titleWrap.append(make('p', metaParts.join(' · '), 'small'));
    header.append(titleWrap);

    const headerActions = make('div', '', 'buttons');
    headerActions.append(button('Rescan with Gemini', () => { void scanCurrentPdf(); }, 'quiet'));
    if (pdf.isCalibratedTemplate && onUseCalibrated) {
      headerActions.append(button('Switch to offline PM-KISAN template', () => {
        stopLoop('idle');
        onUseCalibrated();
      }, 'quiet'));
    }
    header.append(headerActions);
    host.append(header);

    // Missing / session API key notice or scan error fallback
    if (!effectiveKey() || scanError) {
      const box = make('div', '', 'notice api-notice');
      box.append(make('p', scanError || missingApiKeyMessage()));
      const keyRow = make('div', '', 'api-key-row');
      const keyInput = make('input');
      keyInput.type = 'password';
      keyInput.placeholder = 'Optional session Gemini API key';
      keyInput.value = sessionApiKey;
      keyInput.setAttribute('aria-label', 'Session Gemini API key');
      keyInput.oninput = () => {
        sessionApiKey = keyInput.value.trim();
        setSessionGeminiApiKey(sessionApiKey);
      };
      keyRow.append(
        keyInput,
        button('Save key & Scan PDF', () => {
          sessionApiKey = keyInput.value.trim();
          setSessionGeminiApiKey(sessionApiKey);
          void scanCurrentPdf();
        }, 'secondary'),
      );
      if (!fields.length) {
        keyRow.append(button('Add manual field instead', addManualField, 'quiet'));
      }
      box.append(keyRow);
      host.append(box);
    }

    if (phase === 'scanning') {
      const statusP = make('p', 'Rendering PDF pages and scanning citizen fields with Gemini…', 'notice');
      statusP.dataset.scanStatus = '';
      host.append(statusP);
      return;
    }

    // Voice language selector + hands-free loop controls
    const voiceBar = make('div', '', 'dynamic-voice-bar');
    voiceBar.append(make('p', 'Voice language (hands-free auto mic on/off · translates spoken answers to English):', 'small'));
    const langBtns = make('div', '', 'buttons');
    for (const item of VOICE_LANGUAGES) {
      const btn = button(item.label, () => {
        lang = item.locale;
        const startAt = nextUnfilledIndex(activeIndex);
        void startFieldFromGesture(startAt >= 0 ? startAt : 0);
      }, lang === item.locale ? 'primary' : 'secondary');
      btn.dataset.voiceLang = item.locale;
      langBtns.append(btn);
    }
    voiceBar.append(langBtns);

    const loopControls = make('div', '', 'buttons');
    const isRunning = ['asking_language', 'speaking_prompt', 'listening_answer', 'translating', 'speaking_confirm', 'listening_confirm'].includes(phase);
    loopControls.append(
      button(isRunning ? 'Pause voice loop' : 'Start / Resume hands-free voice', () => {
        if (isRunning) {
          voiceAutoResume = false;
          stopLoop('paused');
          render();
        } else {
          const idx = nextUnfilledIndex(activeIndex);
          void startFieldFromGesture(idx >= 0 ? idx : activeIndex);
        }
      }, 'primary'),
      button('Ask language aloud', () => { void askLanguageAloud(); }, 'quiet'),
      button('Repeat field', () => { void startFieldFromGesture(activeIndex); }, 'quiet'),
      button('Previous', () => { void startFieldFromGesture(Math.max(0, activeIndex - 1)); }, 'quiet'),
      button('Skip', () => { void startFieldFromGesture(activeIndex + 1); }, 'quiet'),
      button('Test & Enable Mic', () => { void voice.setup(lang); }, 'quiet'),
    );
    voiceBar.append(loopControls);
    host.append(voiceBar);

    // Confirmation bar (both Voice Yes/No and Button Yes/No)
    if (pendingConfirm && phase === 'translating') {
      const targetField = fields.find(f => f.id === pendingConfirm.fieldId);
      const translatingBox = make('div', '', 'notice');
      translatingBox.append(
        make('strong', `Heard: "${pendingConfirm.rawTranscript}" — Normalizing "${targetField?.label || pendingConfirm.fieldId}"…`),
        make('p', `Cleaning & spelling to English via Gemini…`, 'small'),
      );
      host.append(translatingBox);
    } else if (pendingConfirm) {
      const targetField = fields.find(f => f.id === pendingConfirm.fieldId);
      const confirmBox = make('div', '', 'confirm-card');
      confirmBox.append(
        make('strong', `Confirm "${targetField?.label || pendingConfirm.fieldId}"`),
        make('p', `Spoken (${lang}): "${pendingConfirm.rawTranscript}"`, 'small'),
        make('p', `Clean English: "${pendingConfirm.englishValue}"`, 'transcript'),
      );
      if (pendingConfirm.warning) {
        confirmBox.append(make('p', pendingConfirm.warning, 'notice'));
      }
      const confirmBtns = make('div', '', 'buttons');
      const yesBtn = button('Yes · Confirm & Next', confirmCurrentField, 'primary');
      yesBtn.dataset.confirmYes = '';
      const noBtn = button('No · Retry Voice', retryCurrentField, 'secondary');
      noBtn.dataset.confirmNo = '';
      confirmBtns.append(yesBtn, noBtn);
      confirmBox.append(confirmBtns);
      host.append(confirmBox);
    }

    // Editable extracted fields list
    const list = make('div', '', 'dynamic-fields');
    if (!fields.length) {
      list.append(make('p', 'No fields extracted yet. Scan with Gemini or add a field manually.', 'muted'));
    }
    fields.forEach((field, idx) => {
      const card = make('div', '', 'dynamic-field' + (idx === activeIndex ? ' active' : ''));
      const top = make('div', '', 'dynamic-field-head');
      const labelEl = make('label', `${idx + 1}. ${field.label}`);
      labelEl.htmlFor = `dyn-input-${field.id}`;
      top.append(labelEl, make('span', `Page ${field.page}`, 'small badge'));
      card.append(top);
      card.append(make('p', field.prompt, 'small muted'));

      const row = make('div', '', 'dynamic-field-row');
      const input = make('input');
      input.type = 'text';
      input.id = `dyn-input-${field.id}`;
      input.dataset.fieldInput = field.id;
      input.value = values[field.id] || '';
      input.placeholder = idx === activeIndex && interimTranscript
        ? `Hearing: "${interimTranscript}"`
        : 'Speak or type English value';
      input.onfocus = () => {
        activeIndex = idx;
        highlightActiveOverlay();
      };
      input.oninput = () => {
        values[field.id] = input.value;
        if (pendingConfirm && pendingConfirm.fieldId === field.id) {
          pendingConfirm.englishValue = input.value;
        }
        const dlBtn = host.querySelector('[data-download-filled]');
        if (dlBtn) {
          dlBtn.disabled = !pdf || !Object.values(values).some(v => String(v || '').trim());
        }
        schedulePreview(false);
      };
      row.append(
        input,
        button('Mic', () => {
          pendingConfirm = null;
          void startFieldFromGesture(idx);
        }, 'secondary'),
      );
      card.append(row);
      list.append(card);
    });
    host.append(list);

    // Export / Download Filled PDF (<filename>_Filled.pdf)
    const exportBar = make('div', '', 'dynamic-export');
    const outName = filledPdfFilename(pdf.name);
    const hasFilledValues = Object.values(values).some(v => String(v || '').trim());
    const feedback = make('p', '', 'error');
    const downloadBtn = button('Download Filled PDF', async () => {
      feedback.textContent = '';
      downloadBtn.disabled = true;
      try {
        const bytes = await stampDynamicPdf(pdf.bytes, fields, values, externalPhotoDataUrl);
        if (!active) return;
        onDownload(bytes, outName);
      } catch (error) {
        feedback.textContent = error.message || 'Could not generate filled PDF.';
      } finally {
        downloadBtn.disabled = !pdf || !Object.values(values).some(v => String(v || '').trim());
      }
    }, 'primary');
    downloadBtn.dataset.downloadFilled = '';
    downloadBtn.disabled = !pdf || !hasFilledValues;
    exportBar.append(
      downloadBtn,
      make('span', hasFilledValues ? `Saves as ${outName}` : `Fill at least one field to download ${outName}`, 'small muted'),
      feedback,
    );
    host.append(exportBar);
  }

  return {
    setExternalPrefill(prefillMap = {}, photoUrl = '') {
      externalPrefill = prefillMap || {};
      if (photoUrl) externalPhotoDataUrl = photoUrl;
      if (fields.length) {
        applyExternalPrefillToFields();
        const firstUnfilled = nextUnfilledIndex(0);
        if (firstUnfilled >= 0) activeIndex = firstUnfilled;
        render();
        schedulePreview(true);
      }
    },
    setInterim(text) {
      if (!active) return;
      interimTranscript = String(text || '').trim();
      const field = fields[activeIndex];
      if (!field) return;
      const input = host.querySelector(`[data-field-input="${CSS.escape(field.id)}"]`);
      if (input && !input.value) {
        input.placeholder = interimTranscript ? `Hearing: "${interimTranscript}"` : 'Speak or type English value';
      }
    },
    async loadPdf(loadedPdf, { autoScan = true } = {}) {
      stopLoop('idle');
      clearTimeout(previewTimer);
      previewRevision++;
      pdf = loadedPdf;
      fields = [];
      values = {};
      activeIndex = 0;
      pendingConfirm = null;
      interimTranscript = '';
      modelUsed = '';
      scanError = '';
      localizedPrompts.clear();
      paperHost.replaceChildren();
      schedulePreview(true);
      if (autoScan) {
        await scanCurrentPdf();
      } else {
        render();
      }
    },
    reset() {
      voiceAutoResume = false;
      clearTimeout(previewTimer);
      previewRevision++;
      stopLoop('idle', { notifyOff: false });
      pdf = null;
      fields = [];
      values = {};
      activeIndex = 0;
      pendingConfirm = null;
      interimTranscript = '';
      modelUsed = '';
      scanError = '';
      localizedPrompts.clear();
      host.replaceChildren();
      paperHost.replaceChildren();
    },
    dispose() {
      active = false;
      clearTimeout(previewTimer);
      stopLoop('idle');
      host.replaceChildren();
    },
  };
}
