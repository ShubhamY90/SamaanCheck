// Made-up demo records. Replace with your accounting system. Money is in paise.
export const GST_PERCENT = 18; // demo value; use the real rate for each product

export const QUOTES = [
  { id: 'Q-DEMO-001', date: '2026-06-10', prices: { bosch: 11000, mcb: 42000, socket: 8000 } },
  { id: 'Q-DEMO-002', date: '2026-08-12', prices: { bosch: 11500, mcb: 41000, socket: 8500 } },
  { id: 'Q-DEMO-003', date: '2026-10-20', prices: { bosch: 12000, mcb: 43500, socket: 8500 } },
];

const line = (id, ordered, billedQty, received, damaged, billedPrice) =>
  ({ id, ordered, billedQty, received, damaged, billedPrice });

export const PAST_BILLS = [
  { id: 'B-DEMO-0802', date: '2026-08-20', quote: 'Q-DEMO-002', paid: 1852600,
    lines: [line('bosch', 40, 40, 40, 0, 11500), line('mcb', 25, 25, 25, 0, 41000), line('socket', 10, 10, 10, 0, 8500)] },
  { id: 'B-DEMO-0955', date: '2026-10-28', quote: 'Q-DEMO-003', paid: 500000,
    lines: [line('bosch', 30, 30, 27, 1, 12000), line('socket', 50, 50, 50, 0, 9000)] },
];

// The bill for the shipment checked on the main page uses the latest quotation.
export const CURRENT_BILL = { id: 'B-DEMO-1001', quote: 'Q-DEMO-003' };
