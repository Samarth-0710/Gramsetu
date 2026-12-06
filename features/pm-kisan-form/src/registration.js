import { loadAnyPdf, loadSampleFormFile, scanId } from './documents.js';
import { candidateGroups, applyCandidate, reviewedData } from './mapping.js';
import { questions, isSensitive, mask } from './schema.js';
import { choiceLabel, normalize, validate, missingFields, printErrors } from './validation.js';
import { createVoice, concisePrompt, LOCALES } from './voice.js';
import { createPaper } from './paper.js';
import { command, readback } from './commands.js';
import { exportFilledPdf, filledPdfFilename, isFixedTemplate, stampCalibratedPdf } from './pdf.js';
import { createDynamicFlow } from './dynamicFlow.js';
import { getGeminiApiKey, missingApiKeyMessage, normalizeAnswerWithGemini, normalizeDatePart, setSessionGeminiApiKey } from './gemini.js';

const slots = { form: 'Registration PDF', aadhaarFront: 'Aadhaar front', aadhaarBack: 'Aadhaar back',
  voterFront: 'Voter ID front', voterBack: 'Voter ID back' };
const make = (tag, text, className) => {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
};
const button = (text, action, className) => {
  const node = make('button', text, className);
  node.type = 'button';
  node.onclick = action;
  return node;
};
const live = className => {
  const node = make('p', '', className);
  node.setAttribute('role', 'status');
  return node;
};
function download(bytes, type, filename) {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const link = make('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export function mountRegistration(root, { onReviewed } = {}) {
  let template;
  let lastLoadedPdf;
  let formStatusNode;
  let mode = 'calibrated';
  let values = {};
  let photoDataUrl = '';
  let lang = 'en';
  let current;
  let paused = true;
  let reviewing = false;
  let recognized = '';
  let draft = '';
  let normalizationNotice = '';
  let typing=false;
  let silenceRetries = 0;
  let confirmRetries = 0;
  let noVoiceReprompts = 0;
  let dateStep = null;
  let dateParts = { day: '', month: '', year: '' };
  let silenceTimer;
  const history=[];
  let reveal = false;
  let attested = false;
  const locked = new Set();
  const skipped = new Set();
  const deferred = new Set();
  const documents = new Map();
  const urls = new Map();
  const refreshes = new Map();
  const busy = new Set();
  let active = true;

  root.innerHTML = `
    <header class="site"><div class="brand"><span class="mark" aria-hidden="true">G</span> GramSetu</div><span class="local">● Local workspace</span></header>
    <main>
      <section class="hero"><p class="eyebrow">PM-KISAN</p><h1>Farmer registration</h1><p>Review details from your ID documents, answer the remaining questions, and download a completed form.</p></section>
      <div class="grid">
        <details class="document-tools" open><summary>Documents and OCR review</summary><div class="stack">
          <section class="panel"><h2>Documents</h2><p>Select any PDF form from your device/Downloads or load the sample registration form. ID uploads are optional if you enter details yourself.</p><div data-ui="uploads"></div></section>
          <section class="panel"><h2>Document suggestions</h2><p>Compare each suggestion with its source. Choose or correct the value you want to use.</p><div data-ui="candidates"></div></section>
        </div></details>
        <div class="stack">
          <section class="panel workspace"><h2>Guided application</h2><p data-ui="mode-subtitle">Choose a language / ಭಾಷೆಯನ್ನು ಆಯ್ಕೆಮಾಡಿ</p>
            <div data-ui="languages" class="buttons"></div><p data-ui="mic" class="mic" role="status">Microphone off</p>
            <div data-ui="progress"></div><div data-ui="paper" hidden></div><div data-ui="dynamic-paper" hidden></div><div data-ui="caption" class="speech-caption" hidden></div><div data-ui="wizard"></div><div data-ui="guided-download"></div><div data-ui="dynamic" hidden></div>
          </section>
          <section class="panel"><h2>Finish in person</h2><p>Attach the self-attested photograph, sign or add a thumb impression, and leave the receipt and field verification for the receiving office.</p><div data-ui="reset"></div></section>
        </div>
      </div>
    </main>`;
  const ui = name => root.querySelector(`[data-ui="${name}"]`);
  const setMicStatus = status => {
    if (!active) return;
    const node = ui('mic');
    node.textContent = status;
    node.className = 'mic';
    if (/microphone on/i.test(status)) node.classList.add('listening');
    else if (/^Error|denied|blocked|unsupported|unavailable/i.test(status)) node.classList.add('error');
    else if (/^(Processing|Heard:|Recording & transcribing)/i.test(status)) node.classList.add('processing');
    else if (/^Waiting for confirmation/i.test(status)) node.classList.add('confirming');
    else if (/^(Speaking|Starting voice)/i.test(status)) node.classList.add('speaking');
  };
  const paper=createPaper(ui('paper'),f=>{edit(f);paused=false;ask();});
  const voice = createVoice(setMicStatus, text => {
    if (!active) return;
    if (mode === 'dynamic') {
      dynamicFlow.setInterim(text);
      return;
    }
    if (current && !recognized && !reviewing) {
      const caption = ui('caption');
      caption.textContent = `Hearing: "${text}"`;
      caption.lang = lang;
      caption.hidden = !text;
    }
  }, (text,language)=>{
    const caption=ui('caption');
    caption.textContent=text;
    caption.lang=language;
    caption.hidden=!text;
  });
  function setMode(nextMode) {
    mode = nextMode;
    const isDynamic = mode === 'dynamic';
    ui('languages').hidden = isDynamic;
    ui('progress').hidden = isDynamic;
    ui('wizard').hidden = isDynamic;
    ui('guided-download').hidden = isDynamic;
    ui('paper').hidden = isDynamic || !template;
    ui('dynamic').hidden = !isDynamic;
    ui('dynamic-paper').hidden = !isDynamic;
    ui('mode-subtitle').textContent = isDynamic
      ? 'Speak in Telugu, Kannada, Hindi, or English — spoken answers are translated to clean English and stamped onto your PDF.'
      : 'Choose a language / ಭಾಷೆಯನ್ನು ಆಯ್ಕೆಮಾಡಿ';
    renderGuidedDownload();
  }
  const dynamicFlow = createDynamicFlow({
    host: ui('dynamic'),
    paperHost: ui('dynamic-paper'),
    voice,
    onStatus: setMicStatus,
    onDownload: (bytes, filename) => download(bytes, 'application/pdf', filename),
    onUseCalibrated: () => {
      if (!lastLoadedPdf?.isCalibratedTemplate) return;
      template = lastLoadedPdf.bytes;
      setMode('calibrated');
      renderWizard();
    },
  });
  const onVisibility = () => {
    if (!document.hidden) return;
    paused = true;
    voice.stop();
    if (mode === 'calibrated') renderWizard();
  };
  document.addEventListener('visibilitychange', onVisibility);

  function applyExternalPrefill(prefill = {}) {
    if (!prefill || typeof prefill !== 'object') return;
    const raw = prefill.rawValues || {};
    const mapped = prefill.values || {};
    const merged = { ...raw, ...mapped };
    dynamicFlow.setExternalPrefill(merged, prefill.photoDataUrl || '');

    let updatedAny = false;
    if (prefill.photoDataUrl && prefill.photoDataUrl !== photoDataUrl) {
      photoDataUrl = prefill.photoDataUrl;
      updatedAny = true;
    }

    if (prefill.lang) {
      lang = String(prefill.lang).startsWith('kn') ? 'kn' : 'en';
    }

    const fieldAliases = {
      name: merged.name || merged.full_name,
      guardian: merged.guardian || merged.father_spouse_name,
      dob: merged.dob,
      gender: merged.gender,
      aadhaar: merged.aadhaar || merged.aadhaar_number,
      mobile: merged.mobile || merged.mobile_number,
      address: merged.address || [merged.house_building, merged.street_locality].filter(Boolean).join(', '),
      village: merged.village || merged.street_locality,
      tehsil: merged.tehsil || merged.taluk,
      block: merged.block || merged.taluk,
      district: merged.district,
      pin: merged.pin || merged.pin_code,
      category: merged.category || (/obc|cat/i.test(merged.social_category || merged.caste_category || '') ? 'OBC' : merged.social_category || merged.caste_category),
      branch: merged.branch,
      holder: merged.holder || merged.full_name || merged.name,
      ifsc: merged.ifsc || merged.ifsc_code,
      account: merged.account || merged.bank_account_number || merged.bank_account,
      salutation: merged.salutation,
      relationship: merged.relationship,
    };

    const allDefs = questions(values);
    for (const [id, rawVal] of Object.entries(fieldAliases)) {
      if (!rawVal || !String(rawVal).trim()) continue;
      if (String(values[id] || '').trim()) continue; // never overwrite existing filled values
      const fieldDef = allDefs.find(f => f.id === id);
      if (!fieldDef) continue;
      const norm = normalize(fieldDef, String(rawVal).trim());
      if (!validate(fieldDef, norm, values)) {
        values = { ...values, [id]: norm };
        locked.add(id);
        skipped.delete(id);
        deferred.delete(id);
        updatedAny = true;
      }
    }
    if (values.account && !values.accountAgain) {
      values = { ...values, accountAgain: values.account };
      locked.add('accountAgain');
      updatedAny = true;
    }
    if (updatedAny || prefill.lang) {
      attested = false;
      renderCandidates();
      renderWizard();
    }
    if (!template && !lastLoadedPdf && mode === 'calibrated') {
      void autoLoadDefaultKisanPdf();
    }
  }

  const onExternalPrefillMsg = event => {
    if (event.origin !== window.location.origin) return;
    if (event.data?.type === 'gramsetu:prefill') {
      applyExternalPrefill(event.data);
    }
  };
  window.addEventListener('message', onExternalPrefillMsg);
  const groups = () => candidateGroups([...documents.values()].flat());
  const conflicts = () => new Set(groups().filter(g => g.conflict && !locked.has(g.id) && g.id !== 'age').map(g => g.id));
  const pending = () => missingFields(values, skipped, conflicts());
  const label = field => field[lang];

  function setPreview(slot, blob, target) {
    if (urls.has(slot)) URL.revokeObjectURL(urls.get(slot));
    const url = URL.createObjectURL(blob);
    urls.set(slot, url);
    const img = make('img');
    img.src = url;
    img.alt = `${slots[slot]} preview`;
    img.hidden = slot !== 'form';
    img.onerror = () => { img.replaceWith(make('p', 'Preview could not be decoded.')); };
    target.replaceChildren(img);
    if (slot !== 'form') {
      const toggle = button('Show ID preview', () => {
        img.hidden = !img.hidden;
        toggle.textContent = img.hidden ? 'Show ID preview' : 'Hide ID preview';
      }, 'quiet');
      target.prepend(toggle);
    }
  }
  for (const [slot, name] of Object.entries(slots)) {
    const box = make('div', '', 'upload');
    const title = make('label', name);
    const input = make('input');
    input.type = 'file';
    input.accept = slot === 'form' ? '.pdf' : '.pdf,.png,.jpg,.jpeg,.webp,.bmp';
    input.id = `upload-${slot}`;
    title.htmlFor = input.id;
    const status = live('small');
    if (slot === 'form') formStatusNode = status;
    const preview = make('div', '', 'preview');
    const dynamicToggleWrap = slot === 'form' ? make('div', '', 'buttons') : null;
    const resetFile = () => {
      if (urls.has(slot)) URL.revokeObjectURL(urls.get(slot));
      urls.delete(slot);
      documents.delete(slot);
      if (slot === 'form') {
        template = undefined;
        lastLoadedPdf = undefined;
        dynamicToggleWrap?.replaceChildren();
      }
      preview.replaceChildren();
      status.textContent = '';
    };
    refreshes.set(slot, resetFile);
    async function handleFormFile(file, { forceDynamic = false } = {}) {
      const previousMode = mode;
      clearTimeout(silenceTimer);
      noVoiceReprompts = 0;
      silenceRetries = 0;
      confirmRetries = 0;
      voice.stop();
      resetFile();
      attested = false;
      busy.add(slot);
      input.disabled = true;
      status.textContent = 'Reading locally';
      renderCandidates();
      renderWizard();
      try {
        const loaded = await loadAnyPdf(file);
        if (!active) return;
        lastLoadedPdf = loaded;
        setPreview(slot, loaded.preview, preview);
        root.querySelector('.document-tools').open = false;

        if (loaded.isCalibratedTemplate && !forceDynamic) {
          dynamicFlow.reset();
          template = loaded.bytes;
          if (previousMode === 'dynamic') {
            values = {};
            current = undefined;
            reviewing = false;
            paused = true;
            recognized = '';
            draft = '';
            dateParts = { day: '', month: '', year: '' };
            dateStep = null;
            locked.clear();
            skipped.clear();
            deferred.clear();
            history.length = 0;
          }
          setMode('calibrated');
          if (!current && !reviewing) ui('languages').querySelector('[data-language-prompt]').click();
          status.textContent = `${file.name} · template ready`;
          dynamicToggleWrap.replaceChildren(
            button('Scan dynamically with Gemini AI', async () => {
              paused = true;
              clearTimeout(silenceTimer);
              noVoiceReprompts = 0;
              voice.stop();
              setMode('dynamic');
              await dynamicFlow.loadPdf(loaded, { autoScan: true });
            }, 'secondary'),
          );
        } else {
          paused = true;
          recognized = '';
          draft = '';
          normalizationNotice = '';
          dateParts = { day: '', month: '', year: '' };
          dateStep = null;
          template = undefined;
          setMode('dynamic');
          status.textContent = `${file.name} · dynamic PDF (${loaded.numPages} ${loaded.numPages === 1 ? 'page' : 'pages'})`;
          await dynamicFlow.loadPdf(loaded, { autoScan: true });
        }
      } catch (error) {
        status.textContent = error.message;
      } finally {
        busy.delete(slot);
        input.disabled = false;
        if (active) { renderCandidates(); renderWizard(); }
      }
    }
    input.onchange = async () => {
      const file = input.files[0];
      input.value = '';
      if (!file) return;
      if (slot === 'form') {
        await handleFormFile(file);
        return;
      }
      resetFile();
      locked.clear();
      attested = false;
      busy.add(slot);
      input.disabled = true;
      status.textContent = 'Reading locally';
      renderCandidates();
      renderWizard();
      try {
        const previewFile = blob => { if (active) setPreview(slot, blob, preview); };
        const candidates = await scanId(file, slot, message => { status.textContent = message; }, previewFile);
        if (!active) return;
        documents.set(slot, candidates);
        status.textContent = candidates.length ? `${candidates.length} suggestions` :
          'No usable fields found. Try a clearer scan or enter the details by hand.';
      } catch {
        status.textContent = 'This ID could not be read. Try a clear image or unlocked PDF.';
      } finally {
        busy.delete(slot);
        input.disabled = false;
        if (active) { renderCandidates(); renderWizard(); }
      }
    };
    if (slot === 'form') {
      const sampleBtn = button('Load & scan sample (registration form.pdf)', async () => {
        try {
          const sample = await loadSampleFormFile();
          await handleFormFile(sample, { forceDynamic: true });
        } catch (error) {
          status.textContent = error.message;
        }
      }, 'secondary');
      box.append(title, input, sampleBtn, dynamicToggleWrap, status, preview);
      if (!getGeminiApiKey()) {
        const keyNote = make('p', missingApiKeyMessage(), 'small muted');
        const keyInput = make('input');
        keyInput.type = 'password';
        keyInput.placeholder = 'Optional session Gemini API key';
        keyInput.setAttribute('aria-label', 'Gemini API key for speech normalization');
        keyInput.oninput = () => {
          setSessionGeminiApiKey(keyInput.value);
          keyNote.textContent = getGeminiApiKey() ? 'Session Gemini API key saved in memory.' : missingApiKeyMessage();
        };
        box.append(keyNote, keyInput);
      }
    } else {
      box.append(title, input, status, preview);
    }
    ui('uploads').append(box);
  }

  function renderCandidates() {
    const area = ui('candidates');
    area.replaceChildren();
    const suggestions = groups();
    if (!suggestions.length) area.append(make('p', 'Suggestions appear after you upload ID documents.', 'muted'));
    for (const { id, items, conflict } of suggestions) {
      const field = questions({ idProof: 'Voter ID' }).find(f => f.id === id);
      const card = make('div', '', 'candidate');
      card.append(make('h3', field?.en || 'Age or birth year'));
      if (conflict) card.append(make('p', locked.has(id) ? 'Difference reviewed' : 'Values differ. Choose which value to use.', 'notice'));
      for (const item of items) {
        const row = make('div', '', 'source');
        const input = make('input');
        input.value = item.value;
        input.setAttribute('aria-label', `${field?.en || 'Age'} from ${slots[item.source]}`);
        if (id === 'aadhaar') input.type = 'password';
        const error = live('error');
        row.append(make('small', `${slots[item.source]} · ${item.confidence === null ? 'PDF text' : `OCR page confidence ${item.confidence}%`} · unverified`), input);
        if (id === 'aadhaar') row.append(button('Show / hide Aadhaar suggestion', () => { input.type = input.type === 'password' ? 'text' : 'password'; }, 'quiet'));
        if (field) row.append(button('Use reviewed value', () => {
          try {
            values = applyCandidate(values, id, input.value);
            attested = false;
            locked.add(id);
            skipped.delete(id);
            deferred.delete(id);
            renderCandidates();
            if (current?.id === id && !reviewing) { voice.stop(); advance(); }
            else renderWizard();
          } catch (failure) { error.textContent = failure.message; }
        }, 'secondary'));
        else row.append(make('small', 'Reference only. Enter the exact date of birth in the application.'));
        row.append(error);
        card.append(row);
      }
      if (locked.has(id)) card.append(make('small', `Selected: ${id === 'aadhaar' ? mask(values[id]) : values[id]}`));
      area.append(card);
    }
  }

  function speechParts(verbose = false) {
    const heading = concisePrompt(label(current)) || label(current);
    if (current.rule === 'date' && dateStep) {
      const prompts = {
        day: lang === 'kn' ? `${heading} ದಿನ ಹೇಳಿ.` : `Day for ${heading}?`,
        month: lang === 'kn' ? `${heading} ತಿಂಗಳು ಹೇಳಿ.` : `Month for ${heading}?`,
        year: lang === 'kn' ? `${heading} ವರ್ಷ ಹೇಳಿ.` : `Year for ${heading}?`,
      };
      return [[prompts[dateStep], lang]];
    }
    const question = heading.endsWith('?') ? heading : lang === 'kn' ? heading + ' ಹೇಳಿ.' : heading + '?';
    if (!verbose && current.options?.length === 2 && current.options.includes('Yes') && current.options.includes('No')) {
      return [[`${question} ${lang === 'kn' ? 'ಹೌದು ಅಥವಾ ಇಲ್ಲ.' : 'Yes or no.'}`, lang]];
    }
    const options = current.options?.map(o => choiceLabel(o, lang)).join(', ');
    const content = question + (options ? ` ${options}.` : '');
    return [[content, lang]];
  }
  function onWizardNoSpeech(reason) {
    if (!active || paused || reviewing || !current) return;
    if (reason === 'timeout' || reason === 'no-speech' || reason === 'empty') {
      if (noVoiceReprompts < 2) {
        noVoiceReprompts++;
        if (recognized) {
          confirmVoice({ isReprompt: true });
        } else {
          setMicStatus(`No voice for 10s · repeating question (${noVoiceReprompts}/2)...`);
          void voice.prompt(speechParts(), lang, receive, { continueOnTtsFailure: true, timeoutMs: 10000, onNoSpeech: onWizardNoSpeech });
        }
        return;
      }
      paused = true;
      renderWizard();
      setMicStatus(recognized
        ? 'Waiting for confirmation · Click Confirm answer or No · Retry.'
        : 'Microphone off · No speech detected after repeats. Click Listen / Retry or type your answer.');
      return;
    }
    paused = true;
    renderWizard();
  }
  async function receive(text) {
    if (!current || reviewing) return;
    silenceRetries = 0;
    noVoiceReprompts = 0;
    clearTimeout(silenceTimer);
    const action=command(text,Boolean(recognized));
    if(action==='pause') {
      paused=true;voice.stop();renderWizard();
      voice.prompt([[lang==='kn'?'ಮುಂದುವರಿಸಲು ಮುಂದುವರಿಸಿ ಎಂದು ಹೇಳಿ':'Paused. Say continue to resume.',lang]],lang,answer=>{
        if(command(answer,false)==='continue'){paused=false;ask();renderWizard();}
      },{continueOnTtsFailure:true});return;
    }
    if(action==='skip') {ui('wizard').querySelector('[data-skip]').click();return;}
    if(action==='back') {
      const last=history.pop();
      const f=questions(values).find(f=>f.id===last);
      if(f) edit(f,false);
      ask();return;
    }
    if(action==='confirm' && recognized) {confirmRetries=0;ui('wizard').querySelector('form').requestSubmit();return;}
    if(action==='repeat' && recognized){confirmVoice();return;}
    if(action){
      confirmRetries=0;recognized='';draft='';
      if (current.rule === 'date') { dateParts = { day: '', month: '', year: '' }; dateStep = 'day'; }
      renderWizard();ask();return;
    }
    if(recognized){
      if (confirmRetries < 1) {
        confirmRetries++;
        confirmVoice({ isReprompt: true, reasonText: 'Did not hear confirm or retry' });
        return;
      }
      paused = true;
      renderWizard();
      setMicStatus('Waiting for confirmation · Click Confirm answer or No · Retry.');
      return;
    }

    const targetId = current.id;
    const targetField = current;
    const targetLang = lang;
    confirmRetries = 0;

    // If current field is a date and user gave a complete DD/MM/YYYY utterance on the first prompt, accept directly
    if (targetField.rule === 'date') {
      const directDate = normalize(targetField, text.replace(/[.!?।]+$/, '').trim());
      if (/^\d{2}\/\d{2}\/\d{4}$/.test(directDate)) {
        dateStep = null;
        recognized = text;
        draft = directDate;
        normalizationNotice = '';
        renderWizard();
        confirmVoice();
        return;
      }
      if (dateStep) {
        setMicStatus(`Heard: "${text}" · Normalizing...`);
        const norm = await normalizeAnswerWithGemini({
          spokenText: text,
          sourceLang: LOCALES[targetLang] || targetLang,
          fieldLabel: `${targetField.en} (${dateStep.toUpperCase()})`,
          fieldPrompt: speechParts()[0][0],
          fieldRule: `date_${dateStep}`,
          apiKey: getGeminiApiKey(),
        });
        if (!active || paused || reviewing || current?.id !== targetId) return;
        const partVal = normalizeDatePart(norm.value, dateStep) || norm.value.replace(/\D/g, '');
        dateParts[dateStep] = partVal;
        draft = [dateParts.day, dateParts.month, dateParts.year].filter(Boolean).join('/');
        if (dateStep === 'day') {
          dateStep = 'month';
          renderWizard();
          ask();
          return;
        }
        if (dateStep === 'month') {
          dateStep = 'year';
          renderWizard();
          ask();
          return;
        }
        dateStep = null;
        recognized = `${dateParts.day}/${dateParts.month}/${dateParts.year}`;
        draft = normalize(targetField, recognized);
        normalizationNotice = norm.source === 'fallback'
          ? `Gemini normalization skipped (${norm.reason}) — review date "${draft}" before confirming.`
          : '';
        renderWizard();
        confirmVoice();
        return;
      }
    }

    recognized = text;
    normalizationNotice = 'Normalizing with Gemini...';
    renderWizard();
    setMicStatus(`Heard: "${text}" · Normalizing...`);
    const norm = await normalizeAnswerWithGemini({
      spokenText: text,
      sourceLang: LOCALES[targetLang] || targetLang,
      fieldLabel: targetField.en,
      fieldPrompt: label(targetField),
      fieldRule: targetField.rule,
      options: targetField.options,
      apiKey: getGeminiApiKey(),
    });
    if (!active || paused || reviewing || current?.id !== targetId) return;

    draft = targetField.rule === 'text' ? norm.value : normalize(targetField, norm.value);
    normalizationNotice = norm.source === 'fallback'
      ? `Gemini normalization skipped (${norm.reason}) — review spelling "${draft}" before confirming.`
      : '';
    renderWizard();
    confirmVoice();
  }
  function confirmVoice({ isReprompt = false, reasonText = '' } = {}) {
    if (!current) return;
    if (!isReprompt) {
      noVoiceReprompts = 0;
      confirmRetries = 0;
    }
    const value=readback(current.options?choiceLabel(draft,lang):draft,lang);
    const instruction=lang==='kn'?'. ಸರಿ ಎಂದರೆ ಹೌದು ಅಥವಾ ಮತ್ತೆ ಹೇಳಲು ಇಲ್ಲ ಎಂದು ಹೇಳಿ.':'. Say confirm or correct (or yes / no).';
    const display=isSensitive(current)?mask(draft):value;
    const shownDraft = isSensitive(current) ? mask(draft) : draft;
    const statusText = reasonText
      ? `Waiting for confirmation · ${reasonText} — repeating...`
      : isReprompt
        ? `Waiting for confirmation · No voice for 10s, repeating (${noVoiceReprompts}/2)...`
        : normalizationNotice
          ? `Waiting for confirmation · ${normalizationNotice}`
          : `Waiting for confirmation · "${shownDraft}"`;
    setMicStatus(statusText);
    void voice.prompt([[value+instruction,lang,display+instruction]],lang,receive,{continueOnTtsFailure:true,confirming:true,timeoutMs:10000,onNoSpeech:onWizardNoSpeech});
  }
  function ask() {
    if (!paused && current && !reviewing) {
      silenceRetries = 0;
      confirmRetries = 0;
      noVoiceReprompts = 0;
      if (current.rule === 'date' && !dateStep && !/^\d{2}\/\d{2}\/\d{4}$/.test(draft || '')) {
        dateStep = 'day';
      }
      void voice.prompt(speechParts(), lang, receive, { continueOnTtsFailure: true, timeoutMs: 10000, onNoSpeech: onWizardNoSpeech });
    }
  }
  function advance(speak = true) {
    clearTimeout(silenceTimer);
    silenceRetries = 0;
    confirmRetries = 0;
    noVoiceReprompts = 0;
    current = pending().find(f => !deferred.has(f.id));
    reviewing = !current;
    recognized = '';
    normalizationNotice = '';
    typing=false;
    draft = current ? values[current.id] || '' : '';
    dateParts = { day: '', month: '', year: '' };
    dateStep = current?.rule === 'date' && !/^\d{2}\/\d{2}\/\d{4}$/.test(draft) ? 'day' : null;
    reveal = false;
    renderWizard();
    if (reviewing) {
      voice.stop();
      setMicStatus('Application ready for review · microphone off');
    } else if (speak) {
      ask();
    }
  }
  async function changeLanguage(language) {
    lang = language;
    paused = false;
    setMicStatus('Starting voice...');
    const ok = await voice.requestMicAccess({ onlyIfNeeded: true });
    if (!ok) { paused = true; renderWizard(); return; }
    if (current) { renderWizard(); ask(); }
    else { deferred.clear(); advance(); }
  }
  let languageReprompts = 0;
  async function askLanguageAloud(isReprompt = false) {
    if (!active) return;
    if (!isReprompt) languageReprompts = 0;
    const ok = await voice.requestMicAccess({ onlyIfNeeded: true });
    if (!ok) return;
    await voice.prompt(
      [['Which language would you like? Say English or Kannada.', 'en'],
        ['ನಿಮಗೆ ಯಾವ ಭಾಷೆ ಬೇಕು? ಇಂಗ್ಲಿಷ್ ಅಥವಾ ಕನ್ನಡ ಎಂದು ಹೇಳಿ.', 'kn']],
      'en',
      answer => {
        if (/kannada|ಕನ್ನಡ/i.test(answer)) void changeLanguage('kn');
        else if (/english|ಇಂಗ್ಲಿಷ್/i.test(answer)) void changeLanguage('en');
        else if (languageReprompts < 2) {
          languageReprompts++;
          void askLanguageAloud(true);
        } else {
          setMicStatus('Microphone off · choose English or Kannada using the buttons.');
        }
      },
      {
        continueOnTtsFailure: true,
        timeoutMs: 10000,
        onNoSpeech: reason => {
          if ((reason === 'timeout' || reason === 'no-speech' || reason === 'empty') && languageReprompts < 2) {
            languageReprompts++;
            setMicStatus('No voice for 10s · repeating language prompt...');
            void askLanguageAloud(true);
          } else if (reason === 'timeout' || reason === 'no-speech' || reason === 'empty') {
            setMicStatus('Microphone off · Choose English or Kannada using the buttons.');
          }
        },
      },
    );
  }
  ui('languages').append(button('English', () => { void changeLanguage('en'); }, 'secondary'),
    button('ಕನ್ನಡ · Kannada', () => { void changeLanguage('kn'); }, 'secondary'),
    button('Ask language aloud', () => { void askLanguageAloud(false); }, 'quiet'),
    button('Set up mic & voice', () => { void voice.setup(lang); }, 'quiet'));
  ui('languages').children[2].dataset.languagePrompt='';

  function renderGuidedDownload() {
    const area = ui('guided-download');
    if (!area) return;
    area.replaceChildren();
    if (mode !== 'calibrated' || !template || reviewing) {
      area.hidden = true;
      return;
    }
    area.hidden = false;
    const hasFilled = Boolean(photoDataUrl) || Object.values(values).some(v => String(v || '').trim());
    const outName = filledPdfFilename(lastLoadedPdf?.name || 'registration form.pdf');
    const wrap = make('div', '', 'dynamic-export');
    const feedback = live('error');
    const dlBtn = button('Download Filled PDF', async () => {
      feedback.textContent = '';
      dlBtn.disabled = true;
      try {
        const bytes = await stampCalibratedPdf(template, values, photoDataUrl);
        if (!active) return;
        download(bytes, 'application/pdf', outName);
      } catch (error) {
        feedback.textContent = error.message || 'Could not generate filled PDF.';
      } finally {
        dlBtn.disabled = !template || !(Boolean(photoDataUrl) || Object.values(values).some(v => String(v || '').trim()));
      }
    }, 'primary');
    dlBtn.disabled = !hasFilled;
    wrap.append(
      dlBtn,
      make('span', hasFilled ? `Saves current answers as ${outName}` : `Fill at least one field to download ${outName}`, 'small muted'),
      feedback,
    );
    area.append(wrap);
  }
  function edit(field, fromReview = true) {
    reviewing = false;
    current = field;
    draft = values[field.id] || '';
    recognized = '';
    dateParts = { day: '', month: '', year: '' };
    dateStep = field.rule === 'date' && !/^\d{2}\/\d{2}\/\d{4}$/.test(draft) ? 'day' : null;
    reveal = false;
    if (fromReview) { paused = true; voice.stop(); }
    typing=fromReview;
    renderWizard();
  }
  function renderWizard() {
    const all = questions(values);
    paper(template,values,all,reviewing?null:current,draft,lang,photoDataUrl);
    const issues = pending();
    const selected = all.length - issues.length;
    const bar = make('progress');
    bar.max = all.length;
    bar.value = selected;
    bar.setAttribute('aria-label', 'Application progress');
    ui('progress').replaceChildren(make('p', `${selected} of ${all.length} questions complete or skipped`, 'small'), bar);
    const target = ui('wizard');
    target.replaceChildren();
    renderGuidedDownload();
    if (reviewing) { renderReview(target, all, issues); return; }
    if (!current) {
      target.append(make('p', Object.keys(values).length ? 'Choose a language to answer the remaining questions by voice, or review your pre-filled OCR answers.' : 'Choose a language to start.', 'muted'));
      if (Object.keys(values).length) {
        target.append(button('Review / Edit Pre-Filled Answers', () => {
          reviewing = true;
          voice.stop();
          renderWizard();
        }, 'secondary'));
      }
      return;
    }

    const title = make('h3', label(current));
    title.id = 'question-title';
    const form = make('form');
    const error = live('error');
    const sensitive = isSensitive(current);
    const input = make('input');
    input.setAttribute('aria-labelledby', title.id);
    input.autocomplete = 'off';
    input.type = sensitive && !reveal ? 'password' : 'text';
    input.value = draft;
    input.placeholder = current.rule === 'date' ? 'DD/MM/YYYY' :
      lang === 'kn' ? 'Enter the spelling to print in English letters' : 'Type or speak your answer';
    input.hidden=!typing;
    input.oninput = () => {
      draft = input.value;
      paper(template,values,all,current,draft,lang,photoDataUrl);
      renderGuidedDownload();
    };
    const controls = make('div', '', 'buttons');
    if (current.options) {
      for (const option of current.options) controls.append(button(choiceLabel(option, lang), () => {
        draft = option;
        input.value = option;
      }, 'secondary'));
    }
    if (conflicts().has(current.id)) target.append(make('p', 'The ID documents disagree. Compare the suggestions and confirm your chosen value.', 'notice'));
    if (current.id === 'consent') target.append(make('p', 'Paragraph 4 gives the department consent to use the supplied Aadhaar and other information to verify eligibility.'));
    target.append(make('p', current.group, 'eyebrow'), title);
    if (recognized) target.append(make('p', `Recognized: ${sensitive && !reveal ? mask(normalize(current, recognized)) : recognized}`, 'transcript'));
    if (normalizationNotice) target.append(make('p', normalizationNotice, 'notice'));
    const save = make('button', lang === 'kn' ? 'ದೃಢೀಕರಿಸಿ · Confirm' : 'Confirm answer', 'primary');
    save.type = 'submit';
    form.append(input, controls, error, save);
    if (recognized) {
      form.append(button(lang === 'kn' ? 'ಇಲ್ಲ · ಮತ್ತೆ ಹೇಳಿ' : 'No · Retry', () => {
        recognized = '';
        draft = '';
        dateParts = { day: '', month: '', year: '' };
        dateStep = current.rule === 'date' ? 'day' : null;
        confirmRetries = 0;
        paused = false;
        renderWizard();
        ask();
      }, 'secondary'));
    }
    form.prepend(button(typing?'Hide keyboard':'Type instead',()=>{
      typing=!typing;paused=true;voice.stop();renderWizard();
      if(typing) ui('wizard').querySelector('form input').focus();
    },'quiet'));
    if (sensitive) controls.append(button(reveal ? 'Hide value' : 'Reveal for review', () => { reveal = !reveal; renderWizard(); }, 'quiet'));
    form.onsubmit = event => {
      event.preventDefault();
      const value = normalize(current, draft);
      const failure = validate(current, value, values);
      if (failure) { error.textContent = failure; recognized='';if(!paused)ask();return; }
      if (/[^\x20-\x7e]/.test(value)) {
        error.textContent = 'Review the recognized words and type the spelling in English letters for the printed form.';
        return;
      }
      if (current.id === 'idProof' && value !== values.idProof) {
        delete values.cardNo;
        locked.delete('cardNo');
      }
      if (current.id === 'account' && value !== values.account) delete values.accountAgain;
      attested = false;
      if (value) { values[current.id] = value; locked.add(current.id); }
      else { delete values[current.id]; skipped.add(current.id); locked.delete(current.id); }
      deferred.delete(current.id);
      history.push(current.id);
      if (value) setMicStatus(`Confirmed: ${sensitive ? mask(value) : value}`);
      renderCandidates();
      advance();
    };
    target.append(form);
    const buttons = make('div', '', 'buttons toolbar');
    buttons.append(button(paused ? 'Resume voice' : 'Pause voice', async () => {
      paused = !paused;
      if (paused) { voice.stop(); renderWizard(); return; }
      const ok = await voice.requestMicAccess({ onlyIfNeeded: true });
      if (!ok) { paused = true; renderWizard(); return; }
      renderWizard();
      ask();
    }, 'secondary'), button('Repeat', async () => {
      noVoiceReprompts = 0;
      if (!paused) {
        const ok = await voice.requestMicAccess({ onlyIfNeeded: true });
        if (!ok) { paused = true; renderWizard(); return; }
      }
      await voice.prompt(speechParts(true), paused ? null : lang, receive, { continueOnTtsFailure: true, timeoutMs: 10000, onNoSpeech: onWizardNoSpeech });
    }, 'quiet'),
    button('Listen / Retry', async () => {
      paused = false; recognized = ''; draft = ''; silenceRetries = 0; confirmRetries = 0; noVoiceReprompts = 0;
      dateParts = { day: '', month: '', year: '' };
      dateStep = current.rule === 'date' ? 'day' : null;
      const ok = await voice.requestMicAccess({ onlyIfNeeded: true });
      if (!ok) { paused = true; renderWizard(); return; }
      renderWizard();
      await voice.listen(lang, receive, onWizardNoSpeech, { timeoutMs: 10000 });
    }, 'quiet'),
    button('Skip for now', () => {
      history.push(current.id);
      if (current.optional && !conflicts().has(current.id)) {
        attested = false;
        delete values[current.id];
        if (current.id === 'idProof') delete values.cardNo;
        locked.delete(current.id);
        skipped.add(current.id);
      } else deferred.add(current.id);
      voice.stop();
      advance();
    }, 'quiet'), button('Review / Edit', () => {
      reviewing = true;
      voice.stop();
      renderWizard();
    }, 'quiet'));
    target.append(buttons);
    buttons.children[3].dataset.skip='';
  }

  function renderReview(target, all, issues) {
    const bad = new Set([...issues, ...printErrors(values)].map(f => f.id));
    target.append(make('h3', 'Review application'),
      make('p', 'The PDF uses English letters. Review spellings and transliterate any Kannada names or addresses before export.'));
    if (bad.size) target.append(make('p', `${bad.size} fields to complete, reconcile or edit before export.`, 'notice'));
    const fields = make('div', '', 'review');
    for (const f of all) {
      const row = make('div', '', 'review-row');
      const value = values[f.id];
      const display = isSensitive(f) && !reveal ? mask(value) : value;
      row.append(make('div', '', 'review-value'), button('Edit', () => edit(f), 'quiet'));
      row.firstChild.append(make('strong', label(f)), make('span', display || (bad.has(f.id) ? 'Needs answer' : 'Skipped')));
      if (bad.has(f.id)) row.classList.add('needs');
      fields.append(row);
    }
    target.append(button(reveal ? 'Hide sensitive answers' : 'Reveal sensitive answers', () => { reveal = !reveal; renderWizard(); }, 'secondary'), fields);
    if (!template) target.append(make('p', 'Upload the original registration PDF to enable downloads.', 'notice'));
    if (Object.keys(values).some(k => /^ex[1-6]$/.test(k) && values[k] === 'Yes')) {
      target.append(make('p', 'One or more exclusion answers are Yes. Compare them with the declaration on page 2 before signing.', 'notice'));
    }
    const attest = make('label', '', 'check');
    const checkbox = make('input');
    checkbox.type = 'checkbox';
    checkbox.checked = attested;
    checkbox.onchange = () => { attested = checkbox.checked; renderWizard(); };
    attest.append(checkbox, document.createTextNode('I have reviewed the answers and the spelling to print.'));
    const feedback = live('error');
    const submit = button('Download completed PDF', async () => {
      const snapshot = { ...values };
      submit.disabled = true;
      try {
        const bytes = await exportFilledPdf(template, snapshot, photoDataUrl);
        if (!active) return;
        download(bytes, 'application/pdf', 'PM-KISAN-completed.pdf');
        onReviewed?.(reviewedData(snapshot));
      } catch (error) { feedback.textContent = error.message; }
      finally { submit.disabled = false; }
    }, 'primary');
    submit.disabled = Boolean(bad.size || busy.size || !attested || !template);
    target.append(attest, submit, feedback);
  }

  function dispose() {
    active = false;
    clearTimeout(silenceTimer);
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('message', onExternalPrefillMsg);
    dynamicFlow.dispose();
    voice.stop();
    refreshes.forEach(reset => reset());
    values = {};
    root.replaceChildren();
  }
  ui('reset').append(button('Start a new application', () => {
    if (window.confirm('Clear this application and its uploaded documents?')) {
      dispose();
      mountRegistration(root, { onReviewed });
    }
  }, 'quiet'));
  async function autoLoadDefaultKisanPdf() {
    if (!active || template || lastLoadedPdf || busy.has('form')) return;
    try {
      const sample = await loadSampleFormFile();
      const bytes = new Uint8Array(await sample.arrayBuffer());
      if (!active || template || lastLoadedPdf) return;
      if (!(await isFixedTemplate(bytes))) return;
      template = bytes;
      lastLoadedPdf = { name: 'Kisan.pdf', bytes, isCalibratedTemplate: true };
      setMode('calibrated');
      if (formStatusNode) formStatusNode.textContent = 'Kisan.pdf · template auto-loaded';
      renderWizard();
    } catch {
      // Ignore if template asset cannot be fetched
    }
  }
  try {
    const savedPrefill = sessionStorage.getItem('gramsetu:voiceFormPrefill');
    if (savedPrefill) applyExternalPrefill(JSON.parse(savedPrefill));
  } catch {
    // ignore storage read errors
  }
  renderCandidates();
  renderWizard();
  void autoLoadDefaultKisanPdf();
  return { dispose };
}
