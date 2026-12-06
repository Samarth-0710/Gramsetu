import { createReadStream, existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import localSpeech from '../features/pm-kisan-form/speech/plugin.js';

const frontendDir = fileURLToPath(new URL('.', import.meta.url));
const repoRootDir = resolve(frontendDir, '..');
const pmKisanDir = resolve(repoRootDir, 'features/pm-kisan-form');

function resolveOcrFile(lang) {
  const rel = `node_modules/@tesseract.js-data/${lang}/4.0.0_best_int/${lang}.traineddata.gz`;
  const inFrontend = resolve(frontendDir, rel);
  if (existsSync(inFrontend)) return inFrontend;
  return resolve(pmKisanDir, rel);
}

export default defineConfig(({ mode }) => {
  const rootEnv = loadEnv(mode, repoRootDir, ['VITE_', 'GEMINI_']);
  const pmEnv = loadEnv(mode, pmKisanDir, ['VITE_', 'GEMINI_']);
  const localEnv = loadEnv(mode, frontendDir, ['VITE_', 'GEMINI_']);

  const viteGeminiKey = (
    process.env.VITE_GEMINI_API_KEY ||
    localEnv.VITE_GEMINI_API_KEY ||
    pmEnv.VITE_GEMINI_API_KEY ||
    rootEnv.VITE_GEMINI_API_KEY ||
    ''
  ).trim();

  const geminiKey = (
    process.env.GEMINI_API_KEY ||
    localEnv.GEMINI_API_KEY ||
    pmEnv.GEMINI_API_KEY ||
    rootEnv.GEMINI_API_KEY ||
    ''
  ).trim();

  const resolvedEnvDir = existsSync(resolve(frontendDir, '.env'))
    ? frontendDir
    : existsSync(resolve(pmKisanDir, '.env'))
      ? pmKisanDir
      : repoRootDir;

  return {
    root: frontendDir,
    envDir: resolvedEnvDir,
    envPrefix: ['VITE_', 'GEMINI_'],
    publicDir: resolve(pmKisanDir, 'public'),
    define: {
      'import.meta.env.VITE_GEMINI_API_KEY': JSON.stringify(viteGeminiKey),
      'import.meta.env.GEMINI_API_KEY': JSON.stringify(geminiKey),
    },
    server: {
      host: '127.0.0.1',
      port: 5173,
      strictPort: true,
      fs: {
        allow: [repoRootDir],
      },
      proxy: {
        '/api': { target: 'http://127.0.0.1:8000', changeOrigin: true },
        '/inspect-pdf': { target: 'http://127.0.0.1:8000', changeOrigin: true },
        '/fill-pdf': { target: 'http://127.0.0.1:8000', changeOrigin: true },
      },
    },
    build: {
      rollupOptions: {
        input: {
          main: resolve(frontendDir, 'index.html'),
          voiceForm: resolve(frontendDir, 'voice-form.html'),
        },
      },
    },
    plugins: [
      react(),
      localSpeech,
      {
        name: 'gramsetu-ocr-traineddata',
        configureServer(server) {
          server.middlewares.use((request, response, next) => {
            if (request.url === '/ocr/eng.traineddata.gz' || request.url === '/ocr/kan.traineddata.gz') {
              const lang = request.url.includes('kan') ? 'kan' : 'eng';
              const filePath = resolveOcrFile(lang);
              if (!existsSync(filePath)) return next();
              response.setHeader('Content-Type', 'application/gzip');
              createReadStream(filePath).on('error', next).pipe(response);
              return;
            }
            next();
          });
        },
        async generateBundle() {
          for (const lang of ['eng', 'kan']) {
            const filePath = resolveOcrFile(lang);
            if (existsSync(filePath)) {
              this.emitFile({
                type: 'asset',
                fileName: `ocr/${lang}.traineddata.gz`,
                source: await readFile(filePath),
              });
            }
          }
        },
      },
    ],
  };
});
