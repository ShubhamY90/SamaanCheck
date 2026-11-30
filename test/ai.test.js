// Uses a stand-in client: these check our code, not the model's accuracy.
import test from 'node:test';
import assert from 'node:assert/strict';
import { toParsed } from '../src/extract.js';
import { createApp, pickProvider } from '../server.js';
import { extractGemini, transcribeGemini } from '../src/gemini.js';
import { encodeWav } from '../src/record.js';
import { buildRows } from '../src/reconcile.js';
import { PO } from '../src/data.js';

const line = { id: 'bosch', invoiced: 50, received: 48, damaged: null, damagedCartons: 2, short: null, extra: null, ok: false };
const answer = { lines: [line], restOk: true, warnings: [] };
test('model answer flows into reconciliation', () => {
  const [bosch, mcb] = buildRows(PO, toParsed(answer, PO.lines));
  assert.deepEqual([bosch.received, bosch.damaged, bosch.damagedCartons], [48, null, 2]);
  assert.equal(mcb.received, 20);
});

test('bad model answers are rejected', () => {
  assert.throws(() => toParsed({ ...answer, lines: [{ ...line, received: -1 }] }, PO.lines));
  assert.throws(() => toParsed({ ...answer, lines: [{ ...line, id: 'other' }] }, PO.lines));
  assert.throws(() => toParsed({ ...answer, lines: [line, line] }, PO.lines));
});

test('server: parses, hides private files, reports failure', async (t) => {
  let broken = false;
  const run = async () => {
    if (broken) throw new Error('boom');
    return toParsed(answer, PO.lines);
  };
  const server = createApp({ name: 'Test', run }).listen(0, '127.0.0.1');
  t.after(() => server.close());
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (body, type = 'application/json') =>
    fetch(`${base}/api/parse`, { method: 'POST', headers: { 'Content-Type': type }, body });

  assert.equal((await (await post('{"transcript":"48 mile"}')).json()).lines.bosch.received, 48);
  assert.equal((await post('{"transcript":""}')).status, 400);
  assert.equal((await post('{}', 'text/plain')).status, 415);
  assert.equal((await fetch(`${base}/`)).status, 200);
  for (const path of ['/.env', '/server.js', '/src/gemini.js', '/constructor']) {
    assert.equal((await fetch(base + path)).status, 404, path);
  }
  broken = true;
  t.mock.method(console, 'error', () => {});
  assert.equal((await post('{"transcript":"48 mile"}')).status, 502);
});

test('Gemini reply is read, and failures are rejected', async () => {
  const reply = (status, ok = true) => async (url, options) => {
    assert.equal(options.headers['x-goog-api-key'], 'k');
    assert.ok(!url.includes('key='));
    const steps = [{ type: 'model_output', content: [{ type: 'text', text: JSON.stringify(answer) }] }];
    return { ok, status: ok ? 200 : 400, json: async () => ({ status, steps }) };
  };
  assert.equal((await extractGemini('k', 'x', PO.lines, reply('completed'))).lines.bosch.received, 48);
  await assert.rejects(extractGemini('k', 'x', PO.lines, reply('incomplete')));
  await assert.rejects(extractGemini('k', 'x', PO.lines, reply('completed', false)));
});

test('placeholder Gemini key is not used', () => {
  assert.equal(pickProvider({ GEMINI_API_KEY: 'your-gemini-api-key-here' }).name, 'AI model');
  assert.equal(pickProvider({ GEMINI_API_KEY: 'abc' }).name, 'Gemini');
});

test('busy Gemini model falls back to the backup; bad key does not retry', async (t) => {
  t.mock.method(console, 'warn', () => {});
  const calls = [];
  const fetcher = (first) => async (url, options) => {
    calls.push(JSON.parse(options.body).model);
    if (calls.length === 1) return { ok: false, status: first, json: async () => ({}) };
    const steps = [{ type: 'model_output', content: [{ type: 'text', text: JSON.stringify(answer) }] }];
    return { ok: true, status: 200, json: async () => ({ status: 'completed', steps }) };
  };
  await extractGemini('k', 'x', PO.lines, fetcher(503));
  assert.deepEqual(calls, ['gemini-3.8-flash', 'gemini-3.6-flash']);
  calls.length = 0;
  await assert.rejects(extractGemini('k', 'x', PO.lines, fetcher(403)));
  assert.equal(calls.length, 1);
});

test('recording is a valid WAV and the transcribe endpoint checks input', async (t) => {
  const wav = Buffer.from(encodeWav(new Float32Array([0, 1, -1])));
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
  assert.equal(wav.readUInt32LE(24), 16000);
  assert.equal(wav.length, 50);
  const server = createApp({ name: 'Test' }, async () => '48 mile').listen(0, '127.0.0.1');
  t.after(() => server.close());
  await new Promise((resolve) => server.once('listening', resolve));
  const post = (audio) => fetch(`http://127.0.0.1:${server.address().port}/api/transcribe`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ audio }),
  });
  assert.equal((await (await post(wav.toString('base64'))).json()).text, '48 mile');
  assert.equal((await post('not audio')).status, 400);
});

test('a Gemini voice limit reaches the page as 429', async (t) => {
  t.mock.method(console, 'error', () => {});
  const limited = async () => ({ ok: false, status: 429, json: async () => ({}) });
  const server = createApp({ name: 'Test' }, (audio) => transcribeGemini('k', audio, [], limited)).listen(0, '127.0.0.1');
  t.after(() => server.close());
  await new Promise((resolve) => server.once('listening', resolve));
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/transcribe`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ audio: Buffer.from(encodeWav(new Float32Array(4))).toString('base64') }),
  });
  assert.equal(response.status, 429);
});
