// A bill built by talking. All arithmetic and every spoken reply comes from this file,
// so the model only ever turns words into the fields below. Money is in whole paise.
import { rupees } from './money.js';

export const newDraft = (kind = 'bill') => ({ kind, supplier: null, gstPercent: 0, paid: 0, items: [], upload: null });

const key = (name) => name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '').replace(/(es|s)$/, '');

export function findItem(items, name) {
  const wanted = key(name);
  const exact = items.find((i) => key(i.name) === wanted);
  if (exact) return exact;
  const near = items.filter((i) => key(i.name).includes(wanted) || wanted.includes(key(i.name)));
  return near.length === 1 ? near[0] : null;
}

const FIELDS = [['promised', 'promised'], ['delivered', 'delivered'], ['damaged', 'damaged'], ['price', 'rate']];
const say = (field, value) => (field === 'price' ? rupees(value).replace('Rs ', '') + ' rupees' : String(value));

/** Merge what was heard into a copy of the draft. Returns what to read back. */
export function applyHeard(draft, heard) {
  const next = structuredClone(draft);
  const said = [];
  if (heard.supplier) { next.supplier = heard.supplier; said.push(`Supplier ${heard.supplier}.`); }
  if (heard.gstPercent !== null && heard.gstPercent !== undefined) {
    next.gstPercent = heard.gstPercent;
    said.push(`GST ${heard.gstPercent} percent.`);
  }
  if (heard.paid !== null && heard.paid !== undefined) {
    next.paid = Math.round(heard.paid * 100);
    said.push(`Already paid ${say('price', next.paid)}.`);
  }
  const order = next.kind === 'order';
  for (let update of heard.items ?? []) {
    // On an order there is only one quantity, however it was phrased.
    if (order) update = { ...update, promised: update.promised ?? update.delivered, delivered: null, damaged: null };
    let item = findItem(next.items, update.name);
    if (update.remove) {
      if (item) { next.items.splice(next.items.indexOf(item), 1); said.push(`Removed ${item.name}.`); }
      else said.push(`${update.name} is not on the bill.`);
      continue;
    }
    if (!item) {
      item = { name: update.name, promised: null, delivered: null, damaged: 0, price: null };
      next.items.push(item);
    }
    if (update.unit) item.unit = update.unit;
    const changed = [];
    for (const [field, label] of FIELDS) {
      if (update[field] === null || update[field] === undefined) continue;
      item[field] = field === 'price' ? Math.round(update[field] * 100) : update[field];
      changed.push(`${order && field === 'promised' ? 'quantity' : label} ${say(field, item[field])}`);
    }
    said.push(`${item.name}: ${changed.join(', ') || 'added'}.`);
  }
  said.push(...(heard.warnings ?? []));
  return { draft: next, said: said.join(' ') };
}

/** The next thing the agent needs to ask, or null when the bill is complete. */
export function nextQuestion(draft) {
  if (draft.kind === 'order') {
    if (!draft.items.length) return { text: 'Tell me what to order: item, quantity, and price if you know it.' };
    const item = draft.items.find((i) => !(i.promised > 0));
    if (item) return { item: item.name, field: 'promised', text: `How many ${item.name}?` };
    return draft.supplier ? null : { field: 'supplier', text: 'Who is the supplier?' };
  }
  if (!draft.items.length) return { text: 'Tell me an item: how many were promised, how many came, and the price of one.' };
  for (const item of draft.items) {
    if (item.promised === null) return { item: item.name, field: 'promised', text: `How many ${item.name} were promised?` };
    if (item.delivered === null) return { item: item.name, field: 'delivered', text: `How many ${item.name} were delivered?` };
    if (item.price === null) return { item: item.name, field: 'price', text: `What is the price of one ${item.name}?` };
    if (item.damaged > item.delivered) return { item: item.name, field: 'damaged', text: `More ${item.name} are damaged than delivered. How many are damaged?` };
  }
  if (!draft.supplier) return { field: 'supplier', text: 'Who is the supplier?' };
  return null;
}

/** Pay only for good units, never more than were promised. */
export function totals(draft) {
  const lines = draft.items.map((i) => {
    const promised = i.promised ?? 0;
    const delivered = i.delivered ?? 0;
    const price = i.price ?? 0;
    const accepted = Math.max(0, Math.min(delivered - i.damaged, promised));
    return {
      ...i, accepted,
      promisedAmount: promised * price,
      payableAmount: accepted * price,
      redeliver: Math.max(0, promised - accepted),
      extra: Math.max(0, delivered - i.damaged - promised),
    };
  });
  const total = (field) => {
    const subtotal = lines.reduce((sum, l) => sum + l[field], 0);
    return subtotal + Math.round((subtotal * draft.gstPercent) / 100);
  };
  const payable = total('payableAmount');
  return { lines, promised: total('promisedAmount'), payable, paid: draft.paid, balance: payable - draft.paid };
}

export function summary(draft) {
  const t = totals(draft);
  if (draft.kind === 'order') {
    const items = draft.items.map((i) => `${i.promised} ${i.unit ?? 'pcs'} ${i.name}${i.price === null ? ', no price' : ` at ${say('price', i.price)}`}.`);
    return [`Purchase order to ${draft.supplier ?? 'unknown supplier'}.`, ...items].join(' ');
  }
  const items = t.lines.map((l) => `${l.name}, ${l.delivered ?? 'unknown'} of ${l.promised ?? 'unknown'} delivered`
    + `${l.damaged ? `, ${l.damaged} damaged` : ''}, at ${l.price === null ? 'unknown price' : say('price', l.price)}.`);
  const money = t.balance < 0 ? `The dealer owes you ${say('price', -t.balance)}.` : `To pay ${say('price', t.balance)}.`;
  return [`Bill from ${draft.supplier ?? 'unknown supplier'}.`, ...items, money].join(' ');
}

/** Differences between the spoken record and the supplier's uploaded bill. */
export function compare(draft, read) {
  const t = totals(draft);
  const problems = [];
  const seen = new Set();
  for (const line of read.lines) {
    const mine = findItem(t.lines, line.match ?? line.name);
    if (!mine) { problems.push(`${line.name} is on their bill but you did not mention it.`); continue; }
    seen.add(mine.name);
    if (line.quantity !== null && line.quantity !== mine.accepted) {
      problems.push(`${mine.name}: they bill ${line.quantity}, you accepted ${mine.accepted}.`);
    }
    const price = line.price === null ? null : Math.round(line.price * 100);
    if (price !== null && mine.price !== null && price !== mine.price) {
      problems.push(`${mine.name}: their rate is ${rupees(price)}, yours is ${rupees(mine.price)}.`);
    }
  }
  for (const l of t.lines) if (!seen.has(l.name)) problems.push(`${l.name} is missing from their bill.`);
  if (read.total !== null) {
    const total = Math.round(read.total * 100);
    if (total !== t.payable) problems.push(`Their total is ${rupees(total)}, you should pay ${rupees(t.payable)}.`);
  }
  return problems;
}

/** The request body for the site, with prices back in rupees. */
export const orderRequest = (draft) => ({
  supplierName: draft.supplier,
  lines: draft.items.map((i) => ({
    name: i.name, qty: i.promised, unit: i.unit ?? 'pcs', ...(i.price !== null && { price: i.price / 100 }),
  })),
});

export const ORDER_HEADINGS = ['Item', 'Quantity', 'Unit', 'Rate', 'Amount'];

export const orderRows = (draft) => draft.items.map((i) => [
  i.name, i.promised ?? '', i.unit ?? 'pcs',
  i.price === null ? '' : rupees(i.price), i.price === null ? '' : rupees((i.promised ?? 0) * i.price),
]);

export const HEADINGS = ['Item', 'Promised', 'Delivered', 'Damaged', 'Rate', 'Payable', 'Redeliver'];

export const itemRows = (draft) => totals(draft).lines.map((l) => [
  l.name, l.promised ?? '', l.delivered ?? '', l.damaged,
  l.price === null ? '' : rupees(l.price), rupees(l.payableAmount), l.redeliver,
]);

export function billFooter(draft) {
  const t = totals(draft);
  return [
    ['Value promised', rupees(t.promised)],
    ['Payable', rupees(t.payable)],
    ['Paid', rupees(t.paid)],
    ['Balance', rupees(t.balance)],
    ['GST', `${draft.gstPercent}%`],
  ];
}

// Short commands are matched here, so they work instantly and without a model.
const COMMANDS = [
  ['neworder', /^(please )?(create|make|start|add)?\s*(a |the )?(new )?purchase order$|^(create|make|start)?\s*(a )?new order$|^naya order( banao)?$/],
  ['new', /^(please )?(create|make|start|open)?\s*(a |the )?(new|naya|nayi) bill( banao| banaiye)?$|^(naya|nayi) bill banao$|^(create|make) (a )?bill$/],
  ['save', /^(save|save (it|the bill|bill|the order|order)|send( it| the order| order)?|order banao|done|finish( the bill)?|bill banao|ho gaya)$/],
  ['yes', /^(yes|yeah|yes save( it)?|haan|han|haanji|correct|confirm)$/],
  ['no', /^(no|nahi|nahin|wrong|not yet)$/],
  ['read', /^(read( it)?( back)?|read the bill|summary|summarise|sunao|padho)$/],
  ['pdf', /^(download( the)?( bill)?( as)? pdf|download( the bill| it)?|pdf( download)?( karo)?)$/],
  ['csv', /^download( the)?( bill)?( as)? (csv|excel|spreadsheet)$/],
  ['all', /^download all( the)?( bills)?$/],
  ['photo', /^(take|click) (a )?(photo|picture)( of the bill)?$|^photo (lo|khicho)$/],
  ['capture', /^(capture|click|now|snap)$/],
  ['upload', /^(upload|attach)( the| their| a)?( bill| photo| invoice)?( karo)?$/],
  ['cancel', /^(cancel|discard)( the| this)?( bill)?$/],
  ['stop', /^(stop|stop listening|band karo|bas)$/],
  ['help', /^(help|what can i say)$/],
];

export function command(utterance) {
  const text = utterance.toLowerCase().replace(/[.,!?।]/g, '').replace(/\s+/g, ' ').trim();
  return COMMANDS.find(([, pattern]) => pattern.test(text))?.[0] ?? null;
}

const number = (text, words) => {
  const found = text.match(new RegExp(`(?:${words})\\D{0,12}?(\\d+(?:\\.\\d+)?)`, 'i'));
  return found ? Number(found[1]) : null;
};

const PROMISED = 'promised|ordered|order';
const DELIVERED = 'delivered|received|came|got';
const DAMAGED = 'damaged|broken';
const PRICE = 'price|rate|cost|at';
const KEYWORD = new RegExp(`\\b(?:${PROMISED}|${DELIVERED}|${DAMAGED}|price|rate|cost|rupees)\\b`, 'i');

// "50 switches promised, 48 delivered, 120 rupees each": the number comes before its word.
const numberBefore = (text, words) => {
  const found = text.match(new RegExp(`(\\d+(?:\\.\\d+)?)(?:[^\\d,.]*?)\\s(?:${words})\\b`, 'i'));
  return found ? Number(found[1]) : null;
};

const tidy = (name) => name.trim().replace(/^(item|add)\s+/i, '').replace(/[,.:]+$/, '').trim();

function itemFrom(text) {
  const keyword = text.search(KEYWORD);
  if (keyword < 0) return { name: '', values: {} };
  const first = text.search(/\d/);
  if (first >= 0 && first < keyword) {
    return {
      // The name is either before the number ("MCB 20 promised") or after it ("20 MCB promised").
      name: tidy(text.slice(0, first)) || tidy(text.slice(first, keyword).replace(/^[\d.]+/, '')),
      values: {
        promised: numberBefore(text, PROMISED),
        delivered: numberBefore(text, DELIVERED),
        damaged: numberBefore(text, DAMAGED),
        price: number(text, PRICE) ?? numberBefore(text, 'rupees|each'),
      },
    };
  }
  return {
    name: tidy(text.slice(0, keyword)),
    values: {
      promised: number(text, PROMISED),
      delivered: number(text, DELIVERED),
      damaged: number(text, DAMAGED),
      price: number(text, PRICE),
    },
  };
}

/** Order lines without a model: "50 taps, 40 washers at 5 rupees" or "tap 50 price 80". */
export function parseOrderOffline(utterance, asked) {
  const text = utterance.replace(/(\d),(?=\d{3}\b)/g, '$1').trim();
  const heard = { supplier: null, gstPercent: null, paid: null, items: [], warnings: [] };
  const supplier = text.match(/(?:supplier|dealer|from)(?: is| name is)?\s+([^\d.,]+?)(?:[.,]|$)/i);
  if (supplier) heard.supplier = supplier[1].trim();
  else if (asked?.field === 'supplier' && !/\d/.test(text)) heard.supplier = text.replace(/\.$/, '');
  for (const clause of text.split(/,|\band\b|\baur\b|\.(?!\d)/i)) {
    const price = clause.match(/(?:\bat\b|\bprice\b|\brate\b|@)\s*(?:rs\.?\s*)?(\d+(?:\.\d+)?)(?:\s*(?:rupees|each))*/i);
    const rest = (price ? clause.replace(price[0], '') : clause).trim();
    const found = rest.match(/^(?:add\s+|order\s+)?(\d+)\s*(kg|coils?|box(?:es)?|pcs|pieces)?\s+(\D.*)$/i)
      ?? rest.match(/^(?:add\s+|order\s+)?(\D.*?)\s+(\d+)\s*(kg|coils?|box(?:es)?|pcs|pieces)?$/i);
    if (!found) continue;
    const first = /^\d/.test(found[1]);
    const [qty, unit, name] = first ? [found[1], found[2], found[3]] : [found[2], found[3], found[1]];
    heard.items.push({ name: name.trim(), promised: Number(qty), unit: unit ?? null, price: price ? Number(price[1]) : null });
  }
  if (!heard.items.length && asked?.item && /^\d+$/.test(text)) heard.items.push({ name: asked.item, promised: Number(text) });
  if (!heard.items.length && !heard.supplier) heard.warnings.push('I did not get that. Say, for example: 50 taps at 80, 40 washers.');
  return heard;
}

/** Fallback without a model: "switch promised 50 delivered 48 price 120", or an answer to a question. */
export function parseOffline(utterance, asked) {
  // Thousands separators go first, so "1,200" stays one number.
  const text = utterance.replace(/(\d),(?=\d{3}\b)/g, '$1').trim();
  const heard = { supplier: null, gstPercent: number(text, 'gst'), paid: number(text, 'paid|advance'), items: [], warnings: [] };
  const supplier = text.match(/(?:supplier|dealer)(?: is| name is)?\s+([^\d.,]+?)(?:[.,]|$)/i);
  if (supplier) heard.supplier = supplier[1].trim();
  const { name, values } = itemFrom(text);
  const any = Object.values(values).some((v) => v !== null);
  const bare = text.match(/^(?:rs |rupees )?(\d+(?:\.\d+)?)(?: rupees)?\.?$/i);
  if (any && (name || asked?.item)) heard.items.push({ name: name || asked.item, ...values });
  else if (bare && asked?.item) {
    const value = Number(bare[1]);
    if (asked.field === 'price' || Number.isInteger(value)) heard.items.push({ name: asked.item, [asked.field]: value });
  } else if (asked?.field === 'supplier' && !heard.supplier && !any) heard.supplier = text.replace(/\.$/, '');
  if (!heard.items.length && !heard.supplier && heard.gstPercent === null && heard.paid === null) {
    heard.warnings.push('I did not get that. Say, for example: switch, promised 50, delivered 48, price 120.');
  }
  return heard;
}
