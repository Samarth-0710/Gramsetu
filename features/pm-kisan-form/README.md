# GramSetu · PM-KISAN registration

This local Windows browser feature fills the supplied three-page registration PDF. The original application pages and guidelines are preserved. The filled copy adds text to pages 1 and 2 and appends a labeled addendum after page 3 when entries need more room.

## Start on Windows 11

Install Node.js 22.12 or newer. In PowerShell run:

```powershell
Set-Location 'C:\Users\Admin\Desktop\Projects\Global academy of technology'
npm.cmd ci
npm.cmd run speech:setup
npm.cmd run dev
```

Open http://127.0.0.1:5173/ in Chrome or Edge and allow microphone access. Keep PowerShell open. The one-time speech setup downloads CPU models to `.speech-models` in this folder. On subsequent Windows startups, only the directory change and `npm.cmd run dev` are needed.

## Use the app

1. Upload the supplied `registration form.pdf`. The overlay is calibrated to this exact template, so a re-saved copy or another edition is rejected.
2. Upload Aadhaar and voter ID sides as PNG, JPEG, WebP, BMP or PDF. The first PDF page is previewed and up to four pages are read. Click **Show ID preview** to view a sensitive image. OCR and embedded-PDF text are suggestions. Correct any value and click **Use reviewed value**. Where the IDs disagree, select the preferred source or manually confirm the intended answer. An extracted age or birth year is reference only.
3. The form opens at fit width. Use the zoom controls and scroll inside the paper. Reopen **Documents and OCR review** to add IDs or accept suggestions. The preview renders the same PDF drawing routine used for export, with masked sensitive values. Click a blank to revisit it.
4. The app asks for English or Kannada after form upload. If autoplay is blocked, click **Ask language aloud**. Say the language name when the microphone shows **Listening**. The field is highlighted as its question is spoken. Say the answer, check its provisional spelling and listen to the readback. Say **confirm** or **correct**. Numbers are read digit by digit. For Kannada names, check the proposed Roman spelling before confirming. **Type instead** pauses voice so you can edit the spelling. Dates use DD/MM/YYYY.
5. Review answers, spellings, and the declaration. The Aadhaar and bank account fields are concealed until revealed. After confirming the review, download the copy and finish the photograph, signature or thumb impression, and receiving-office fields in person.

The PDF's eligibility wording comes from the supplied form. The wizard records the six applicant answers and gives no eligibility decision. Answering No to paragraph 4 consent strikes through that paragraph in the PDF.

## Test both languages on your laptop

Upload the form, say “English”, then say “Bengaluru” for District. The provisional answer should appear in the district blank. Say “correct” to try again or “confirm” to move to Sub-division. Try “repeat”, “skip”, “back” and “pause”. Say “continue” during the short resume listening window or click **Resume voice** afterwards.

Start a new application, upload the form, then say “Kannada” or click **ಕನ್ನಡ**. Try “ಬೆಂಗಳೂರು” for district, “ತಿದ್ದಿ” to correct, “ಸರಿ” to confirm, “ಮತ್ತೊಮ್ಮೆ” to repeat, “ಬಿಟ್ಟುಬಿಡಿ” to skip, “ಹಿಂದೆ” for back, “ವಿರಾಮ” to pause and “ಮುಂದುವರಿಸಿ” to continue. For a PIN, speak each digit and check every digit of the readback. For the six exclusion questions, Yes/No first proposes an answer. Confirmation takes a second utterance.

The app checks local browser recognition availability once per language. On the tested Windows Chrome profile, English packs required downloading and Kannada was unavailable. The fallback records a short utterance, closes the microphone, and processes samples on the **same computer** through the loopback Node server. CPU models stay loaded across questions. Audio and transcripts are never sent to an external speech service. The fallback stops after about 650 ms of silence following speech, or after 14 seconds overall. **Set up local speech** rechecks the selected language and warms its local recognizer. If the local model is missing, run `npm.cmd run speech:setup` and retry. If access is denied, allow microphone permission for this localhost site and check Windows **Settings → Privacy & security → Microphone**.

For prompts the app chooses a matching local browser voice. Its bundled eSpeak NG fallback explicitly selects the Kannada voice for Kannada prompts. The synthesized voice sounds more mechanical than a human speaker. A failed playback leaves the microphone off. Use **Repeat** after enabling sound.

The Windows fallback uses quantized Whisper Base for English and a Kannada-specific Whisper Base model with a CPU-compatible encoder. Setup fetches roughly 300 MB of model weights. The server reuses each language's model and starts warming it while the question plays. On the tested Edge profile all three requested browser recognition locales were unavailable.

In three Chrome runs, prerecorded “Bangalore district” passed through the capture worklet, silence detection, local recognizer and PDF interface in 2.75, 2.28 and 2.13 seconds from the last detected voice block to the provisional update. The physical microphone opened in 509 ms and showed a signal. These timing trials used a synthetic WAV. Kannada prompt audio played to completion, but the Kannada recognizer misheard synthetic examples including “ಮೈಸೂರು” and “ಸರಿ”. Check local pronunciation and readbacks with a Kannada speaker before a live demo. For a repeatable latency check, with the dev server running, use `node tests/speech-benchmark.mjs tmp/demo/benchmark-loop.wav` or substitute your own synthetic mono WAV with one second of trailing silence.

## Integration

`src/registration.js` exports `mountRegistration(root, { onReviewed })`. Import `src/style.css` with the feature. Pass a host DOM element and an optional callback, which receives the reviewed JSON when the PDF download is generated. The returned `dispose()` clears the mounted feature and releases preview URLs and microphone use.

```js
import './src/style.css';
import { mountRegistration } from './src/registration.js';

const registration = mountRegistration(document.querySelector('#registration'), {
  onReviewed: reviewed => receiveReviewedRegistration(reviewed),
});
// Call registration.dispose() when your host unmounts.
```

The JSON object has `version: 1`, an `answers` object keyed by the top-level field IDs in `src/schema.js`, and `family` and `land` arrays keyed by their respective column IDs. Answer values are strings, with leading zeroes preserved. Blank optional values, raw OCR, and the duplicate account confirmation are omitted. The JSON and downloaded PDF contain unmasked applicant data, so handle both as sensitive. The app keeps inputs in browser memory, never writes them to browser storage, and does not call a remote recognition service.

`schema.js` defines bilingual fields and repeat groups. `documents.js` reads uploads, `mapping.js` handles suggestions and the reviewed JSON, `validation.js` validates and selects pending questions, `voice.js` controls speech, and `pdf.js` applies the template overlay. For integration, keep the loopback Vite plugin in `speech/plugin.js`, its local models, and the capture worklet in `public/`. The plugin supports dev and Vite preview. A static-file-only host needs a corresponding local speech backend for fallback recognition and synthesis.

## Checks and synthetic demo

```powershell
npm.cmd test
npm.cmd run build
# With the dev server already running in another PowerShell window:
npm.cmd run demo
```

The browser demo uses installed Chrome by default. Set `$env:GRAMSETU_BROWSER = 'msedge'` to use installed Edge. It creates synthetic uploads in `tmp/demo`, exercises real local OCR and PDF text extraction, injects simulated speech events for the English and Kannada workflow checks, and saves an example PDF. The facially plain test cards are explicitly synthetic and have no document security features.

OCR is heuristic. Clear, straight scans work best. Loose labels, mixed scripts, glare, and wrapped addresses can require manual entry. OCR percentages describe the whole page and say nothing about identity validity. ID and account validation checks plausible format only.
