import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import multer from 'multer';
import dotenv from 'dotenv';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(__dirname, '.env'), override: true });

const PORT = Number(process.env.EXPRESS_PORT || 3001);
const FASTAPI_URL = (process.env.FASTAPI_URL || 'http://127.0.0.1:8000').replace(/\/$/, '');
const OCR_SERVICE_URL = (process.env.OCR_SERVICE_URL || 'http://127.0.0.1:8001').replace(/\/$/, '');
const SCHEMES_PATH = path.join(__dirname, 'data', 'schemes.json');

const app = express();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024 } });

app.use(cors({ origin: ['http://localhost:5173', 'http://127.0.0.1:5173'] }));
app.use(express.json({ limit: '15mb' }));

function readSchemes() {
  if (!fs.existsSync(SCHEMES_PATH)) return [];
  const raw = JSON.parse(fs.readFileSync(SCHEMES_PATH, 'utf-8'));
  return raw.schemes || [];
}

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'gramsetu-express-gateway', stored_on_disk: false });
});

app.post('/api/match-form', (req, res) => {
  const query = String(req.body?.query || '').trim().toLowerCase();
  const language = String(req.body?.language || 'en-IN');
  const schemes = readSchemes();
  const scored = schemes
    .map(scheme => {
      let score = 0;
      if (scheme.id.toLowerCase() === query || query.includes(scheme.id.toLowerCase())) score += 10;
      if (query.includes(scheme.name.toLowerCase())) score += 8;
      for (const kw of scheme.keywords || []) {
        if (query.includes(kw.toLowerCase())) score += 2;
      }
      return { score, scheme };
    })
    .sort((a, b) => b.score - a.score);

  const matched = scored[0]?.score > 0 ? scored[0].scheme : null;
  res.json({
    query: req.body?.query || '',
    language,
    matched_scheme: matched,
    schemes: scored.map(item => item.scheme),
  });
});

app.post('/api/collect-form', (req, res) => {
  const id = String(req.body?.scheme_id || '').trim().toLowerCase();
  const scheme = readSchemes().find(s => s.id.toLowerCase() === id);
  if (!scheme) {
    res.status(404).json({ detail: `Scheme '${id}' not found.` });
    return;
  }
  const pdfPath = path.join(__dirname, 'data', scheme.official_pdf_path || '');
  const hasPdf = Boolean(scheme.official_pdf_path) && fs.existsSync(pdfPath);
  res.json({
    scheme,
    has_pdf: hasPdf,
    official_pdf_url: hasPdf ? `/api/official-pdf/${scheme.id}` : null,
  });
});

app.get('/api/official-pdf/:schemeId', (req, res) => {
  const id = String(req.params.schemeId || '').trim().toLowerCase();
  const scheme = readSchemes().find(s => s.id.toLowerCase() === id);
  if (!scheme || !scheme.official_pdf_path) {
    res.status(404).json({ detail: `Official PDF not found for '${id}'.` });
    return;
  }
  const pdfPath = path.join(__dirname, 'data', scheme.official_pdf_path);
  if (!fs.existsSync(pdfPath)) {
    res.status(404).json({ detail: 'PDF file missing on backend.' });
    return;
  }
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${scheme.id}_official.pdf"`);
  res.send(fs.readFileSync(pdfPath));
});

app.post('/api/check-mismatch', async (req, res) => {
  try {
    const upstream = await fetch(`${FASTAPI_URL}/api/check-mismatch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(req.body || {}),
    });
    const text = await upstream.text();
    res.status(upstream.status).type('application/json').send(text);
  } catch (err) {
    res.status(502).json({ detail: `FastAPI unreachable: ${err.message}` });
  }
});

app.post('/api/fill-official-pdf/:schemeId', async (req, res) => {
  const { schemeId } = req.params;
  const download = req.query.download ? `?download=${encodeURIComponent(req.query.download)}` : '';
  try {
    const upstream = await fetch(`${FASTAPI_URL}/api/fill-official-pdf/${encodeURIComponent(schemeId)}${download}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(req.body || {}),
    });
    if (!upstream.ok) {
      const errText = await upstream.text();
      res.status(upstream.status).send(errText);
      return;
    }
    const ct = upstream.headers.get('content-type') || 'application/json';
    res.setHeader('Content-Type', ct);
    const cd = upstream.headers.get('content-disposition');
    if (cd) res.setHeader('Content-Disposition', cd);
    res.send(Buffer.from(await upstream.arrayBuffer()));
  } catch (err) {
    res.status(502).json({ detail: `Failed to fill official PDF: ${err.message}` });
  }
});

async function forwardMultipart(req, res, targetUrl) {
  if (!req.file) {
    res.status(400).json({ detail: 'Missing file upload.' });
    return;
  }
  const form = new FormData();
  form.append('file', new Blob([req.file.buffer], { type: req.file.mimetype || 'application/octet-stream' }), req.file.originalname);
  if (req.body?.doc_type) form.append('doc_type', String(req.body.doc_type));
  try {
    const upstream = await fetch(targetUrl, { method: 'POST', body: form });
    const text = await upstream.text();
    res.status(upstream.status).type('application/json').send(text);
  } catch (err) {
    res.status(502).json({ detail: `OCR/PDF service unreachable: ${err.message}` });
  }
}

app.post('/ocr', upload.single('file'), (req, res) => forwardMultipart(req, res, `${OCR_SERVICE_URL}/ocr`));
app.post('/api/ocr', upload.single('file'), (req, res) => forwardMultipart(req, res, `${OCR_SERVICE_URL}/ocr`));
app.post('/inspect-pdf', upload.single('file'), (req, res) => forwardMultipart(req, res, `${OCR_SERVICE_URL}/inspect-pdf`));

app.post('/fill-pdf', async (req, res) => {
  const download = req.query.download ? `?download=${encodeURIComponent(req.query.download)}` : '';
  try {
    const upstream = await fetch(`${OCR_SERVICE_URL}/fill-pdf${download}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(req.body || {}),
    });
    res.status(upstream.status);
    res.setHeader('Content-Type', upstream.headers.get('content-type') || 'application/json');
    res.send(Buffer.from(await upstream.arrayBuffer()));
  } catch (err) {
    res.status(502).json({ detail: `PDF service unreachable: ${err.message}` });
  }
});

app.use(['/api/match', '/api/notify'], async (req, res) => {
  try {
    const upstream = await fetch(`${FASTAPI_URL}${req.originalUrl}`, {
      method: req.method,
      headers: { 'Content-Type': 'application/json' },
      body: ['GET', 'HEAD'].includes(req.method) ? undefined : JSON.stringify(req.body || {}),
    });
    const text = await upstream.text();
    res.status(upstream.status).type('application/json').send(text);
  } catch (err) {
    res.status(502).json({ detail: `FastAPI backend unreachable: ${err.message}` });
  }
});

const distDir = path.join(__dirname, '..', 'frontend', 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('/scheme-assistant', (_req, res) => res.sendFile(path.join(distDir, 'index.html')));
}

app.listen(PORT, '127.0.0.1', () => {
  console.log(`[GramSetu Express] Gateway listening on http://127.0.0.1:${PORT} (FastAPI=${FASTAPI_URL}, OCR=${OCR_SERVICE_URL})`);
});
