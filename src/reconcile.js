import { normalize } from './parse.js';

/** Turn parsed speech into one editable row per purchase-order line. */
export function buildRows(po, parsed, invoiceQty = {}) {
  return po.lines.map((item) => {
    const said = parsed.lines[item.id];
    const invoiced = invoiceQty[item.id] ?? said?.invoiced ?? null;
    const expected = invoiced ?? item.ordered ?? null;
    const notes = [];
    let received = said?.received ?? null;

    if (received === null && expected !== null && said?.short != null) received = expected - said.short;
    if (received === null && expected !== null && said?.extra) received = expected + said.extra;
    if (received === null && expected !== null && (said?.ok || (!said && parsed.restOk))) {
      received = expected;
      notes.push('Count assumed from "all OK", not counted aloud');
    }

    let damaged = said?.damaged ?? null;
    const cartons = said?.damagedCartons ?? null;
    if (cartons !== null) {
      if (item.unitsPerCarton) damaged = (damaged ?? 0) + cartons * item.unitsPerCarton;
      else {
        damaged = null;
        notes.push(`${cartons} damaged carton(s) reported: enter how many units are damaged`);
      }
    } else if (damaged === null) damaged = 0;

    if (said?.invoiced != null && invoiceQty[item.id] != null && said.invoiced !== invoiceQty[item.id]) {
      notes.push(`Worker said invoice shows ${said.invoiced}, invoice reads ${invoiceQty[item.id]}`);
    }
    let { ordered } = item;
    if (item.added) {
      ordered = expected ?? received;
      notes.push(invoiced === null
        ? 'Not on the order: ordered is assumed equal to the count. Change it if needed.'
        : 'Not on the order: ordered is taken from the invoice. Change it if needed.');
    }
    return { ...item, ordered, invoiced, received, damaged, damagedCartons: cartons, notes };
  });
}

const isCount = (n) => Number.isInteger(n) && n >= 0;

/** Compare ordered vs invoiced vs received for one row. */
export function assess(row) {
  const problems = [];
  if (!isCount(row.ordered)) problems.push('Ordered quantity missing');
  if (!isCount(row.received)) problems.push('Received quantity missing');
  if (!isCount(row.damaged)) problems.push('Damaged units missing');
  if (isCount(row.received) && isCount(row.damaged) && row.damaged > row.received) {
    problems.push('Damaged is more than received');
  }
  if (problems.length) {
    // A shortage is already known from the count, even while other values are missing.
    const missing = isCount(row.received) && isCount(row.ordered) ? Math.max(0, row.ordered - row.received) : 0;
    const flags = ['Needs review', ...(missing ? [`Short ${missing}`] : [])];
    return { problems, short: missing, excess: 0, damaged: 0, accepted: 0, flags };
  }
  const short = Math.max(0, row.ordered - row.received);
  const excess = Math.max(0, row.received - row.ordered);
  // Excess units are held back until the supplier or PO is sorted out.
  const accepted = Math.min(row.received - row.damaged, row.ordered);
  const flags = [];
  if (short) flags.push(`Short ${short}`);
  if (excess) flags.push(`Excess ${excess}`);
  if (row.damaged) flags.push(`Damaged ${row.damaged}`);
  else if (row.damagedCartons) flags.push(`Damaged cartons ${row.damagedCartons}`);
  if (row.invoiced != null && row.invoiced !== row.ordered) flags.push(`Invoice ≠ PO (${row.invoiced})`);
  if (row.invoiced != null && row.invoiced > row.received) flags.push(`Billed ${row.invoiced - row.received} not received`);
  return { problems, short, excess, damaged: row.damaged, accepted, flags: flags.length ? flags : ['Matched'] };
}

export const canApprove = (rows) => rows.length > 0 && rows.every((r) => assess(r).problems.length === 0);

export const hasDiscrepancy = (row) => assess(row).flags[0] !== 'Matched' || Boolean(row.damagedCartons);

export function applyToInventory(inventory, rows) {
  if (!canApprove(rows)) throw new Error('Resolve every line before approval');
  const next = { ...inventory };
  for (const row of rows) next[row.id] = (next[row.id] ?? 0) + assess(row).accepted;
  return next;
}

/**
 * Read quantities from invoice text (typed or OCR output).
 * Expects the quantity as the first stand-alone number after the product words,
 * or labelled "qty".
 */
export function parseInvoice(text, items) {
  const quantities = {};
  for (const raw of normalize(text).split('\n')) {
    const words = raw.split(/[^a-z0-9.]+/).filter(Boolean);
    const scores = items.map((item) => item.keywords.filter((k) => words.some((w) => w === k || w === `${k}s` || w === `${k}es`)).length);
    const best = Math.max(0, ...scores);
    if (!best || scores.filter((s) => s === best).length > 1) continue;
    const index = scores.indexOf(best);
    const labelled = raw.match(/qty\D{0,3}(\d+)/);
    const lastWord = Math.max(...items[index].keywords.map((k) => words.findLastIndex((w) => w.startsWith(k))));
    const qty = labelled?.[1] ?? words.slice(lastWord + 1).find((w) => /^\d+$/.test(w));
    if (qty !== undefined) quantities[items[index].id] = Number(qty);
  }
  return quantities;
}
