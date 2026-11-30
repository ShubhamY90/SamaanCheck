// Billing calculations. All amounts are whole paise to avoid rounding drift.

export const rupees = (paise) =>
  `${paise < 0 ? '-' : ''}Rs ${(Math.abs(paise) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * Assumes you pay only for good units up to the ordered quantity,
 * at the lower of the quoted and billed price.
 */
export function settle(bill, quote, gstPercent) {
  const lines = bill.lines.map((l) => {
    const quoted = quote.prices[l.id] !== undefined;
    // Without a quotation the billed rate is all there is to go on.
    const quotedPrice = quote.prices[l.id] ?? l.billedPrice;
    const good = l.received - l.damaged;
    const accepted = Math.min(good, l.ordered);
    const agreedPrice = Math.min(quotedPrice, l.billedPrice);
    return {
      ...l,
      quoted,
      quotedPrice,
      agreedPrice,
      accepted,
      billedAmount: l.billedQty * l.billedPrice,
      payableAmount: accepted * agreedPrice,
      redeliver: Math.max(0, l.ordered - accepted),
      damagedReturn: l.damaged,
      extra: Math.max(0, good - l.ordered),
    };
  });
  const total = (key) => {
    const subtotal = lines.reduce((sum, l) => sum + l[key], 0);
    return subtotal + Math.round((subtotal * gstPercent) / 100);
  };
  const billedTotal = total('billedAmount');
  const payableTotal = total('payableAmount');
  const paid = bill.paid ?? 0;
  const balance = payableTotal - paid;
  const unpriced = lines.filter((l) => !l.quoted && !l.billedPrice).map((l) => l.id);
  return {
    unpriced,
    lines, billedTotal, payableTotal, paid, balance,
    deduction: billedTotal - payableTotal,
    status: unpriced.length ? 'Rate needed' : balance > 0 ? (paid ? 'Part paid' : 'Not paid') : balance < 0 ? 'Dealer owes you' : 'Settled',
  };
}

export function nextStep(s) {
  if (s.unpriced?.length) return 'Enter the billed rate for every item';
  if (s.balance > 0) return `Pay ${rupees(s.balance)}`;
  if (s.balance < 0) return `Ask the dealer for ${rupees(-s.balance)} as refund or credit note`;
  return 'Nothing to pay';
}

export function dealerMessage(bill, s, supplier, names) {
  const list = (key) => s.lines.filter((l) => l[key] > 0).map((l) => `- ${names[l.id]}: ${l[key]} unit(s)`);
  const section = (title, items) => (items.length ? ['', title, ...items] : []);
  const overpriced = s.lines.filter((l) => l.billedPrice > l.quotedPrice)
    .map((l) => `- ${names[l.id]}: billed ${rupees(l.billedPrice)}, quoted ${rupees(l.quotedPrice)}`);
  const body = [
    ...section('Please redeliver:', list('redeliver')),
    ...section('Damaged, please collect:', list('damagedReturn')),
    ...section('Extra units received, please advise:', list('extra')),
    ...section('Price differs from your quotation:', overpriced),
    ...section('Please confirm the rate for:', (s.unpriced ?? []).map((id) => `- ${names[id]}`)),
  ];
  return [
    `To: ${supplier}`,
    `Subject: Bill ${bill.id} dated ${bill.date}`,
    ...(body.length ? body : ['', 'Goods received as ordered.']),
    '',
    `Billed: ${rupees(s.billedTotal)}`,
    `Payable for goods accepted: ${rupees(s.payableTotal)}`,
    `Already paid: ${rupees(s.paid)}`,
    s.balance > 0 ? `Balance we will pay: ${rupees(s.balance)}`
      : s.balance < 0 ? `Please refund or issue a credit note for: ${rupees(-s.balance)}`
      : 'No balance due.',
  ].join('\n');
}

/** Quoted price per item over time, with the change from the previous quotation. */
export function priceChanges(quotes, id) {
  const ordered = [...quotes].sort((a, b) => a.date.localeCompare(b.date)).filter((q) => id in q.prices);
  return ordered.map((q, i) => {
    const price = q.prices[id];
    const before = i ? ordered[i - 1].prices[id] : null;
    return { quote: q.id, date: q.date, price, change: before === null ? null : price - before,
      percent: before ? ((price - before) / before) * 100 : null };
  });
}
