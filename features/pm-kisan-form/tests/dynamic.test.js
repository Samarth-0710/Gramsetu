import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import {
  GEMINI_MODELS,
  GEMINI_NORMALIZE_MODELS,
  expandDateFields,
  fallbackCleanEnglish,
  getGeminiApiKey,
  normalizeAnswerWithGemini,
  normalizeDatePart,
  normalizeExtractedFields,
  scanPdfWithGemini,
  setSessionGeminiApiKey,
  transcribeAudioWithGemini,
  translateAnswerToEnglish,
} from '../src/gemini.js';
import { filledPdfFilename, stampDynamicPdf } from '../src/pdf.js';
import { command, readback } from '../src/commands.js';

test('Gemini fallback models order, whitespace trimming, and non-AIza key pass-through', async () => {
  assert.deepEqual(GEMINI_MODELS, [
    'gemini-2.5-flash-lite',
    'gemini-3.5-flash-lite',
    'gemini-3.6-flash',
    'gemini-3.8-flash',
  ]);
  setSessionGeminiApiKey('  non-aiza-custom-token  ');
  assert.equal(getGeminiApiKey('   '), 'non-aiza-custom-token');
  setSessionGeminiApiKey('   ');
  assert.equal(getGeminiApiKey('   '), '');
  await assert.rejects(
    scanPdfWithGemini([{ page: 1, mimeType: 'image/jpeg', base64: 'ZmFrZQ==' }], { apiKey: '   ' }),
    /VITE_GEMINI_API_KEY/,
  );
  // Non-AIza key is NOT rejected upfront; the actual Gemini API call reports auth errors
  await assert.rejects(
    scanPdfWithGemini([{ page: 1, mimeType: 'image/jpeg', base64: 'ZmFrZQ==' }], {
      apiKey: 'custom-non-aiza-token',
      fetchImpl: async () => ({
        ok: false,
        status: 400,
        json: async () => ({ error: { message: 'API key not valid.' } }),
      }),
    }),
    /Gemini API key rejected: API key not valid/,
  );
});

test('scanPdfWithGemini falls back through models and filters non-citizen blocks', async () => {
  const attempted = [];
  const fakeFetch = async url => {
    const model = url.match(/models\/([^:]+):/)?.[1];
    attempted.push(model);
    if (model !== 'gemini-3.8-flash') {
      return {
        ok: false,
        status: 404,
        json: async () => ({ error: { message: 'Model not found' } }),
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        candidates: [{
          content: {
            parts: [{
              text: JSON.stringify([
                { id: 'applicant_name', label: 'Applicant Name', prompt: 'What is your name?', page: 1, box_2d: [100, 200, 140, 600] },
                { id: 'office_use', label: 'For Office Use Only', prompt: 'Office note', page: 1, box_2d: [800, 100, 900, 900] },
                { id: 'applicant_sig', label: 'Signature of Applicant', prompt: 'Sign', page: 2, box_2d: [700, 600, 780, 900] },
                { id: 'village', label: 'Village', prompt: 'Which village?', page: 2, box_2d: [220, 300, 260, 700] },
              ]),
            }],
          },
        }],
      }),
    };
  };

  const result = await scanPdfWithGemini(
    [
      { page: 1, mimeType: 'image/jpeg', base64: 'ZmFrZQ==' },
      { page: 2, mimeType: 'image/jpeg', base64: 'ZmFrZQ==' },
    ],
    { apiKey: 'test-key', fetchImpl: fakeFetch },
  );

  assert.deepEqual(attempted, GEMINI_MODELS);
  assert.equal(result.model, 'gemini-3.8-flash');
  assert.deepEqual(result.fields.map(f => f.id), ['applicant_name', 'village']);
  assert.deepEqual(normalizeExtractedFields([], 1), []);
});

test('translateAnswerToEnglish cleans answers via Gemini and local fallback', async () => {
  assert.equal(fallbackCleanEnglish('ರಮೇಶ್ ೧೨೩'), 'rames 123');
  assert.equal(fallbackCleanEnglish('राम १२३'), 'rama 123');
  assert.equal(fallbackCleanEnglish('రాము ౧౨౩'), 'ramu 123');

  const translated = await translateAnswerToEnglish({
    spokenText: 'నా పేరు రాము గారు',
    sourceLang: 'te-IN',
    fieldLabel: 'Applicant Name',
    apiKey: 'test-key',
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: 'Ramu' }] } }],
      }),
    }),
  });
  assert.equal(translated, 'Ramu');

  let capturedBody = '';
  const fixedSpelling = await normalizeAnswerWithGemini({
    spokenText: 'ಬೆಂಗಳೂರು',
    sourceLang: 'kn-IN',
    fieldLabel: 'District',
    fieldPrompt: 'Please tell me the District.',
    fieldRule: 'text',
    apiKey: 'test-key',
    fetchImpl: async (_url, init) => {
      capturedBody = init.body;
      return {
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: '"Bengaluru."' }] } }],
        }),
      };
    },
  });
  assert.equal(fixedSpelling.value, 'Bengaluru');
  assert.equal(fixedSpelling.source, 'gemini');
  assert.match(capturedBody, /ಬೆಂಗಳೂರು/);
  assert.match(capturedBody, /District/);

  setSessionGeminiApiKey('');
  const skipped = await normalizeAnswerWithGemini({
    spokenText: 'ಬೆಂಗಳೂರು',
    sourceLang: 'kn-IN',
    fieldLabel: 'District',
    apiKey: '',
  });
  assert.equal(skipped.source, 'fallback');
  assert.equal(skipped.value, 'bemgaluru');
  assert.match(skipped.reason, /VITE_GEMINI_API_KEY/);

  assert.deepEqual(GEMINI_NORMALIZE_MODELS, [
    'gemini-2.5-flash-lite',
    'gemini-3.5-flash-lite',
    'gemini-3.6-flash',
    'gemini-3.8-flash',
  ]);

  let apiCalledForClean = false;
  const cleanSkip = await normalizeAnswerWithGemini({
    spokenText: 'Bengaluru',
    sourceLang: 'en-IN',
    fieldLabel: 'District',
    apiKey: 'test-key',
    fetchImpl: async () => { apiCalledForClean = true; throw new Error('Should not call'); },
  });
  assert.equal(cleanSkip.source, 'fast-path');
  assert.equal(cleanSkip.value, 'Bengaluru');
  assert.equal(apiCalledForClean, false);

  let usedModel = '';
  let maxTokens = 0;
  const fixedMisspelled = await normalizeAnswerWithGemini({
    spokenText: 'bemgaluru',
    sourceLang: 'en-IN',
    fieldLabel: 'District',
    apiKey: 'test-key',
    fetchImpl: async (url, init) => {
      usedModel = url.match(/models\/([^:]+):/)?.[1] || '';
      maxTokens = JSON.parse(init.body).generationConfig.maxOutputTokens;
      return {
        ok: true,
        status: 200,
        json: async () => ({ candidates: [{ content: { parts: [{ text: 'Bengaluru' }] } }] }),
      };
    },
  });
  assert.equal(fixedMisspelled.value, 'Bengaluru');
  assert.equal(fixedMisspelled.source, 'gemini');
  assert.equal(usedModel, 'gemini-2.5-flash-lite');
  assert.equal(maxTokens, 32);

  // Separate date fields expansion & fast date part normalization
  const expanded = expandDateFields([
    { id: 'dob', label: '7. Date of Birth: Day(DD)/ Month (MM)/ Year (YYYY)', prompt: 'DOB?', page: 1, box_2d: [300, 200, 330, 500] },
  ]);
  assert.equal(expanded.length, 3);
  assert.deepEqual(expanded.map(f => f.datePart), ['day', 'month', 'year']);
  assert.ok(expanded[0].box_2d[3] < expanded[1].box_2d[1]);
  assert.ok(expanded[1].box_2d[3] < expanded[2].box_2d[1]);

  assert.equal(normalizeDatePart('7', 'day'), '07');
  assert.equal(normalizeDatePart('August', 'month'), '08');
  assert.equal(normalizeDatePart('1990', 'year'), '1990');
  const dayRes = await normalizeAnswerWithGemini({ spokenText: '7', fieldRule: 'date_day', apiKey: '' });
  const monthRes = await normalizeAnswerWithGemini({ spokenText: 'June', fieldRule: 'date_month', apiKey: '' });
  const yearRes = await normalizeAnswerWithGemini({ spokenText: '1988', fieldRule: 'date_year', apiKey: '' });
  assert.deepEqual([dayRes.value, monthRes.value, yearRes.value], ['07', '06', '1988']);
  assert.equal(dayRes.source, 'fast-path');

  const audioResult = await transcribeAudioWithGemini({
    wavBase64: 'UklGRg==',
    sourceLang: 'kn-IN',
    apiKey: 'test-key',
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: 'Karnataka' }] } }],
      }),
    }),
  });
  assert.equal(audioResult.transcript, 'Karnataka');
});

test('stampDynamicPdf stamps fields at page and box_2d and formats _Filled.pdf filename', async () => {
  assert.equal(filledPdfFilename('registration form.pdf'), 'registration form_Filled.pdf');
  assert.equal(filledPdfFilename('PMKISAN.PDF'), 'PMKISAN_Filled.pdf');

  const doc = await PDFDocument.create();
  doc.addPage([600, 800]);
  doc.addPage([600, 800]);
  const original = await doc.save();

  const fields = [
    { id: 'name', label: 'Name', prompt: 'Name?', page: 1, box_2d: [150, 200, 190, 700] },
    { id: 'village', label: 'Village', prompt: 'Village?', page: 2, box_2d: [300, 150, 360, 800] },
  ];
  const filled = await stampDynamicPdf(original, fields, { name: 'Ramesh Kumar', village: 'Nalgonda' });
  const reloaded = await PDFDocument.load(filled);
  assert.equal(reloaded.getPageCount(), 2);
  assert.ok(filled.byteLength > original.byteLength);
});

test('multilingual Yes/No confirmation and digit readback across te/kn/hi/en', () => {
  assert.equal(command('అవును', true), 'confirm');
  assert.equal(command('కాదు', true), 'correct');
  assert.equal(command('हाँ', true), 'confirm');
  assert.equal(command('नहीं', true), 'correct');
  assert.equal(command('ಹೌದು', true), 'confirm');
  assert.equal(command('yes', true), 'confirm');
  assert.equal(command('no', true), 'correct');
  assert.equal(readback('10', 'hi-IN'), 'एक शून्य');
  assert.equal(readback('10', 'te-IN'), 'ఒకటి సున్నా');
});
