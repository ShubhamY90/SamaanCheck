// Server side: sends a spoken purchase order to the shared SamaanCheck site.
// Creating an order needs no key or PIN there.
export const SITE_API = 'https://samaancheck.vercel.app/api';

const text = (value, max) => typeof value === 'string' && value.trim() && value.length <= max;

/** Returns the body the site expects, or null if the request is not a usable order. */
export function orderBody(body) {
  if (!text(body?.supplierName, 100) || !Array.isArray(body.lines) || !body.lines.length || body.lines.length > 100) return null;
  const lines = [];
  for (const { name, qty, unit, price } of body.lines) {
    if (!text(name, 100) || !(Number.isFinite(qty) && qty > 0)) return null;
    if (price != null && !(Number.isFinite(price) && price >= 0)) return null;
    lines.push({ name: name.trim(), qty, unit: text(unit, 20) ? unit.trim() : 'pcs', ...(price != null && { price }) });
  }
  return { supplierName: body.supplierName.trim(), lines };
}

export async function createOrder(order, base = SITE_API, fetcher = fetch) {
  const response = await fetcher(`${base}/orders`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(order),
    signal: AbortSignal.timeout(60_000),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || typeof body.poNo !== 'string') throw new Error(body.error ?? `Site replied ${response.status}`);
  // Read it back, so we never claim an order is there when it is not.
  const listed = await fetcher(`${base}/dashboard`, { signal: AbortSignal.timeout(60_000) })
    .then((r) => r.json())
    .then((d) => d.orders.some((o) => o.po_no === body.poNo && o.supplier_name === order.supplierName))
    .catch(() => false);
  return { poNo: body.poNo, confirmed: listed };
}
