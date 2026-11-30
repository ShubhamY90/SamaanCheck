// Made-up demo data. Replace with your ERP / database.
export const PO = {
  number: 'PO-DEMO-001',
  supplier: 'Demo Electricals Supplier',
  lines: [
    { id: 'bosch', name: 'Bosch switch', keywords: ['bosch', 'switch'], ordered: 50, unitsPerCarton: null },
    { id: 'mcb', name: 'Havells MCB', keywords: ['havells', 'mcb'], ordered: 20, unitsPerCarton: null },
    { id: 'socket', name: 'Anchor socket', keywords: ['anchor', 'socket'], ordered: 30, unitsPerCarton: null },
  ],
};

export const SAMPLE_COMMAND = 'Invoice mein 50 Bosch switches hain. 48 mile. Do cartons damaged hain. Baaki sab theek hai.';

export const SAMPLE_INVOICE = 'Bosch switch  Qty: 50\nHavells MCB  Qty: 20\nAnchor socket  Qty: 30';
