import { synthesize } from './engine.js';

function install(server) {
  server.middlewares.use('/local-speech', async (req, res) => {
    const host = req.headers.host;
    if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host) ||
        req.headers.origin !== 'http://' + host || req.method !== 'POST') {
      res.writeHead(403).end();
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    try {
      const url = new URL(req.url, 'http://localhost');
      const rawLang = url.searchParams.get('lang') || '';
      const lang = rawLang.split('-')[0].toLowerCase();
      if (!['en', 'kn', 'hi', 'te'].includes(lang)) {
        res.writeHead(400).end();
        return;
      }
      let size = 0;
      const chunks = [];
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 8000) {
          res.writeHead(413).end();
          return;
        }
        chunks.push(chunk);
      }
      const body = Buffer.concat(chunks);
      if (url.pathname === '/speak' && body.length < 8000) {
        const wav = await synthesize(body.toString(), lang);
        res.writeHead(200, { 'Content-Type': 'audio/wav' }).end(wav);
      } else {
        res.writeHead(400).end();
      }
    } catch (error) {
      res.writeHead(503).end(error?.message || 'Speech synthesis unavailable.');
    }
  });
}

export default { name: 'gramsetu-local-speech', configureServer: install, configurePreviewServer: install };
