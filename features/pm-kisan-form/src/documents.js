import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';
import pdfWorker from 'pdfjs-dist/build/pdf.worker.mjs?url';
import { createWorker } from 'tesseract.js';
import ocrWorker from 'tesseract.js/dist/worker.min.js?url';
import core from 'tesseract.js-core/tesseract-core-lstm.wasm.js?url';
import { extractCandidates } from './mapping.js';
import { checkTemplate, isFixedTemplate } from './pdf.js';
import sampleFormUrl from '../registration form.pdf?url';

GlobalWorkerOptions.workerSrc = pdfWorker;
export const isPdf = file => file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
const imageTypes = /\.(?:png|jpe?g|webp|bmp)$/i;
function checkFile(file) {
  if (file.size > 24 * 1024 * 1024) throw new Error('Choose a file smaller than 24 MB.');
  if (!isPdf(file) && !imageTypes.test(file.name)) throw new Error('Use a PDF, PNG, JPEG, WebP or BMP file.');
}
async function render(page) {
  const size = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: 1750 / Math.max(size.width, size.height) });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  await page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport }).promise;
  return canvas;
}
const png = canvas => new Promise(resolve => canvas.toBlob(resolve, 'image/png'));

async function withPdf(bytes, run) {
  const task = getDocument({ data: bytes.slice(), isEvalSupported: false, useSystemFonts: true,
    disableFontFace: false, verbosity: 0 });
  try { return await run(await task.promise); }
  finally { await task.destroy(); }
}

export async function loadTemplate(file) {
  checkFile(file);
  const bytes = new Uint8Array(await file.arrayBuffer());
  await checkTemplate(bytes);
  const preview = await withPdf(bytes, async pdf => png(await render(await pdf.getPage(1))));
  return { bytes, preview };
}

export async function loadSampleFormFile() {
  const response = await fetch(sampleFormUrl);
  if (!response.ok) throw new Error('Could not load sample registration form.pdf');
  const blob = await response.blob();
  return new File([blob], 'registration form.pdf', { type: 'application/pdf' });
}

async function renderForScan(page) {
  const size = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: 1500 / Math.max(size.width, size.height) });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  await page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport }).promise;
  const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
  return dataUrl.split(',')[1];
}

export async function loadAnyPdf(file) {
  checkFile(file);
  if (!isPdf(file)) throw new Error('Select a PDF file.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const calibrated = await isFixedTemplate(bytes);
  return withPdf(bytes, async pdf => {
    const pageImages = [];
    const maxScanPages = Math.min(pdf.numPages, 12);
    for (let n = 1; n <= maxScanPages; n++) {
      const base64 = await renderForScan(await pdf.getPage(n));
      pageImages.push({ page: n, mimeType: 'image/jpeg', base64 });
    }
    const preview = await png(await render(await pdf.getPage(1)));
    return {
      bytes,
      name: file.name,
      numPages: pdf.numPages,
      pageImages,
      preview,
      isCalibratedTemplate: calibrated,
    };
  });
}

export async function renderApplication(bytes, includeAllPages = false) {
  return withPdf(bytes, async pdf => {
    const pages = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      if (includeAllPages || n !== 3) pages.push(await render(await pdf.getPage(n)));
    }
    return pages;
  });
}

export const renderAllPdfPages = bytes => renderApplication(bytes, true);

export async function scanId(file, slot, status, showPreview) {
  checkFile(file);
  let worker;
  const recognize = async image => {
    if (!worker) {
      worker = await new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('OCR setup timed out.')), 20000);
        const failed = () => { clearTimeout(timeout); reject(new Error('Local OCR failed to initialize.')); };
        createWorker('eng+kan', 1, {
          workerPath: ocrWorker, corePath: core, langPath: new URL('/ocr/', location.origin).href,
          cacheMethod: 'none', workerBlobURL: false,
          logger: ({ status: step, progress }) => status(`${step} ${Math.round(progress * 100)}%`),
          errorHandler: failed,
        }).then(instance => { clearTimeout(timeout); resolve(instance); }, failed);
      });
    }
    const { data } = await worker.recognize(image);
    return extractCandidates(data.text, slot, Math.round(data.confidence));
  };
  try {
    if (!isPdf(file)) {
      showPreview(file);
      return await recognize(file);
    }
    return await withPdf(new Uint8Array(await file.arrayBuffer()), async pdf => {
      if (pdf.numPages > 4) throw new Error('Upload an ID PDF with four pages or fewer.');
      const candidates = [];
      for (let i = 1; i <= pdf.numPages; i++) {
        const page = await pdf.getPage(i);
        const content = await page.getTextContent();
        const text = content.items.map(item => item.str + (item.hasEOL ? '\n' : ' ')).join('');
        let canvas;
        if (i === 1) {
          canvas = await render(page);
          showPreview(await png(canvas));
        }
        const embedded = extractCandidates(text, slot);
        candidates.push(...embedded);
        const hasIdentityText = embedded.some(candidate => ['name', 'address', 'aadhaar', 'cardNo', 'dob'].includes(candidate.id));
        if (!hasIdentityText) candidates.push(...await recognize(canvas || await render(page)));
      }
      return candidates;
    });
  } finally { if (worker) await worker.terminate(); }
}
