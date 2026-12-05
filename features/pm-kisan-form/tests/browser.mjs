import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { answers, syntheticCards } from './fixtures.js';
import { questions } from '../src/schema.js';

const output = join('tmp', 'demo');
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: process.env.GRAMSETU_BROWSER || 'chrome' });
try {
  const url = 'http://127.0.0.1:5173/';
  const actual = await browser.newPage();
  await actual.goto(url);
  const capabilities = await actual.evaluate(async () => {
    const API = window.SpeechRecognition || window.webkitSpeechRecognition;
    const packs = {};
    for (const lang of ['en-IN', 'en-US', 'kn-IN']) {
      try { packs[lang] = await API?.available?.({ langs: [lang], processLocally: true }) ?? 'unsupported'; }
      catch { packs[lang] = 'unavailable'; }
    }
    return { packs, localVoices: Array.from(new Set(speechSynthesis.getVoices().filter(v => v.localService).map(v => v.lang))) };
  });
  console.log('Browser speech capabilities:', process.env.GRAMSETU_BROWSER || 'chrome', JSON.stringify(capabilities));
  await actual.getByRole('button', { name: 'Ask language aloud' }).click();
  await actual.getByRole('button', { name: 'English', exact: true }).click();
  await actual.locator('#question-title').getByText('District', { exact: true }).waitFor();
  await actual.close();

  const page = await browser.newPage({ acceptDownloads: true, viewport: { width: 1250, height: 900 } });
  const errors = [];
  const remote = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => {
    if (/^https?:/.test(request.url()) && !request.url().startsWith(url)) remote.push(request.url());
  });
  await page.addInitScript(() => {
    window.__spoken = [];
    window.SpeechSynthesisUtterance = class {
      constructor(text) { this.text = text; }
    };
    Object.defineProperty(window, 'speechSynthesis', { value: {
      getVoices: () => [{ lang: 'en-IN', localService: true }, { lang: 'kn-IN', localService: true }],
      speak: utterance => {
        if(window.__recognition) throw Error('Prompt began while microphone active');
        window.__speaking=true;
        window.__spoken.push(utterance.lang);
        queueMicrotask(()=>{window.__speaking=false;utterance.onend();});
      },
      cancel() {},
    } });
    class DemoRecognition {
      static async available() { return 'available'; }
      get processLocally() { return true; }
      set processLocally(value) { if (!value) throw new Error('Expected on-device recognition'); }
      start() {
        if(window.__speaking) throw Error('Microphone opened before prompt finished');
        window.__recognition = this;
        this.onstart();
      }
      abort() { if (window.__recognition === this) window.__recognition = undefined; }
    }
    Object.defineProperty(window, 'SpeechRecognition', { value: DemoRecognition });
    window.__say = transcript => window.__recognition.onresult({ results: [[{ transcript }]] });
  });
  await page.goto(url);
  for (const [slot, lines] of Object.entries(syntheticCards)) {
    if (slot === 'voterFront') {
      const doc = await PDFDocument.create();
      const p = doc.addPage([520, 300]);
      const font = await doc.embedFont(StandardFonts.Helvetica);
      lines.forEach((text, i) => p.drawText(text, { x: 25, y: 255 - i * 42, size: 20, font }));
      await writeFile(join(output, slot + '.pdf'), await doc.save());
      continue;
    }
    const png = await page.evaluate(lines => {
      const canvas = document.createElement('canvas');
      canvas.width = 1060;
      canvas.height = 470;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = 'white';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#15241f';
      ctx.font = '46px Arial';
      lines.forEach((text, i) => ctx.fillText(text, 40, 78 + 76 * i));
      return canvas.toDataURL().split(',')[1];
    }, lines);
    await writeFile(join(output, slot + '.png'), Buffer.from(png, 'base64'));
  }
  const load = async (slot, file, expected) => {
    await page.locator('.document-tools').evaluate(n=>n.open=true);
    await page.locator('#upload-' + slot).setInputFiles(file);
    await page.locator('.upload').filter({ has: page.locator('#upload-' + slot) }).getByText(expected).waitFor({ state:'attached',timeout: 55000 });
  };
  await load('form', 'registration form.pdf', /template ready/);
  for (const slot of Object.keys(syntheticCards)) {
    await load(slot, join(output, slot + (slot === 'voterFront' ? '.pdf' : '.png')), /\d+ suggestions/);
  }
  const accept = async (field, source, correction) => {
    const input = page.getByRole('textbox', { name: `${field} from ${source}`, exact: true });
    if (correction) await input.fill(correction);
    const row = page.locator('.source').filter({ has: input });
    await row.getByRole('button', { name: 'Use reviewed value' }).click();
  };
  await page.getByText('Values differ. Choose which value to use.').first().waitFor();
  await accept('Farmer’s full name', 'Aadhaar front', 'Maya Demo');
  // The committed name must actually be painted in blue inside its PDF blank.
  await page.waitForFunction(()=>{
    const c=document.querySelector('.paper-sheet canvas');
    if(!c)return false;
    const px=c.getContext('2d').getImageData(c.width*369/923,c.height*284/1305,c.width*150/923,c.height*22/1305).data;
    return px.some((v,i)=>i%4===0 && px[i+2]>v+40);
  });
  await accept('Residential address', 'Aadhaar back', answers.address);
  await accept('Date of birth', 'Aadhaar front');
  await accept('Gender', 'Aadhaar front');
  await accept('ID card number', 'Voter ID front');
  await accept('PIN code', 'Aadhaar back');
  await page.locator('.source').filter({ has: page.locator('[aria-label="Aadhaar number (if available) from Aadhaar front"]') })
    .getByRole('button', { name: 'Use reviewed value' }).click();
  await page.getByRole('button', { name: 'Ask language aloud' }).click();
  const say = async text => {
    await page.waitForFunction(() => Boolean(window.__recognition), undefined, { timeout: 8000 })
      .catch(async () => { throw new Error(`Expected microphone. ${await page.locator('[data-ui=mic]').textContent()}. ${errors.join(' | ')}`); });
    await page.evaluate(text => window.__say(text), text);
  };
  await say('English');
  assert.deepEqual(await page.evaluate(() => window.__spoken.slice(0, 2)), ['en-IN', 'kn-IN']);
  const supplied = new Set(['name', 'address', 'dob', 'gender', 'idProof', 'cardNo', 'pin', 'aadhaar']);
  for (const f of questions(answers).filter(f => !supplied.has(f.id))) {
    await page.getByRole('heading', { name: f.en, exact: true }).waitFor();
    const blank=page.locator('.blank.selected');
    await page.waitForFunction(id=>document.querySelector('.blank.selected')?.dataset.field===id,f.id);
    if(f.id==='district'){
      await page.locator('.document-tools').evaluate(n=>n.open=false);
      const pos=()=>blank.evaluate(b=>{const r=b.getBoundingClientRect(),s=b.parentElement.getBoundingClientRect();return (r.left-s.left)/s.width;});
      const before=await pos();
      await page.locator('[data-ui=paper]').screenshot({path:join(output,'paper-fit.png')});
      await page.getByRole('button',{name:'+',exact:true}).click();
      assert.ok(Math.abs(before-await pos())<0.001);
      await page.setViewportSize({width:880,height:800});
      assert.ok(Math.abs(before-await pos())<0.001);
      await page.setViewportSize({width:1250,height:900});
      await page.locator('[data-ui=paper]').screenshot({path:join(output,'paper-zoom.png')});
      await page.getByRole('button',{name:'Fit width'}).click();
      const caption=page.locator('[data-ui=caption]');
      assert.match(await caption.textContent(),/District/i);
      const captionBox=await caption.boundingBox();
      const paperBox=await page.locator('.paper-scroll').boundingBox();
      assert.ok(Math.abs(captionBox.y-paperBox.y-paperBox.height)<2);
    }
    await say(answers[f.id]);
    assert.match(await page.locator('[data-ui=caption]').textContent(),/Say confirm or correct/);
    assert.equal(await blank.getAttribute('data-field'),f.id);
    await say('confirm');
  }
  await page.getByRole('heading', { name: 'Review application' }).waitFor();
  assert.match(await page.locator('.review').innerText(), /•••• 0001/);
  await page.getByRole('checkbox').check();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download completed PDF' }).click();
  await (await download).saveAs(join(output, 'PM-KISAN-completed.pdf'));
  await page.screenshot({ path: join(output, 'review.png') });

  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Start a new application' }).click();
  await page.getByRole('button', { name: 'Ask language aloud' }).click();
  await say('Kannada');
  const district = questions()[0];
  await page.getByRole('heading', { name: district.kn, exact: true }).waitFor();
  await say('ಬೆಂಗಳೂರು');
  await page.getByRole('button',{name:'Type instead'}).click();
  await page.getByRole('textbox', { name: district.kn }).fill('Bengaluru');
  await page.getByRole('button', { name: /Confirm/ }).click();
  await page.getByRole('heading', { name: questions()[1].kn, exact: true }).waitFor();
  await page.getByRole('button', { name: 'Resume voice' }).click();
  await page.getByRole('button', { name: 'Pause voice' }).click();
  await page.getByText('Microphone off', { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => Boolean(window.__recognition)), false);
  await load('form', 'registration form.pdf', /template ready/);
  for (const f of questions(answers).slice(1)) {
    await page.getByRole('heading', { name: f.kn, exact: true }).waitFor();
    await page.getByRole('button',{name:'Type instead'}).click();
    await page.getByRole('textbox', { name: f.kn, exact: true }).or(page.locator('input[type=password][aria-labelledby=question-title]'))
      .fill(answers[f.id]);
    await page.getByRole('button', { name: /Confirm/ }).click();
  }
  await page.getByRole('heading', { name: 'Review application' }).waitFor();
  await page.getByRole('checkbox').check();
  const kannadaDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download completed PDF' }).click();
  await (await kannadaDownload).saveAs(join(output, 'PM-KISAN-kannada-run.pdf'));
  assert.deepEqual(errors, []);
  assert.deepEqual(remote, []);
  console.log('Passed: real local OCR and PDF text extraction, conflict correction, simulated bilingual speech, review and PDF download.');
} finally {
  await browser.close();
}
