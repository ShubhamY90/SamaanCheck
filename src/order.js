// Lets a delivery contain anything: products that are not on the demo order become their own lines.
import { itemId, productClauses, normalize, singular } from './parse.js';

// A product belongs to a known line if it names the brand, or uses only that line's words.
const known = (words, items) => items.some((item) => {
  const keys = item.keywords.map(singular);
  const said = words.map(singular);
  return said.includes(keys[0]) || said.every((w) => keys.includes(w));
});

export const newItem = (name) => ({
  id: itemId(name), name, keywords: name.toLowerCase().split(/\s+/), ordered: null, unitsPerCarton: null, added: true,
});

/** Products mentioned with a count that the order does not have. */
export function discover(transcript, items) {
  const found = new Map();
  for (const words of productClauses(transcript)) {
    if (!known(words, items)) found.set(itemId(words.join(' ')), newItem(words.join(' ')));
  }
  return [...found.values()];
}

const NOT_AN_ITEM = /\b(total|subtotal|gst|tax|date|invoice|bill|phone|amount)\b/;

/** Invoice lines such as "Tap Qty: 50", "Washer 40 pcs" or "50 taps" for products not on the order. */
export function invoiceExtras(text, items) {
  const extras = [];
  for (const line of normalize(text).split(/[\n,;]+/).map((l) => l.trim())) {
    if (!line || NOT_AN_ITEM.test(line)) continue;
    const after = line.match(/^(?:\d+[.)]\s+)?(.*?[\p{L}].*?)\s*(?:\bqty\b\D{0,3}|\s)(\d+)\s*(?:pcs|nos|units?|pieces?)?$/u);
    const before = line.match(/^(\d+)\s+([\p{L}][\p{L}\p{M}\p{N} ]*)$/u);
    const [name, qty] = after ? [after[1], after[2]] : before ? [before[2], before[1]] : [];
    if (!name) continue;
    const words = name.split(/[^\p{L}\p{M}\p{N}]+/u).filter((w) => w && w !== 'qty');
    if (words.length && !known(words, items)) extras.push({ item: newItem(words.join(' ')), qty: Number(qty) });
  }
  return extras;
}

/**
 * The lines to check: the demo order when the delivery involves it, plus everything else mentioned.
 * `spoken` are products the speech named that are not on the order.
 */
export function buildOrder(po, parsed, spoken, invoiceQty, extras) {
  const added = new Map([...extras.map((e) => e.item), ...spoken].map((item) => [item.id, item]));
  const touchesOrder = po.lines.some((l) => l.id in parsed.lines || l.id in invoiceQty) || !added.size;
  return {
    po: { ...po, lines: [...(touchesOrder ? po.lines : []), ...added.values()] },
    invoiceQty: { ...invoiceQty, ...Object.fromEntries(extras.map((e) => [e.item.id, e.qty])) },
  };
}
