import { PO } from './data.js';
import { QUOTES } from './history.js';
import { priceChanges, rupees } from './money.js';
import { columns, downloadCsv, downloadPdf } from './export.js';
import { $, el, table, button } from './ui.js';

const signed = (n) => (n > 0 ? '+' : '');
const describe = (r) => (r.change === null ? 'First quote'
  : r.change === 0 ? 'No change'
  : `${r.change > 0 ? 'Up' : 'Down'} ${rupees(Math.abs(r.change))} (${signed(r.percent)}${r.percent.toFixed(1)}%)`);

const changeRows = [['Item', 'Quotation', 'Date', 'Rate', 'Change'],
  ...PO.lines.flatMap((item) => priceChanges(QUOTES, item.id)
    .map((r) => [item.name, r.quote, r.date, rupees(r.price), describe(r)]))];

$('changes').replaceChildren(...PO.lines.map((item) => {
  const rows = priceChanges(QUOTES, item.id);
  const top = Math.max(...rows.map((r) => r.price));
  return el('div', { className: 'price' },
    el('h2', { className: 'sub' }, item.name),
    el('div', { className: 'bars' }, ...rows.map((r) => {
      const bar = el('i');
      bar.style.height = `${(r.price / top) * 70}px`;
      return el('div', {}, el('b', {}, rupees(r.price)), bar, el('span', {}, r.date));
    })),
    el('p', { className: 'hint' }, `Latest: ${describe(rows.at(-1))}`));
}));
$('change-actions').append(
  button('Download CSV', () => downloadCsv('price-changes', changeRows)),
  button('Download PDF', () => downloadPdf('price-changes', ['SamaanCheck - Price changes (demo data)', '', ...columns(changeRows)])),
  button('Print', () => window.print()),
);

$('quotes').replaceChildren(...[...QUOTES].reverse().map((quote) => {
  const rows = [['Item', 'Rate per unit'], ...PO.lines.map((l) => [l.name, rupees(quote.prices[l.id])])];
  const heading = [`SamaanCheck - Quotation ${quote.id} (demo data)`, `Date: ${quote.date}   Supplier: ${PO.supplier}`, ''];
  return el('article', {},
    el('h2', {}, quote.id),
    el('p', {}, `${quote.date} · ${PO.supplier}`),
    table(rows[0], rows.slice(1)),
    el('div', { className: 'row no-print' },
      button('Download PDF', () => downloadPdf(quote.id, [...heading, ...columns(rows)])),
      button('Download CSV', () => downloadCsv(quote.id, rows))));
}));
