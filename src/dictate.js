// Dictation for any text box: Gemini transcription when available, otherwise browser voice.
import { startRecording } from './record.js';

function listenInBrowser() {
  const Recognition = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
  if (!Recognition) throw new Error('Browser voice needs Chrome or Edge. Please type instead.');
  const session = Object.assign(new Recognition(), { lang: 'en-IN', continuous: true, interimResults: true });
  let heard = '';
  let failure = null;
  const text = new Promise((resolve, reject) => {
    session.onresult = (e) => { heard = Array.from(e.results, (r) => r[0].transcript.trim()).join(' '); };
    session.onerror = (e) => { failure = e.error; };
    session.onend = () => (failure && !heard ? reject(new Error(`Mic error: ${failure}`)) : resolve(heard));
  });
  session.start();
  return { stop: () => session.stop(), text, engine: 'browser' };
}

let geminiLimited = false;

/** Starts listening. Call stop() when done; `text` resolves to what was said. */
export async function dictate() {
  const { available } = await fetch('/api/voice').then((r) => r.json()).catch(() => ({ available: false }));
  if (!available || geminiLimited) return listenInBrowser();
  const recording = await startRecording();
  const text = recording.audio.then(async (audio) => {
    const response = await fetch('/api/transcribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ audio }),
      signal: AbortSignal.timeout(60_000),
    });
    const body = await response.json();
    if (response.status === 429) {
      geminiLimited = true;
      throw new Error(`${body.error}. Press Speak again to use browser voice.`);
    }
    if (!response.ok) throw new Error(body.error);
    return body.text;
  });
  return { stop: recording.stop, text, engine: 'Gemini' };
}
