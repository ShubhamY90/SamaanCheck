// Serves the dashboard and keeps the API key on the server side.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { extractGemini, transcribeGemini } from './src/gemini.js';
import { PO } from './src/data.js';

// Only these files are public, so .env and server code are never served.
const FILES = {
  '/': ['index.html', 'text/html'],
  '/styles.css': ['styles.css', 'text/css'],
  '/bills.html': ['bills.html', 'text/html'],
  '/prices.html': ['prices.html', 'text/html'],
  ...Object.fromEntries(['app', 'fx', 'parse', 'reconcile', 'data', 'record', 'history', 'money', 'export', 'ui', 'bills', 'prices', 'dictate']
    .map((n) => [`/src/${n}.js`, [`src/${n}.js`, 'text/javascript']])),
};

const geminiKeyFrom = (env) => {
  const key = env.GEMINI_API_KEY?.trim();
  return key && !key.startsWith('your-') ? key : null;
};

// Speech to text needs a Gemini key; without one the browser's own recognition is used.
export function pickTranscriber(env = process.env) {
  const key = geminiKeyFrom(env);
  const vocabulary = [...PO.lines.map((l) => l.name), 'Bosch', 'Havells', 'Anchor', 'MCB', 'carton', 'damaged', 'invoice'];
  return key && ((audio) => transcribeGemini(key, audio, vocabulary));
}

// Gemini when its key is filled in; otherwise the page falls back to offline rules.
export function pickProvider(env = process.env) {
  const geminiKey = geminiKeyFrom(env);
  if (geminiKey) {
    return { name: 'Gemini', run: (transcript) => extractGemini(geminiKey, transcript, PO.lines) };
  }
  return { name: 'AI model', run: async () => { throw new Error('No Gemini key set'); } };
}

function send(res, status, body, type = 'application/json') {
  res.writeHead(status, { 'Content-Type': `${type}; charset=utf-8`, 'Cache-Control': 'no-store' });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
}

async function readJson(req, limit = 10_000) {
  let body = '';
  for await (const chunk of req.setEncoding('utf8')) {
    body += chunk;
    if (body.length > limit) throw new Error('too large');
  }
  return JSON.parse(body);
}

export function createApp(provider = pickProvider(), transcribe = pickTranscriber()) {
  return createServer(async (req, res) => {
    // Rejects other hostnames pointed at this machine, which could spend the API key.
    if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host ?? '')) return send(res, 403, { error: 'Forbidden' });
    const { pathname } = new URL(req.url, 'http://localhost');

    if (req.method === 'GET' && pathname === '/api/voice') return send(res, 200, { available: Boolean(transcribe) });

    if (req.method === 'POST' && pathname === '/api/transcribe') {
      if (!req.headers['content-type']?.startsWith('application/json')) return send(res, 415, { error: 'Send JSON' });
      if (!transcribe) return send(res, 503, { error: 'No Gemini key set' });
      let audio;
      try {
        // Two minutes of 16 kHz WAV is about 5.2 million base64 characters.
        ({ audio } = await readJson(req, 6_000_000));
      } catch {
        return send(res, 400, { error: 'Invalid or too long recording' });
      }
      if (typeof audio !== 'string' || !/^UklGR[A-Za-z0-9+/]+=*$/.test(audio)) return send(res, 400, { error: 'Expected WAV audio' });
      try {
        return send(res, 200, { text: await transcribe(audio) });
      } catch (error) {
        console.error('Transcription failed:', error.message);
        // Passed through so the page can switch to browser voice.
        if (error.status === 429) return send(res, 429, { error: 'Gemini voice limit reached' });
        return send(res, 502, { error: 'Transcription failed (see server log)' });
      }
    }

    if (req.method === 'POST' && pathname === '/api/parse') {
      // Requiring JSON forces a preflight for cross-site requests, which is never granted.
      if (!req.headers['content-type']?.startsWith('application/json')) return send(res, 415, { error: 'Send JSON' });
      let transcript;
      try {
        ({ transcript } = await readJson(req));
      } catch {
        return send(res, 400, { error: 'Invalid request' });
      }
      if (typeof transcript !== 'string' || !transcript.trim() || transcript.length > 4000) {
        return send(res, 400, { error: 'Transcript must be 1 to 4000 characters' });
      }
      try {
        return send(res, 200, { ...(await provider.run(transcript)), provider: provider.name });
      } catch (error) {
        console.error(`${provider.name} extraction failed:`, error.message);
        return send(res, 502, { error: `${provider.name} unavailable (see server log)` });
      }
    }

    const file = req.method === 'GET' && Object.hasOwn(FILES, pathname) && FILES[pathname];
    if (!file) return send(res, 404, { error: 'Not found' });
    send(res, 200, await readFile(new URL(file[0], import.meta.url)), file[1]);
  });
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT) || 5173;
  const provider = pickProvider();
  createApp(provider).listen(port, '127.0.0.1', () => console.log(`SamaanCheck on http://127.0.0.1:${port} using ${provider.name}`));
}
