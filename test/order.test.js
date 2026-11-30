import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCommand } from '../src/parse.js';
import { buildOrder, discover, invoiceExtras, newItem } from '../src/order.js';
import { buildRows, canApprove, parseInvoice, applyToInventory } from '../src/reconcile.js';
import { toParsed } from '../src/extract.js';
import { settle } from '../src/money.js';
import { PO, SAMPLE_COMMAND, SAMPLE_INVOICE } from '../src/data.js';

function offline(text, invoice = '') {
  const added = discover(text, PO.lines);
  const parsed = parseCommand(text, [...PO.lines, ...added]);
  const extras = invoiceExtras(invoice, PO.lines);
  const order = buildOrder(PO, parsed, added, parseInvoice(invoice, [...PO.lines, ...extras.map((e) => e.item)]), extras);
  return buildRows(order.po, parsed, order.invoiceQty);
}
const brief = (rows) => rows.map((r) => [r.name, r.ordered, r.received]);

test('any product, offline', () => {
  const rows = offline('50 taps, 40 washer');
  assert.deepEqual(brief(rows), [['taps', 50, 50], ['washer', 40, 40]]);
  assert.ok(canApprove(rows));
  assert.deepEqual(applyToInventory({}, rows), { 'x-tap': 50, 'x-washer': 40 });
});

test('invoice for new products shows the shortage', () => {
  const rows = offline('taps 45 mile aur washer 40 mile', '50 taps, 40 washer');
  assert.deepEqual(brief(rows), [['taps', 50, 45], ['washer', 40, 40]]);
});

test('the sample delivery is unchanged', () => {
  assert.deepEqual(discover(SAMPLE_COMMAND, PO.lines), []);
  assert.deepEqual(invoiceExtras(SAMPLE_INVOICE, PO.lines), []);
  assert.equal(offline(SAMPLE_COMMAND, SAMPLE_INVOICE).length, 3);
});

test('sample products and a new one together', () => {
  const rows = offline('Bosch switch 48 mile. 10 light switch mile. Baaki sab theek hai.');
  assert.deepEqual(rows.map((r) => r.name), ['Bosch switch', 'Havells MCB', 'Anchor socket', 'light switch']);
  assert.equal(rows[0].received, 48);
});

test('model answer with a product that is not on the order', () => {
  const line = (id, name, received) => ({ id, name, received, invoiced: null, damaged: null, damagedCartons: null, short: null, extra: null, ok: false });
  const parsed = toParsed({ lines: [line('other', 'Taps', 50)], restOk: false, warnings: [] }, PO.lines);
  const order = buildOrder(PO, parsed, parsed.newNames.map(newItem), {}, []);
  assert.deepEqual(brief(buildRows(order.po, parsed, {})), [['Taps', 50, 50]]);
});

test('no quotation: the rate has to be entered', () => {
  const bill = { lines: [{ id: 'x-tap', ordered: 5, billedQty: 5, received: 5, damaged: 0, billedPrice: 0 }] };
  assert.equal(settle(bill, { prices: {} }, 18).status, 'Rate needed');
  bill.lines[0].billedPrice = 1000;
  assert.equal(settle(bill, { prices: {} }, 18).payableTotal, 5900);
});

test('a bare count for a known product is a count', () => {
  assert.equal(parseCommand('50 bosch switches', PO.lines).lines.bosch.received, 50);
});
