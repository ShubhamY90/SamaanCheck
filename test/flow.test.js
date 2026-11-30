import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCommand } from '../src/parse.js';
import { buildRows, assess, canApprove, applyToInventory, parseInvoice } from '../src/reconcile.js';
import { PO } from '../src/data.js';

const run = (text, invoice) => buildRows(PO, parseCommand(text, PO.lines), invoice);
const DEMO = 'Invoice mein 50 Bosch switches hain. 48 mile. Do cartons damaged hain. Baaki sab theek hai.';

test('demo command: shortage, cartons need units, rest assumed OK', () => {
  const [bosch, mcb, socket] = run(DEMO);
  assert.equal(bosch.invoiced, 50);
  assert.equal(bosch.received, 48);
  assert.equal(bosch.damagedCartons, 2);
  assert.equal(bosch.damaged, null);
  assert.equal(mcb.received, 20);
  assert.equal(socket.received, 30);
  assert.equal(canApprove([bosch, mcb, socket]), false);
});

test('same command without punctuation', () => {
  const [bosch] = run('invoice mein 50 bosch switches hain 48 mile do cartons damaged hain baaki sab theek hai');
  assert.deepEqual([bosch.invoiced, bosch.received, bosch.damagedCartons], [50, 48, 2]);
});

test('Devanagari transcript', () => {
  const [bosch, mcb] = run('इनवॉइस में ५० बॉश स्विच हैं। ४८ मिले। दो कार्टन डैमेज हैं। बाकी सब ठीक है।');
  assert.deepEqual([bosch.invoiced, bosch.received, bosch.damagedCartons], [50, 48, 2]);
  assert.equal(mcb.received, 20);
});

test('English, multiple products', () => {
  const [bosch, mcb, socket] = run('Received 48 Bosch switches, 3 damaged. Havells MCB 2 missing. Anchor sockets received thirty two.');
  assert.deepEqual([bosch.received, bosch.damaged], [48, 3]);
  assert.equal(mcb.received, 18);
  assert.equal(socket.received, 32);
  assert.equal(assess(socket).excess, 2);
});

test('"me se" total and negated damage', () => {
  const [bosch] = run('Bosch switch 50 me se 48 mile aur koi damage nahi');
  assert.deepEqual([bosch.invoiced, bosch.received, bosch.damaged], [50, 48, 0]);
});

test('"do" as an English verb is not a number', () => {
  const parsed = parseCommand('do check the bosch switches', PO.lines);
  assert.deepEqual(parsed.lines, {});
});

test('uncounted lines stay unresolved without "baaki theek"', () => {
  const rows = run('Bosch switches 50 mile');
  assert.equal(rows[1].received, null);
  assert.equal(canApprove(rows), false);
});

test('a number with no product raises a warning', () => {
  assert.equal(parseCommand('48 mile', PO.lines).warnings.length, 1);
});

test('inventory takes accepted units only', () => {
  const rows = run(DEMO);
  rows[0].damaged = 4;
  assert.equal(assess(rows[0]).short, 2);
  assert.equal(applyToInventory({ bosch: 10 }, rows).bosch, 54);
});

test('impossible counts block approval', () => {
  const rows = run(DEMO);
  rows[0].damaged = 99;
  assert.equal(canApprove(rows), false);
  assert.throws(() => applyToInventory({}, rows));
});

test('invoice text quantities, ignoring ratings and prices', () => {
  const text = '1  Bosch 6A modular switch   50   120.00\n2  Havells MCB 32A  Qty: 20\n3  Anchor socket 30 pcs 85.00';
  assert.deepEqual(parseInvoice(text, PO.lines), { bosch: 50, mcb: 20, socket: 30 });
});

test('shortage shows before damaged units are entered', () => {
  const [bosch] = run(DEMO);
  assert.equal(assess(bosch).short, 2);
  assert.ok(assess(bosch).flags.includes('Short 2'));
});
