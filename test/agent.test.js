// Uses a stand-in for the model: these check our code, not how well speech is understood.
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyHeard, command, compare, newDraft, nextQuestion, parseOffline, totals } from '../src/voicebill.js';
import { checkHeard, understandCommand, readBill } from '../src/assistant.js';
import { createApp } from '../server.js';

const item = (name, more = {}) => ({ name, promised: null, delivered: null, damaged: null, price: null, remove: false, ...more });
const heard = (...items) => ({ supplier: null, gstPercent: null, paid: null, items, warnings: [] });

test('asks for what is missing, then pays only for good units', () => {
  let { draft, said } = applyHeard(newDraft(), heard(item('Bosch switch', { promised: 50, delivered: 48 })));
  assert.match(said, /promised 50, delivered 48/);
  assert.equal(nextQuestion(draft).field, 'price');
  ({ draft } = applyHeard(draft, parseOffline('120 rupees', nextQuestion(draft))));
  ({ draft } = applyHeard(draft, heard(item('bosch switches', { damaged: 3 }))));
  assert.equal(draft.items.length, 1);
  assert.equal(nextQuestion(draft).field, 'supplier');
  const t = totals(draft);
  assert.equal(t.payable, 45 * 12000);
  assert.equal(t.lines[0].redeliver, 5);
});

test('extra units are not paid for and items can be removed', () => {
  const { draft } = applyHeard(newDraft(), heard(item('MCB', { promised: 10, delivered: 12, price: 100 })));
  assert.equal(totals(draft).payable, 100000);
  assert.equal(totals(draft).lines[0].extra, 2);
  assert.equal(applyHeard(draft, heard(item('MCB', { remove: true }))).draft.items.length, 0);
});

test('short commands, and sentences that are not commands', () => {
  assert.equal(command('Create a new bill.'), 'new');
  assert.equal(command('Haan'), 'yes');
  assert.equal(command('download PDF'), 'pdf');
  assert.equal(command('50 switches promised, save 2'), null);
});

test('offline phrasing', () => {
  const { items } = parseOffline('switch, promised 50, delivered 48, damaged 2, price 120', null);
  assert.deepEqual(items, [{ name: 'switch', promised: 50, delivered: 48, damaged: 2, price: 120 }]);
});

test('offline phrasing with the number first', () => {
  const { items } = parseOffline('50 Bosch switches promised, 48 delivered, 2 damaged, 120 rupees each', null);
  assert.deepEqual(items, [{ name: 'Bosch switches', promised: 50, delivered: 48, damaged: 2, price: 120 }]);
  assert.equal(parseOffline('Havells MCB 20 promised and 20 delivered', null).items[0].name, 'Havells MCB');
  assert.equal(parseOffline('fan promised 2 delivered 2 price 1,200', null).items[0].price, 1200);
});

test('differences from the supplier bill', () => {
  const { draft } = applyHeard(newDraft(), heard(item('Bosch switch', { promised: 50, delivered: 48, price: 120 })));
  const problems = compare(draft, { total: 6500, lines: [{ name: 'Switch Bosch 6A', match: 'Bosch switch', quantity: 50, price: 130 }] });
  assert.equal(problems.length, 3);
});

test('bad model numbers are rejected', () => {
  assert.throws(() => checkHeard(heard(item('x', { promised: -1 }))));
  assert.throws(() => checkHeard(heard(item('x', { delivered: 1.5 }))));
});

const reply = (data) => async (url, options) => {
  reply.sent = JSON.parse(options.body);
  return Response.json({ status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'text', text: JSON.stringify(data) }] }] });
};

test('model requests', async () => {
  const result = await understandCommand('k', { utterance: 'x', items: [], question: '' }, reply(heard(item('Fan', { promised: 2 }))));
  assert.equal(result.items[0].promised, 2);
  await readBill('k', { data: 'AAAA', mimeType: 'image/jpeg', names: [] }, reply({ supplier: null, total: null, lines: [] }));
  assert.equal(reply.sent.input[0].type, 'image');
  assert.equal(reply.sent.store, false);
});

test('server checks agent requests', async (t) => {
  const agent = { understand: async () => heard(), readBill: async () => ({}) };
  const server = createApp({}, null, agent).listen(0, '127.0.0.1');
  t.after(() => server.close());
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (path, body) => fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  assert.equal((await post('/api/agent', { utterance: 'hi', items: [], question: '' })).status, 200);
  assert.equal((await post('/api/agent', { utterance: '', items: [], question: '' })).status, 400);
  assert.equal((await post('/api/read-bill', { data: 'AAAA', mimeType: 'text/html', names: [] })).status, 400);
  assert.equal((await fetch(`${base}/agent.html`)).status, 200);
  assert.equal((await fetch(`${base}/src/assistant.js`)).status, 404);
});
