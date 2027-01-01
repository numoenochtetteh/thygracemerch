import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { StoreError } from './store-errors.js';
import { getOrderStore } from './orders.js';

export class CheckoutError extends StoreError {}
export function testCheckoutEnabled(env = process.env) {
  return env.VERCEL_ENV === 'preview' && /^sk_test_[A-Za-z0-9]+$/.test(env.PAYSTACK_SECRET_KEY || '');
}
export function paymentMode(env = process.env) {
  if (testCheckoutEnabled(env)) return 'test';
  if (env.VERCEL_ENV === 'production' && /^sk_live_[A-Za-z0-9]+$/.test(env.PAYSTACK_SECRET_KEY || '')) return 'live';
  return null;
}
export function checkoutState(env = process.env) {
  const mode = paymentMode(env);
  const canVerify = Boolean(mode && env.DATABASE_URL);
  return { mode: mode || 'unavailable', canVerify, enabled: canVerify && (mode === 'test' || (env.CHECKOUT_LIVE_ENABLED === 'true' && env.STOCK_CHECKOUT_ENABLED === 'true')) };
}
function requireCheckout(env, initializing = false) {
  const mode = paymentMode(env);
  if (!mode || (initializing && mode === 'live' && (env.CHECKOUT_LIVE_ENABLED !== 'true' || env.STOCK_CHECKOUT_ENABLED !== 'true'))) throw new CheckoutError('Online checkout is temporarily unavailable.', 503);
  return { key: env.PAYSTACK_SECRET_KEY, mode, integration: mode === 'test' ? 'thygrace-preview-v1' : 'thygrace-live-v1' };
}
// Authoritative prices in pesewas; never use the amount submitted by a browser.
export const catalog = {
  'king-jesus-tee': { title: 'King Jesus Tee', amount: 25000, colors: ['Black'] },
  'word-piece': { title: 'WORD Piece', amount: 25000, colors: ['Black', 'White'] },
  'purpose-life-tee': { title: 'Purpose Tee', amount: 25000, colors: ['White'] },
};
export const deliveryZones = { accra: { label: 'Within Accra', amount: 5000 }, outside_accra: { label: 'Beyond Accra', amount: 7000 } };
const sizes = ['M', 'L', 'XL', '2XL', '3XL'];
function text(value, label, max, min = 1) {
  if (typeof value !== 'string' || value.trim().length < min || value.trim().length > max || /[\u0000-\u001f]/.test(value)) throw new CheckoutError(`Enter a valid ${label}.`);
  return value.trim();
}
export function prepareOrder(body, products = catalog) {
  if (!body || !Array.isArray(body.items) || !body.items.length || body.items.length > 20) throw new CheckoutError('Your cart is empty or too large.');
  let count = 0;
  const items = body.items.map(item => {
    const product = products[item?.handle];
    if (!Object.hasOwn(products, item?.handle || '') || !product || !product.colors.includes(item.color) || !sizes.includes(item.size)) throw new CheckoutError('A product, colour or size is unavailable.');
    if (!Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 10) throw new CheckoutError('Choose between 1 and 10 of each item.');
    count += item.quantity;
    return { handle: item.handle, title: product.title, color: item.color, size: item.size, quantity: item.quantity, unitAmount: product.amount };
  });
  if (count > 20) throw new CheckoutError('Please limit this order to 20 items.');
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
  if (typeof token !== 'string' || token.length > 1000) throw new CheckoutError('This payment session is unavailable.', 401);
  const [payload, signature, extra] = token.split('.');
  const expected = createHmac('sha256', key).update(`thygrace-test-receipt:${payload}`).digest('base64url');
  if (extra || !signature || !/^[A-Za-z0-9_-]{43}$/.test(signature) || signature.length !== expected.length || !timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) throw new CheckoutError('Invalid payment session.', 401);
  let claims;
  try { claims = JSON.parse(Buffer.from(payload, 'base64url').toString()); } catch { throw new CheckoutError('Invalid payment session.', 401); }
  if (!/^tg-(test|live)-[a-f0-9-]{36}$/.test(claims.reference) || !Number.isSafeInteger(claims.amount) || claims.amount <= 0 || !Number.isFinite(claims.expires) || claims.expires < now) throw new CheckoutError('This payment session has expired.', 401);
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
  if (!(error instanceof StoreError)) console.error('Checkout request failed', { name: error?.name });
  return json({ error: error instanceof StoreError ? error.message : 'Checkout could not be completed. Please try again.' }, error instanceof StoreError ? error.status : 500);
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
  const hosts = env.VERCEL_ENV === 'production' ? ['thygracemerch.com'] : [env.VERCEL_URL, env.VERCEL_BRANCH_URL].filter(Boolean);
  if (url.protocol !== 'https:' || !hosts.includes(url.host) || request.headers.get('origin') !== url.origin) throw new CheckoutError('Open checkout from the store website.', 403);
  return url.origin;
}
export async function initializePayment(request, env = process.env, fetcher = fetch, store) {
  const { key, mode, integration } = requireCheckout(env, true);
  const origin = requestOrigin(request, env);
  const body = await readBody(request);
  let order = prepareOrder(body);
  const reference = `tg-${mode}-${randomUUID()}`;
  store ||= getOrderStore(env, mode);
  // Save first: a database outage must never start a payment with no order record.
  if (store.reserve) order = await store.reserve(reference, body, prepareOrder);
  else await store.create(reference, order);
  const data = await paystack('/transaction/initialize', key, { method: 'POST', body: JSON.stringify({
    email: order.customer.email, amount: order.amount, currency: 'GHS', reference,
    callback_url: `${origin}/checkout/return`,
    metadata: { integration, test_order: mode === 'test', delivery: order.delivery, subtotal: order.subtotal, customer: order.customer, items: order.items },
  }) }, fetcher);
  let url;
  try { url = new URL(data.authorization_url); } catch { throw new CheckoutError('Paystack returned an invalid checkout link.', 502); }
  if (url.protocol !== 'https:' || url.hostname !== 'checkout.paystack.com' || url.username || url.password || data.reference !== reference) throw new CheckoutError('Paystack returned an invalid checkout link.', 502);
  return json({ authorizationUrl: url.href, reference, amount: order.amount, currency: 'GHS', mode, token: receiptToken(reference, order.amount, key) });
}
export async function reconcilePayment(reference, amount, key, store, fetcher = fetch, mode = 'test') {
  if (!reference.startsWith(`tg-${mode}-`)) throw new CheckoutError('Payment environment mismatch.', 409);
  const order = await store.find(reference);
  if (!order) throw new CheckoutError('Order not found. Start a new checkout.', 404);
  if (order.amount !== amount || order.currency !== 'GHS') throw new CheckoutError('Payment details do not match this order.', 409);
  const data = await paystack(`/transaction/verify/${encodeURIComponent(reference)}`, key, {}, fetcher);
  if (data.reference !== reference || data.amount !== amount || data.currency !== 'GHS' || data.domain !== mode || data.metadata?.integration !== (mode === 'test' ? 'thygrace-preview-v1' : 'thygrace-live-v1')) throw new CheckoutError('Payment details do not match this order.', 409);
  const status = data.status === 'success' ? 'paid' : ['failed', 'abandoned', 'reversed'].includes(data.status) ? 'failed' : 'pending';
  const transactionId = data.id == null ? '' : String(data.id);
  if (status === 'paid' && !/^[0-9]{1,30}$/.test(transactionId)) throw new CheckoutError('Paystack returned an invalid transaction.', 502);
  const saved = await store.record(reference, amount, status, status === 'paid' ? transactionId : null);
  return { status: saved.payment_status === 'paid' ? 'success' : saved.payment_status, reference, amount, currency: 'GHS', test: mode === 'test', orderSaved: true, stockReview: saved.inventory_state === 'needs_review' };
}
export async function verifyPayment(request, env = process.env, fetcher = fetch, store) {
  const { key, mode } = requireCheckout(env);
  requestOrigin(request, env);
  const claims = readReceipt((await readBody(request)).token, key);
  return json(await reconcilePayment(claims.reference, claims.amount, key, store || getOrderStore(env, mode), fetcher, mode));
}

// Verify the raw bytes using the provider's documented signature formats.
export function validWebhookSignature(raw, headers, key, signingSecret, now = Math.floor(Date.now() / 1000)) {
  const modern = headers.get('paystack-signature');
  if (signingSecret) {
    if (!modern) return false;
    const fields = modern.split(',').map(part => part.trim());
    const timestamps = fields.filter(part => part.startsWith('t='));
    if (timestamps.length !== 1) return false;
    const timestamp = timestamps[0].slice(2);
    if (!/^\d+$/.test(timestamp || '') || Math.abs(now - Number(timestamp)) > 300) return false;
    const expected = createHmac('sha512', signingSecret).update(`${timestamp}.`).update(raw).digest();
    return fields.filter(part => part.startsWith('v1=')).some(part => {
      const hex = part.slice(part.indexOf(':') + 1);
      return /^v1=whk_[A-Za-z0-9_]+:/.test(part) && /^[0-9a-f]{128}$/.test(hex) && timingSafeEqual(expected, Buffer.from(hex, 'hex'));
    });
  }
  const signature = headers.get('x-paystack-signature') || '';
  return /^[0-9a-f]{128}$/.test(signature) && timingSafeEqual(createHmac('sha512', key).update(raw).digest(), Buffer.from(signature, 'hex'));
}
export async function receiveWebhook(request, env = process.env, fetcher = fetch, store) {
  const { key, mode } = requireCheckout(env);
  const raw = Buffer.from(await request.arrayBuffer());
  if (raw.length > 65536) throw new CheckoutError('Event too large.', 413);
  if (!validWebhookSignature(raw, request.headers, key, env.PAYSTACK_WEBHOOK_SECRET)) throw new CheckoutError('Invalid webhook signature.', 401);
  let event;
  try { event = JSON.parse(raw.toString('utf8')); } catch { throw new CheckoutError('Invalid event.'); }
  if (event.event !== 'charge.success') return json({ received: true });
  const data = event.data;
  if (data?.domain !== mode || data.currency !== 'GHS' || data.metadata?.integration !== (mode === 'test' ? 'thygrace-preview-v1' : 'thygrace-live-v1') || !new RegExp(`^tg-${mode}-[a-f0-9-]{36}$`).test(data.reference || '')) return json({ received: true });
  store ||= getOrderStore(env, mode);
  const order = await store.find(data.reference);
  // Other integrations/older test checkouts have no record here.
  if (!order) return json({ received: true });
  if (order.amount !== data.amount) throw new CheckoutError('Payment amount mismatch.', 409);
  // Re-query Paystack and commit before acknowledging, so transient failures can be retried.
  const receipt = await reconcilePayment(data.reference, order.amount, key, store, fetcher, mode);
  if (receipt.status !== 'success') throw new CheckoutError('Payment confirmation is not available yet.', 502);
  return json({ received: true });
}
