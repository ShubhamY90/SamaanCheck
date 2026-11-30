import { PO } from './data.js';
import { PAST_BILLS, CURRENT_BILL, QUOTES, GST_PERCENT } from './history.js';
import { settle, nextStep, dealerMessage, rupees } from './money.js';
import { columns, downloadCsv, downloadPdf, downloadText } from './export.js';
import { $, el, table, button } from './ui.js';
import { dictate } from './dictate.js';

const PAYMENTS = 'samaancheck-payments';
const read = (key) => JSON.parse(localStorage.getItem(key) ?? 'null');
const edits = read(PAYMENTS) ?? {}; // { billId: { paid, prices: { itemId: paise } } }
const names = {
  ...Object.fromEntries(PO.lines.map((l) => [l.id, l.name])),
  ...read('samaancheck-v1')?.names,
};
const day = (value) => new Date(value).toLocaleDateString('en-CA'); // YYYY-MM-DD

function currentBill() {
  const approved = read('samaancheck-v1')?.approved;
  if (!approved) return null;
  const quote = QUOTES.find((q) => q.id === CURRENT_BILL.quote);
  return {
    ...CURRENT_BILL, date: day(approved.at), paid: 0,
    lines: approved.rows.map((r) => ({
      id: r.id, ordered: r.ordered, billedQty: r.invoiced ?? r.ordered, received: r.received,
      damaged: r.damaged, billedPrice: quote.prices[r.id] ?? 0, assumedQty: r.invoiced == null,
    })),
  };
}

const bills = () => [currentBill(), ...[...PAST_BILLS].reverse()].filter(Boolean).map((bill) => ({
  ...bill,
  paid: edits[bill.id]?.paid ?? bill.paid,
  lines: bill.lines.map((l) => ({ ...l, billedPrice: edits[bill.id]?.prices?.[l.id] ?? l.billedPrice })),
}));

const quoteFor = (bill) => QUOTES.find((q) => q.id === bill.quote);
const result = (bill) => settle(bill, quoteFor(bill), GST_PERCENT);
const selected = () => bills().find((b) => `#${b.id}` === location.hash) ?? bills()[0];

function save(id, change) {
  edits[id] = { ...edits[id], ...change };
  localStorage.setItem(PAYMENTS, JSON.stringify(edits));
  render();
}

const summaryRows = () => [
  ['Bill', 'Date', 'Billed', 'Payable', 'Paid', 'Balance', 'Status'],
  ...bills().map((b) => {
    const s = result(b);
    return [b.id, b.date, rupees(s.billedTotal), rupees(s.payableTotal), rupees(s.paid), rupees(s.balance), s.status];
  }),
];

const lineRows = (s) => [
  ['Item', 'Ordered', 'Billed qty', 'Good', 'Quoted', 'Billed rate', 'Payable', 'Redeliver'],
  ...s.lines.map((l) => [names[l.id], l.ordered, l.billedQty, l.accepted, l.quoted ? rupees(l.quotedPrice) : '—',
    rupees(l.billedPrice), rupees(l.payableAmount), l.redeliver]),
];

const billLines = (bill, s) => [
  `SamaanCheck - Bill ${bill.id} (demo data)`,
  `Date: ${bill.date}   Supplier: ${PO.supplier}   Quotation: ${bill.quote}`,
  '', ...columns(lineRows(s)), '',
  `Billed incl. ${GST_PERCENT}% GST: ${rupees(s.billedTotal)}`,
  `Payable incl. GST:        ${rupees(s.payableTotal)}`,
  `Paid:                     ${rupees(s.paid)}`,
  `Balance:                  ${rupees(s.balance)}  (${s.status})`,
  `Next step: ${nextStep(s)}`,
];

let voice = null; // { billId, stop } while listening or transcribing
let voiceNote = '';

async function toggleSpeak(billId, currentText) {
  if (voice) return voice.stop?.();
  voice = { billId };
  voiceNote = 'Starting microphone…';
  render();
  try {
    const session = await dictate();
    voice.stop = () => {
      voiceNote = 'Writing it down…';
      voice.stop = null;
      session.stop();
      render();
    };
    voiceNote = `Listening (${session.engine}). Press Stop when done.`;
    render();
    const said = (await session.text).trim();
    voiceNote = said ? 'Added. Check it before sending.' : 'No speech heard.';
    if (said) {
      // Keep anything typed while we were listening.
      const base = edits[billId]?.message ?? currentText;
      save(billId, { message: [base.trimEnd(), said].filter(Boolean).join('\n\n') });
    }
  } catch (error) {
    voiceNote = error.name === 'NotAllowedError' ? 'Microphone permission was refused.' : error.message;
  } finally {
    voice = null;
    render();
  }
}

function messageSection(bill, standard) {
  const saved = edits[bill.id]?.message; // undefined: standard text; '': removed
  const box = el('textarea', { rows: 14, value: saved ?? standard, className: 'message no-print' });
  box.setAttribute('aria-label', 'Message for the dealer');
  const printed = el('pre', { className: 'print-only' }, box.value);
  box.addEventListener('input', () => {
    edits[bill.id] = { ...edits[bill.id], message: box.value };
    localStorage.setItem(PAYMENTS, JSON.stringify(edits));
    printed.textContent = box.value;
  });
  const note = el('span', { role: 'status' }, voiceNote);
  const mine = voice?.billId === bill.id;
  const speak = button(mine ? (voice.stop ? '■ Stop' : 'Please wait…') : '🎙 Speak', () => toggleSpeak(bill.id, box.value), '');
  speak.disabled = Boolean(voice) && !(mine && voice.stop);
  return [
    el('h2', { className: 'sub' }, 'Message for the dealer'),
    el('p', { className: 'hint no-print' }, saved === undefined
      ? 'Speak to add your own words, or edit the text.'
      : 'You changed this message, so its amounts no longer update. Use "Standard message" to rebuild it.'),
    box,
    printed,
    el('div', { className: 'row no-print' },
      speak,
      button('Remove message', () => { voiceNote = ''; save(bill.id, { message: '' }); }),
      button('Standard message', () => { voiceNote = ''; save(bill.id, { message: undefined }); }),
      button('Copy message', async () => {
        try { await navigator.clipboard.writeText(box.value); note.textContent = 'Copied.'; }
        catch { note.textContent = 'Could not copy. Download it instead.'; }
      }),
      button('Download message', () => {
        if (box.value.trim()) downloadText(`${bill.id}-message`, box.value);
        else note.textContent = 'The message is empty.';
      }),
      note),
  ];
}

// A money input in rupees that saves paise when changed.
function money(label, paise, onSave) {
  const input = el('input', { type: 'number', min: '0', step: '0.01', value: (paise / 100).toFixed(2) });
  input.setAttribute('aria-label', label);
  input.addEventListener('change', () => {
    const value = Math.round(Number(input.value) * 100);
    if (input.value !== '' && value >= 0) onSave(value);
    else render();
  });
  return input;
}

function renderDetail(bill) {
  const s = result(bill);
  const stat = (label, value) => el('div', { className: 'stat' }, el('b', {}, value), el('span', {}, label));

  const parts = [
    el('h2', {}, `Bill ${bill.id}`),
    el('p', { className: 'hint' }, `${bill.date} · ${PO.supplier} · quotation ${bill.quote} · ${s.status}`),
    el('div', { className: 'stats money' },
      stat('Billed', rupees(s.billedTotal)), stat('Payable', rupees(s.payableTotal)),
      stat('Paid', rupees(s.paid)), stat('Balance', rupees(s.balance))),
    el('p', { className: 'next' }, nextStep(s)),
    el('p', { className: 'hint' }, `Assumes you pay only for good units, at the lower of quoted and billed rate, plus ${GST_PERCENT}% demo GST. Check your supplier's terms.`),
    bill.lines.some((l) => l.assumedQty) ? el('p', { className: 'hint' }, 'No invoice quantity was given for some items, so the ordered quantity is assumed to be billed.') : null,
    table(lineRows(s)[0], s.lines.map((l, i) => {
      const cells = lineRows(s)[i + 1];
      cells[5] = money(`Billed rate for ${names[l.id]}`, l.billedPrice, (value) =>
        save(bill.id, { prices: { ...edits[bill.id]?.prices, [l.id]: value } }));
      return cells.map((c) => (c instanceof Node ? c : String(c)));
    })),
    el('div', { className: 'row no-print' },
      el('label', {}, 'Amount already paid (Rs) ', money('Amount already paid', s.paid, (value) => save(bill.id, { paid: value }))),
      button('Mark paid in full', () => save(bill.id, { paid: s.payableTotal }))),
    el('div', { className: 'row no-print' },
      button('Download PDF', () => downloadPdf(bill.id, billLines(bill, s)), ''),
      button('Download CSV', () => downloadCsv(bill.id, [...lineRows(s), [], ...billLines(bill, s).slice(-5).map((l) => [l])])),
      button('Print', () => window.print())),
    ...messageSection(bill, dealerMessage(bill, s, PO.supplier, names)),
  ];
  $('detail').replaceChildren(...parts.filter(Boolean));
}

function render() {
  const bill = selected();
  $('list').replaceChildren(table(summaryRows()[0], summaryRows().slice(1).map(([id, ...rest]) =>
    [el('a', { href: `#${id}`, className: id === bill.id ? 'picked' : 'pick' }, id), ...rest])));
  renderDetail(bill);
}

$('list-actions').append(
  button('All bills CSV', () => downloadCsv('bills', summaryRows())),
  button('All bills PDF', () => downloadPdf('bills', ['SamaanCheck - Bills (demo data)', '', ...columns(summaryRows())])),
);
addEventListener('hashchange', () => { voiceNote = ''; voice?.stop?.(); render(); });
addEventListener('storage', () => location.reload());
render();
