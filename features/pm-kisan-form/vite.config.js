import { createReadStream, existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import localSpeech from './speech/plugin.js';

const projectDir = fileURLToPath(new URL('.', import.meta.url));
const repoRootDir = resolve(projectDir, '../..');

const modelFiles = Object.fromEntries(['eng', 'kan'].map(lang => [
  `/ocr/${lang}.traineddata.gz`,
  new URL(`./node_modules/@tesseract.js-data/${lang}/4.0.0_best_int/${lang}.traineddata.gz`, import.meta.url),
]));

export default defineConfig(({ mode }) => {
  const rootEnv = loadEnv(mode, repoRootDir, ['VITE_', 'GEMINI_']);
  const localEnv = loadEnv(mode, projectDir, ['VITE_', 'GEMINI_']);

  const viteGeminiKey = (
    process.env.VITE_GEMINI_API_KEY ||
    localEnv.VITE_GEMINI_API_KEY ||
    rootEnv.VITE_GEMINI_API_KEY ||
    ''
  ).trim();
  const geminiKey = (
    process.env.GEMINI_API_KEY ||
    localEnv.GEMINI_API_KEY ||
    rootEnv.GEMINI_API_KEY ||
    ''
  ).trim();

  const resolvedEnvDir = existsSync(resolve(projectDir, '.env')) ||
    existsSync(resolve(projectDir, '.env.local'))
    ? projectDir
    : repoRootDir;

  return {
    root: projectDir,
    envDir: resolvedEnvDir,
    envPrefix: ['VITE_', 'GEMINI_'],
    define: {
      'import.meta.env.VITE_GEMINI_API_KEY': JSON.stringify(viteGeminiKey),
      'import.meta.env.GEMINI_API_KEY': JSON.stringify(geminiKey),
    },
    plugins: [localSpeech, {
      name: 'local-ocr-language-assets',
      configureServer(server) {
        server.middlewares.use((request, response, next) => {
          const file = modelFiles[request.url];
          if (!file) return next();
          response.setHeader('Content-Type', 'application/gzip');
          createReadStream(file).on('error', next).pipe(response);
        });
      },
      async generateBundle() {
        for (const [route, file] of Object.entries(modelFiles)) {
          this.emitFile({ type: 'asset', fileName: route.slice(1), source: await readFile(file) });
        }
      },
    }],
  };
});
