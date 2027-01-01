import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';

export class CheckoutError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}
export function testCheckoutEnabled(env = process.env) {
  return env.VERCEL_ENV === 'preview' && /^sk_test_[A-Za-z0-9]+$/.test(env.PAYSTACK_SECRET_KEY || '');
}
export function requireTestCheckout(env = process.env) {
  if (!testCheckoutEnabled(env)) throw new CheckoutError('Test checkout is unavailable.', 503);
  return env.PAYSTACK_SECRET_KEY;
}
// Authoritative prices in pesewas; never use the amount submitted by a browser.
export const catalog = {
  'king-jesus-tee': { title: 'King Jesus Tee', amount: 40000, colors: ['Black'] },
  'word-piece': { title: 'WORD Piece', amount: 30000, colors: ['Black', 'White'] },
  'purpose-life-tee': { title: 'Purpose Tee', amount: 40000, colors: ['White'] },
};
export const deliveryZones = { accra: { label: 'Within Accra', amount: 5000 }, outside_accra: { label: 'Beyond Accra', amount: 7000 } };
const sizes = ['M', 'L', 'XL', '2XL', '3XL'];
function text(value, label, max, min = 1) {
  if (typeof value !== 'string' || value.trim().length < min || value.trim().length > max || /[\u0000-\u001f]/.test(value)) throw new CheckoutError(`Enter a valid ${label}.`);
  return value.trim();
}
export function prepareOrder(body) {
  if (!body || !Array.isArray(body.items) || !body.items.length || body.items.length > 20) throw new CheckoutError('Your cart is empty or too large.');
  let count = 0;
  const items = body.items.map(item => {
    const product = catalog[item?.handle];
    if (!Object.hasOwn(catalog, item?.handle || '') || !product || !product.colors.includes(item.color) || !sizes.includes(item.size)) throw new CheckoutError('A product, colour or size is unavailable.');
    if (!Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 10) throw new CheckoutError('Choose between 1 and 10 of each item.');
    count += item.quantity;
    return { handle: item.handle, title: product.title, color: item.color, size: item.size, quantity: item.quantity, unitAmount: product.amount };
  });
  if (count > 20) throw new CheckoutError('Please limit this test order to 20 items.');
  if (!Object.hasOwn(deliveryZones, body.deliveryZone || '')) throw new CheckoutError('Choose a delivery area.');
  const delivery = { zone: body.deliveryZone, ...deliveryZones[body.deliveryZone], country: 'Ghana' };
  const customer = {
    name: text(body.customer?.name, 'name', 100, 2),
    email: text(body.customer?.email, 'email address', 254),
    phone: text(body.customer?.phone, 'phone number', 25, 7),
    address: text(body.customer?.address, 'delivery address', 300, 5),
  };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customer.email) || !/^\+?[0-9 ()-]{7,25}$/.test(customer.phone)) throw new CheckoutError('Check your email address and phone number.');
  const subtotal = items.reduce((sum, item) => sum + item.unitAmount * item.quantity, 0);
  return { items, customer, delivery, subtotal, amount: subtotal + delivery.amount, currency: 'GHS' };
}
export function receiptToken(reference, amount, key, now = Date.now()) {
  const payload = Buffer.from(JSON.stringify({ reference, amount, expires: now + 24 * 60 * 60 * 1000 })).toString('base64url');
  const signature = createHmac('sha256', key).update(`thygrace-test-receipt:${payload}`).digest('base64url');
  return `${payload}.${signature}`;
}
export function readReceipt(token, key, now = Date.now()) {
  if (typeof token !== 'string' || token.length > 1000) throw new CheckoutError('This test payment session is unavailable.', 401);
  const [payload, signature, extra] = token.split('.');
  const expected = createHmac('sha256', key).update(`thygrace-test-receipt:${payload}`).digest('base64url');
  if (extra || !signature || !/^[A-Za-z0-9_-]{43}$/.test(signature) || signature.length !== expected.length || !timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) throw new CheckoutError('Invalid payment session.', 401);
  let claims;
  try { claims = JSON.parse(Buffer.from(payload, 'base64url').toString()); } catch { throw new CheckoutError('Invalid payment session.', 401); }
  if (!/^tg-test-[a-f0-9-]{36}$/.test(claims.reference) || !Number.isSafeInteger(claims.amount) || claims.amount <= 0 || !Number.isFinite(claims.expires) || claims.expires < now) throw new CheckoutError('This test payment session has expired.', 401);
  return claims;
}
export async function paystack(path, key, options = {}, fetcher = fetch) {
  let response, payload;
  try {
    response = await fetcher(`https://api.paystack.co${path}`, { ...options, headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(15000) });
    payload = await response.json();
  } catch { throw new CheckoutError('Paystack could not be reached. Please try again.', 502); }
  if (!response.ok || !payload.status || !payload.data) throw new CheckoutError('Paystack could not complete this request. Please try again.', 502);
  return payload.data;
}
export function json(data, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
}
export function apiError(error) {
  if (!(error instanceof CheckoutError)) console.error('Test checkout request failed', { name: error?.name });
  return json({ error: error instanceof CheckoutError ? error.message : 'Checkout could not be completed. Please try again.' }, error instanceof CheckoutError ? error.status : 500);
}
export async function readBody(request) {
  if (!request.headers.get('content-type')?.includes('application/json')) throw new CheckoutError('Send a JSON request.', 415);
  // Keep contact details and order metadata well below provider limits.
  const body = await request.text();
  if (body.length > 12000) throw new CheckoutError('Order is too large.', 413);
  try { return JSON.parse(body); } catch { throw new CheckoutError('Invalid request.'); }
}
export function requestOrigin(request, env = process.env) {
  const url = new URL(request.url);
  const hosts = [env.VERCEL_URL, env.VERCEL_BRANCH_URL].filter(Boolean);
  if (url.protocol !== 'https:' || !hosts.includes(url.host) || request.headers.get('origin') !== url.origin) throw new CheckoutError('Open checkout from the preview website.', 403);
  return url.origin;
}
export async function initializePayment(request, env = process.env, fetcher = fetch) {
  const key = requireTestCheckout(env);
  const origin = requestOrigin(request, env);
  const order = prepareOrder(await readBody(request));
  const reference = `tg-test-${randomUUID()}`;
  const data = await paystack('/transaction/initialize', key, { method: 'POST', body: JSON.stringify({
    email: order.customer.email, amount: order.amount, currency: 'GHS', reference,
    callback_url: `${origin}/checkout/return`,
    metadata: { integration: 'thygrace-preview-v1', test_order: true, delivery: order.delivery, subtotal: order.subtotal, customer: order.customer, items: order.items },
  }) }, fetcher);
  let url;
  try { url = new URL(data.authorization_url); } catch { throw new CheckoutError('Paystack returned an invalid checkout link.', 502); }
  if (url.protocol !== 'https:' || url.hostname !== 'checkout.paystack.com' || url.username || url.password || data.reference !== reference) throw new CheckoutError('Paystack returned an invalid checkout link.', 502);
  return json({ authorizationUrl: url.href, reference, amount: order.amount, currency: 'GHS', token: receiptToken(reference, order.amount, key) });
}
export async function verifyPayment(request, env = process.env, fetcher = fetch) {
  const key = requireTestCheckout(env);
  requestOrigin(request, env);
  const claims = readReceipt((await readBody(request)).token, key);
  const data = await paystack(`/transaction/verify/${encodeURIComponent(claims.reference)}`, key, {}, fetcher);
  if (data.reference !== claims.reference || data.amount !== claims.amount || data.currency !== 'GHS' || data.domain !== 'test' || data.metadata?.integration !== 'thygrace-preview-v1') throw new CheckoutError('Payment details do not match this test order.', 409);
  const status = data.status === 'success' ? 'success' : ['failed', 'abandoned', 'reversed'].includes(data.status) ? 'failed' : 'pending';
  // Verification is read-only. No shipment, email or stock changes occur in this preview.
  return json({ status, reference: claims.reference, amount: claims.amount, currency: 'GHS', test: true });
}
