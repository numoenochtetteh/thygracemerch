import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHmac } from 'node:crypto';
import { prepareOrder, receiptToken, readReceipt, initializePayment as initialize, verifyPayment as verify, receiveWebhook, validWebhookSignature, testCheckoutEnabled, paymentMode, checkoutState, catalog } from '../server/paystack.js';
const key = 'sk_test_testingonly';
const env = { PAYSTACK_SECRET_KEY: key, VERCEL_ENV: 'preview', VERCEL_URL: 'test-checkout.vercel.app' };
const body = () => ({ deliveryZone: 'accra', deliveryFee: 1, customer: { name: 'Test Customer', email: 'checkout@example.com', phone: '+233200000000', address: 'Test address, Accra' }, items: [{ handle: 'word-piece', size: 'XL', color: 'White', quantity: 2, amount: 1 }] });
const req = (path, input) => new Request(`https://${env.VERCEL_URL}/api/payments/${path}`, { method: 'POST', headers: { Origin: `https://${env.VERCEL_URL}`, 'Content-Type': 'application/json' }, body: JSON.stringify(input) });
const reference = 'tg-test-00000000-0000-4000-8000-000000000000';
const data = { id: 12345, reference, amount: 60000, currency: 'GHS', domain: 'test', status: 'success', metadata: { integration: 'thygrace-preview-v1' } };
const provider = input => async () => Response.json({ status: true, data: input });

function memoryStore(known = { reference, amount: 60000, currency: 'GHS', payment_status: 'pending' }) {
  const orders = new Map(known ? [[known.reference, structuredClone(known)]] : []);
  return {
    orders,
    async create(ref, order) { orders.set(ref, { ...order, reference: ref, payment_status: 'pending' }); },
    async find(ref) { return orders.get(ref) || null; },
    async record(ref, amount, status, id) {
      const order = orders.get(ref);
      assert.equal(order.amount, amount);
      if (order.payment_status !== 'paid') { order.payment_status = status; order.provider_transaction_id = id; }
      return order;
    },
  };
}
const initializePayment = (request, environment = env, fetcher, store = memoryStore(null)) => initialize(request, environment, fetcher, store);
const verifyPayment = (request, environment = env, fetcher, store = memoryStore()) => verify(request, environment, fetcher, store);

test('only preview with a test secret can take payments', () => {
  assert.equal(testCheckoutEnabled(env), true);
  for (const config of [{ ...env, VERCEL_ENV: 'production' }, { ...env, PAYSTACK_SECRET_KEY: 'sk_live_example' }, { ...env, PAYSTACK_SECRET_KEY: '' }]) assert.equal(testCheckoutEnabled(config), false);
});
test('browser amounts are ignored; correct GHS amount and WORD white variant', () => {
  const order = prepareOrder(body()); assert.equal(order.amount, 55000); assert.equal(order.delivery.amount, 5000); assert.equal(order.currency, 'GHS'); assert.equal(order.items[0].color, 'White');
});
test('server prices match the current storefront', () => {
  const source = readFileSync(new URL('../src/lib/shopify.ts', import.meta.url), 'utf8');
  for (const [handle, product] of Object.entries(catalog)) {
    const start = source.indexOf(`handle: "${handle}"`);
    const segment = source.slice(start, source.indexOf('}) }', start));
    assert.ok(segment.includes(`amount: "${product.amount / 100}"`), handle);
  }
});
for (const [label, mutate] of [
  ['removed tee', b => { b.items[0].handle = 'beauty-for-ashes-tee'; }],
  ['King Jesus white', b => { b.items[0].handle = 'king-jesus-tee'; }],
  ['invalid size', b => { b.items[0].size = 'S'; }],
  ['fractional quantity', b => { b.items[0].quantity = 1.5; }],
  ['excess quantity', b => { b.items[0].quantity = 11; }],
  ['empty cart', b => { b.items = []; }],
  ['invalid email', b => { b.customer.email = 'wrong'; }],
  ['invalid phone', b => { b.customer.phone = 'not a phone'; }],
  ['missing address', b => { b.customer.address = ''; }],
]) test(`rejects ${label}`, () => { const input = body(); mutate(input); assert.throws(() => prepareOrder(input)); });
test('signed receipt expires and cannot be replaced with an unsigned reference', () => {
  const token = receiptToken(reference, 60000, key, 0);
  assert.equal(readReceipt(token, key, 1).amount, 60000);
  assert.throws(() => readReceipt(token, key, 25 * 60 * 60 * 1000));
  assert.throws(() => readReceipt(token.replace('60000', '1') + 'x', key, 1));
  assert.throws(() => readReceipt(reference, key, 1));
});
test('initialize sends trusted totals and all cart selections to Paystack, never returns a secret', async () => {
  let sent;
  const fetcher = async (url, options) => {
    assert.equal(url, 'https://api.paystack.co/transaction/initialize');
    sent = JSON.parse(options.body);
    assert.equal(options.headers.Authorization, `Bearer ${key}`);
    return Response.json({ status: true, data: { reference: sent.reference, authorization_url: 'https://checkout.paystack.com/test-session' } });
  };
  const response = await initializePayment(req('initialize', body()), env, fetcher);
  const payload = await response.json();
  assert.equal(sent.amount, 55000); assert.equal(sent.metadata.delivery.amount, 5000); assert.equal(sent.metadata.items[0].size, 'XL');
  assert.equal(sent.callback_url, 'https://test-checkout.vercel.app/checkout/return');
  assert.equal(payload.authorizationUrl, 'https://checkout.paystack.com/test-session');
  assert.ok(payload.token); assert.ok(!JSON.stringify(payload).includes(key));
});
test('rejects an unrelated origin and refuses production before calling Paystack', async () => {
  const input = req('initialize', body()); input.headers.set('Origin', 'https://other.example');
  await assert.rejects(() => initializePayment(input, env), /store website/);
  await assert.rejects(() => initializePayment(req('initialize', body()), { ...env, VERCEL_ENV: 'production' }), /unavailable/);
});
test('rejects an unexpected provider checkout host', async () => {
  await assert.rejects(() => initializePayment(req('initialize', body()), env, provider({ authorization_url: 'https://other.example' })), /invalid checkout/);
});
for (const [providerStatus, expected] of [['success', 'success'], ['pending', 'pending'], ['failed', 'failed'], ['abandoned', 'failed']]) test(`server verification maps ${providerStatus}`, async () => {
  const token = receiptToken(reference, 60000, key);
  const result = await verifyPayment(req('verify', { token }), env, provider({ ...data, status: providerStatus }));
  assert.equal((await result.json()).status, expected);
});
for (const mismatch of [{ amount: 1 }, { currency: 'USD' }, { domain: 'live' }, { reference: 'unrelated' }, { metadata: {} }]) test(`rejects mismatched verification ${JSON.stringify(mismatch)}`, async () => {
  const token = receiptToken(reference, 60000, key);
  await assert.rejects(() => verifyPayment(req('verify', { token }), env, provider({ ...data, ...mismatch })), /do not match/);
});
test('network failure is never treated as a paid order', async () => {
  const token = receiptToken(reference, 60000, key);
  await assert.rejects(() => verifyPayment(req('verify', { token }), env, async () => { throw new Error('timeout'); }), /could not be reached/);
});

test('beyond Accra uses approved GHS70 rate', () => { const input = body(); input.deliveryZone = 'outside_accra'; assert.equal(prepareOrder(input).amount, 57000); });
test('unknown delivery zones are rejected', () => { const input = body(); input.deliveryZone = 'unknown'; assert.throws(() => prepareOrder(input), /delivery area/); });

test('order is persisted before contacting Paystack; storage failure prevents payment', async () => {
  let called = false;
  await assert.rejects(() => initializePayment(req('initialize', body()), env, async () => { called = true; }, {
    async create() { throw new Error('database unavailable'); },
  }), /database unavailable/);
  assert.equal(called, false);
});
test('provider initialization failure leaves a recoverable pending order', async () => {
  const store = memoryStore(null);
  await assert.rejects(() => initializePayment(req('initialize', body()), env, async () => { throw new Error('timeout'); }, store));
  assert.equal(store.orders.size, 1);
  const saved = [...store.orders.values()][0];
  assert.equal(saved.payment_status, 'pending');
  assert.equal(saved.amount, 55000);
  assert.equal(saved.items[0].size, 'XL');
  assert.equal(saved.delivery.zone, 'accra');
});
test('verification rejects payments with no stored order', async () => {
  let called = false;
  await assert.rejects(() => verifyPayment(req('verify', { token: receiptToken(reference, 60000, key) }), env, async () => { called = true; }, memoryStore(null)), /Order not found/);
  assert.equal(called, false);
});
test('verification checks stored amount independently of the receipt', async () => {
  const store = memoryStore({ reference, amount: 1, currency: 'GHS' });
  await assert.rejects(() => verifyPayment(req('verify', { token: receiptToken(reference, 60000, key) }), env, provider(data), store), /do not match/);
});
test('duplicate confirmations update one order; pending cannot downgrade paid', async () => {
  const store = memoryStore();
  for (const status of ['success', 'success', 'pending', 'failed']) {
    const result = await verifyPayment(req('verify', { token: receiptToken(reference, 60000, key) }), env, provider({ ...data, status }), store);
    assert.equal((await result.json()).status, 'success');
  }
  assert.equal(store.orders.size, 1);
  assert.equal(store.orders.get(reference).provider_transaction_id, '12345');
});
test('success is not returned when saving confirmation fails', async () => {
  const store = memoryStore(); store.record = async () => { throw new Error('database unavailable'); };
  await assert.rejects(() => verifyPayment(req('verify', { token: receiptToken(reference, 60000, key) }), env, provider(data), store), /database unavailable/);
});
const webhookRequest = (event, signed = true) => {
  const raw = JSON.stringify(event);
  return new Request(`https://${env.VERCEL_URL}/api/payments/webhook`, { method: 'POST', headers: {
    'Content-Type': 'application/json', 'x-paystack-signature': signed ? createHmac('sha512', key).update(raw).digest('hex') : 'invalid',
  }, body: raw });
};
test('webhook rejects unsigned events before database or provider access', async () => {
  await assert.rejects(() => receiveWebhook(webhookRequest({ event: 'charge.success', data }, false), env, undefined, memoryStore()), /Invalid webhook signature/);
});
test('signed webhook verifies with provider, persists once and acknowledges duplicates', async () => {
  const store = memoryStore();
  for (let i = 0; i < 2; i++) assert.equal((await receiveWebhook(webhookRequest({ event: 'charge.success', data }), env, provider(data), store)).status, 200);
  assert.equal(store.orders.size, 1);
  assert.equal(store.orders.get(reference).payment_status, 'paid');
});
test('webhook returns retryable error on database failure', async () => {
  const store = memoryStore(); store.record = async () => { throw new Error('database unavailable'); };
  await assert.rejects(() => receiveWebhook(webhookRequest({ event: 'charge.success', data }), env, provider(data), store), /database unavailable/);
});
test('webhook ignores other integrations, live charges and unknown orders', async () => {
  let calls = 0;
  const fetcher = async () => { calls++; };
  for (const input of [{ ...data, domain: 'live' }, { ...data, metadata: {} }, data]) {
    assert.equal((await receiveWebhook(webhookRequest({ event: 'charge.success', data: input }), env, fetcher, memoryStore(null))).status, 200);
  }
  assert.equal(calls, 0);
});
test('webhook cannot confirm a mismatched amount or an unverified charge', async () => {
  const store = memoryStore();
  await assert.rejects(() => receiveWebhook(webhookRequest({ event: 'charge.success', data: { ...data, amount: 1 } }), env, provider(data), store), /amount mismatch/);
  await assert.rejects(() => receiveWebhook(webhookRequest({ event: 'charge.success', data }), env, provider({ ...data, domain: 'live' }), store), /do not match/);
  assert.equal(store.orders.get(reference).payment_status, 'pending');
});
test('timestamped webhook signatures accept rotation and reject stale events', () => {
  const raw = Buffer.from('test event'); const now = 1800000000; const secret = 'whsec_test_only';
  const signature = createHmac('sha512', secret).update(`${now}.`).update(raw).digest('hex');
  const headers = new Headers({ 'paystack-signature': `t=${now},v1=whk_old:bad,v1=whk_current:${signature}` });
  assert.equal(validWebhookSignature(raw, headers, key, secret, now), true);
  assert.equal(validWebhookSignature(raw, headers, key, secret, now + 301), false);
  assert.equal(validWebhookSignature(Buffer.from('other'), headers, key, secret, now), false);
  assert.equal(validWebhookSignature(raw, new Headers(), key, secret, now), false);
});

const liveKey = 'sk_live_unittestonly';
const liveEnv = { PAYSTACK_SECRET_KEY: liveKey, VERCEL_ENV: 'production', VERCEL_URL: 'production-deployment.vercel.app', CHECKOUT_LIVE_ENABLED: 'true', STOCK_CHECKOUT_ENABLED: 'true' };
const liveReference = reference.replace('tg-test-', 'tg-live-');
const liveData = { ...data, reference: liveReference, domain: 'live', metadata: { integration: 'thygrace-live-v1' } };
const liveRequest = (path, input, origin = 'https://thygracemerch.com') => new Request(`${origin}/api/payments/${path}`, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify(input) });
const liveStore = () => memoryStore({ reference: liveReference, amount: 60000, currency: 'GHS', payment_status: 'pending' });
test('live checkout is opt-in and only production can use a live key', () => {
  assert.equal(paymentMode(liveEnv), 'live');
  assert.equal(paymentMode({ ...liveEnv, VERCEL_ENV: 'preview' }), null);
  assert.equal(paymentMode({ ...liveEnv, PAYSTACK_SECRET_KEY: key }), null);
  assert.equal(paymentMode({ ...env, VERCEL_ENV: 'development' }), null);
  assert.equal(checkoutState({ ...liveEnv, DATABASE_URL: 'configured', CHECKOUT_LIVE_ENABLED: 'false' }).enabled, false);
  assert.equal(checkoutState({ ...liveEnv, DATABASE_URL: 'configured' }).enabled, true);
  assert.equal(checkoutState(liveEnv).enabled, false);
  assert.equal(checkoutState({ ...env, DATABASE_URL: 'configured' }).enabled, true);
});
test('production initialization refuses a missing/false launch flag before provider or DB use', async () => {
  for (const flag of [undefined, 'false']) await assert.rejects(() => initializePayment(liveRequest('initialize', body()), { ...liveEnv, CHECKOUT_LIVE_ENABLED: flag }), /unavailable/);
});
test('live initialization uses live reference, canonical callback and trusted total', async () => {
  const store = memoryStore(null);
  const fetcher = async (url, options) => {
    const sent = JSON.parse(options.body);
    assert.equal(options.headers.Authorization, `Bearer ${liveKey}`);
    assert.match(sent.reference, /^tg-live-/);
    assert.equal(sent.callback_url, 'https://thygracemerch.com/checkout/return');
    assert.equal(sent.metadata.integration, 'thygrace-live-v1');
    assert.equal(sent.metadata.test_order, false);
    assert.equal(sent.amount, 55000);
    assert.equal(store.orders.get(sent.reference).amount, 55000);
    return Response.json({ status: true, data: { reference: sent.reference, authorization_url: 'https://checkout.paystack.com/live-session' } });
  };
  const result = await (await initializePayment(liveRequest('initialize', body()), liveEnv, fetcher, store)).json();
  assert.equal(result.mode, 'live');
  assert.equal(readReceipt(result.token, liveKey).reference, result.reference);
});
test('production initialization rejects other domains and unique deployment URLs', async () => {
  for (const origin of ['https://other.example', 'https://production-deployment.vercel.app']) await assert.rejects(() => initializePayment(liveRequest('initialize', body(), origin), liveEnv), /store website/);
  const request = liveRequest('initialize', body()); request.headers.set('origin', 'https://other.example');
  await assert.rejects(() => initializePayment(request, liveEnv), /store website/);
});
test('live verification records paid and returns no test flag or customer details', async () => {
  const store = liveStore();
  const result = await (await verifyPayment(liveRequest('verify', { token: receiptToken(liveReference, 60000, liveKey) }), liveEnv, provider(liveData), store)).json();
  assert.equal(result.test, false); assert.equal(result.status, 'success'); assert.equal(result.orderSaved, true);
  assert.equal(Object.hasOwn(result, 'customer'), false);
  assert.equal(store.orders.get(liveReference).payment_status, 'paid');
});
test('pausing new payments still allows already-started live payments to confirm', async () => {
  const result = await verifyPayment(liveRequest('verify', { token: receiptToken(liveReference, 60000, liveKey) }), { ...liveEnv, CHECKOUT_LIVE_ENABLED: 'false' }, provider(liveData), liveStore());
  assert.equal((await result.json()).status, 'success');
});
test('a test transaction cannot confirm a live order, even at the same amount', async () => {
  await assert.rejects(() => verifyPayment(liveRequest('verify', { token: receiptToken(liveReference, 60000, liveKey) }), liveEnv, provider({ ...liveData, domain: 'test' }), liveStore()), /do not match/);
  await assert.rejects(() => verifyPayment(liveRequest('verify', { token: receiptToken(reference, 60000, liveKey) }), liveEnv, provider(data), memoryStore()), /environment mismatch/);
});
test('live webhook verifies the charge before idempotent confirmation with checkout paused', async () => {
  const store = liveStore();
  for (let i = 0; i < 2; i++) {
    const raw = JSON.stringify({ event: 'charge.success', data: liveData });
    const request = new Request('https://thygracemerch.com/api/payments/webhook', { method: 'POST', headers: { 'x-paystack-signature': createHmac('sha512', liveKey).update(raw).digest('hex') }, body: raw });
    const result = await receiveWebhook(request, { ...liveEnv, CHECKOUT_LIVE_ENABLED: 'false' }, provider(liveData), store);
    assert.equal(result.status, 200);
  }
  assert.equal(store.orders.size, 1); assert.equal(store.orders.get(liveReference).payment_status, 'paid');
});
test('timestamped webhook signatures reject ambiguous timestamps', () => {
  const raw = Buffer.from('test event'); const now = 1800000000; const secret = 'whsec_test_only';
  const signature = createHmac('sha512', secret).update(`${now}.`).update(raw).digest('hex');
  const headers = new Headers({ 'paystack-signature': `t=${now},t=${now},v1=whk_current:${signature}` });
  assert.equal(validWebhookSignature(raw, headers, key, secret, now), false);
});

test('charge.success is retried if provider verification has not confirmed success yet', async () => {
  const store = memoryStore();
  await assert.rejects(() => receiveWebhook(webhookRequest({ event: 'charge.success', data }), env, provider({ ...data, status: 'pending' }), store), /not available yet/);
  assert.equal(store.orders.get(reference).payment_status, 'pending');
});
