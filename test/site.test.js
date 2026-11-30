// A stand-in for the site: these never touch the real one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { applyHeard, command, newDraft, nextQuestion, orderRequest, parseOrderOffline } from '../src/voicebill.js';
import { createOrder, orderBody } from '../src/site.js';
import { createApp, pickProvider } from '../server.js';

test('spoken list becomes the order the site expects', () => {
  let { draft } = applyHeard(newDraft('order'), parseOrderOffline('50 taps at 80 rupees, 40 washers and wire 3 coils', null));
  assert.equal(nextQuestion(draft).field, 'supplier');
  ({ draft } = applyHeard(draft, parseOrderOffline('Gupta Hardware', nextQuestion(draft))));
  assert.equal(nextQuestion(draft), null);
  assert.deepEqual(orderRequest(draft), { supplierName: 'Gupta Hardware', lines: [
    { name: 'taps', qty: 50, unit: 'pcs', price: 80 },
    { name: 'washers', qty: 40, unit: 'pcs' },
    { name: 'wire', qty: 3, unit: 'coils' },
  ] });
  assert.equal(command('new purchase order'), 'neworder');
  assert.equal(command('create a new bill'), 'new');
});

test('bad orders are refused', () => {
  assert.equal(orderBody({ supplierName: 'A', lines: [{ name: 'x', qty: 0 }] }), null);
  assert.equal(orderBody({ supplierName: '', lines: [{ name: 'x', qty: 1 }] }), null);
});

const site = (listed) => async (url) => Response.json(url.endsWith('/orders')
  ? { poNo: 'PO-9' }
  : { orders: listed ? [{ po_no: 'PO-9', supplier_name: 'A' }] : [] });

test('only confirms an order it can read back', async () => {
  const order = orderBody({ supplierName: 'A', lines: [{ name: 'x', qty: 1 }] });
  assert.deepEqual(await createOrder(order, 'http://site', site(true)), { poNo: 'PO-9', confirmed: true });
  assert.deepEqual(await createOrder(order, 'http://site', site(false)), { poNo: 'PO-9', confirmed: false });
});

test('server passes an order on to the site', async (t) => {
  const listen = async (server) => {
    server.listen(0, '127.0.0.1');
    t.after(() => server.close());
    await new Promise((resolve) => server.once('listening', resolve));
    return `http://127.0.0.1:${server.address().port}`;
  };
  const fake = await listen(createServer((req, res) => res.end(JSON.stringify({ poNo: 'PO-7', orders: [] }))));
  const app = await listen(createApp({}, null, null, fake));
  const post = (body) => fetch(`${app}/api/orders`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  assert.deepEqual(await (await post({ supplierName: 'A', lines: [{ name: 'x', qty: 2 }] })).json(), { poNo: 'PO-7', confirmed: false });
  assert.equal((await post({})).status, 400);
});

test('without any key the server still serves and says so', async (t) => {
  const server = createApp(pickProvider({}), null, null).listen(0, '127.0.0.1');
  t.after(() => server.close());
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  assert.equal((await fetch(base)).status, 200);
  const parsed = await fetch(`${base}/api/parse`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"transcript":"50 taps"}' });
  assert.equal(parsed.status, 503);
});
