import test from 'node:test';
import assert from 'node:assert/strict';
import { settle, dealerMessage, priceChanges, nextStep } from '../src/money.js';
import { toCsv, makePdf } from '../src/export.js';
import { QUOTES, PAST_BILLS, GST_PERCENT } from '../src/history.js';

const quote = { id: 'Q', prices: { bosch: 12000 } };
const bill = (extra = {}) => ({ id: 'B', date: '2026-11-30', paid: 0,
  lines: [{ id: 'bosch', ordered: 50, billedQty: 50, received: 48, damaged: 4, billedPrice: 12500 }], ...extra });

test('unpaid bill: pay for good units at the quoted price', () => {
  const s = settle(bill(), quote, 18);
  assert.equal(s.billedTotal, 737500);
  assert.equal(s.payableTotal, 623040); // 44 x 120.00 + 18%
  assert.equal(s.balance, 623040);
  assert.equal(s.lines[0].redeliver, 6);
  assert.equal(s.status, 'Not paid');
});

test('already paid in full: dealer owes the difference', () => {
  const s = settle(bill({ paid: 737500 }), quote, 18);
  assert.equal(s.balance, -114460);
  assert.equal(s.status, 'Dealer owes you');
  assert.match(nextStep(s), /refund or credit note/);
  const message = dealerMessage(bill(), s, 'Dealer', { bosch: 'Bosch switch' });
  assert.match(message, /redeliver:\n- Bosch switch: 6 unit/);
  assert.match(message, /collect:\n- Bosch switch: 4 unit/);
  assert.match(message, /billed Rs 125\.00, quoted Rs 120\.00/);
});

test('extra units are not paid for', () => {
  const s = settle(bill({ lines: [{ id: 'bosch', ordered: 50, billedQty: 52, received: 52, damaged: 0, billedPrice: 12000 }] }), quote, 0);
  assert.equal(s.payableTotal, 600000);
  assert.equal(s.lines[0].extra, 2);
});

test('sample records are consistent', () => {
  const [first] = PAST_BILLS;
  const s = settle(first, QUOTES.find((q) => q.id === first.quote), GST_PERCENT);
  assert.equal(s.status, 'Settled');
});

test('price changes are measured against the previous quotation', () => {
  const rows = priceChanges(QUOTES, 'mcb');
  assert.deepEqual(rows.map((r) => r.change), [null, -1000, 2500]);
});

test('CSV escapes commas and neutralises formulas', () => {
  assert.equal(toCsv([['a,b', '=1+1', -5, '-12.50']]), '"a,b",\'=1+1,-5,-12.50');
});

test('PDF has valid offsets, pages and escaping', () => {
  const pdf = makePdf(['(x) \\ ₹5 नमस्ते', ...Array(100).fill('line')]);
  assert.ok(pdf.startsWith('%PDF-1.4') && pdf.endsWith('%%EOF'));
  assert.match(pdf, /\/Count 3/);
  assert.ok(/^[\x00-\x7f]*$/.test(pdf));
  const xref = Number(pdf.match(/startxref\n(\d+)/)[1]);
  assert.equal(pdf.slice(xref, xref + 4), 'xref');
});
