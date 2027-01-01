import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { prepareOrder, receiptToken, readReceipt, initializePayment, verifyPayment, testCheckoutEnabled, catalog } from '../server/paystack.js';
const key = 'sk_test_testingonly';
const env = { PAYSTACK_SECRET_KEY: key, VERCEL_ENV: 'preview', VERCEL_URL: 'test-checkout.vercel.app' };
const body = () => ({ deliveryZone: 'accra', deliveryFee: 1, customer: { name: 'Test Customer', email: 'checkout@example.com', phone: '+233200000000', address: 'Test address, Accra' }, items: [{ handle: 'word-piece', size: 'XL', color: 'White', quantity: 2, amount: 1 }] });
const req = (path, input) => new Request(`https://${env.VERCEL_URL}/api/payments/${path}`, { method: 'POST', headers: { Origin: `https://${env.VERCEL_URL}`, 'Content-Type': 'application/json' }, body: JSON.stringify(input) });
const reference = 'tg-test-00000000-0000-4000-8000-000000000000';
const data = { reference, amount: 60000, currency: 'GHS', domain: 'test', status: 'success', metadata: { integration: 'thygrace-preview-v1' } };
const provider = input => async () => Response.json({ status: true, data: input });

test('only preview with a test secret can take payments', () => {
  assert.equal(testCheckoutEnabled(env), true);
  for (const config of [{ ...env, VERCEL_ENV: 'production' }, { ...env, PAYSTACK_SECRET_KEY: 'sk_live_example' }, { ...env, PAYSTACK_SECRET_KEY: '' }]) assert.equal(testCheckoutEnabled(config), false);
});
test('browser amounts are ignored; correct GHS amount and WORD white variant', () => {
  const order = prepareOrder(body()); assert.equal(order.amount, 65000); assert.equal(order.delivery.amount, 5000); assert.equal(order.currency, 'GHS'); assert.equal(order.items[0].color, 'White');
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
  assert.equal(sent.amount, 65000); assert.equal(sent.metadata.delivery.amount, 5000); assert.equal(sent.metadata.items[0].size, 'XL');
  assert.equal(sent.callback_url, 'https://test-checkout.vercel.app/checkout/return');
  assert.equal(payload.authorizationUrl, 'https://checkout.paystack.com/test-session');
  assert.ok(payload.token); assert.ok(!JSON.stringify(payload).includes(key));
});
test('rejects an unrelated origin and refuses production before calling Paystack', async () => {
  const input = req('initialize', body()); input.headers.set('Origin', 'https://other.example');
  await assert.rejects(() => initializePayment(input, env), /preview website/);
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

test('beyond Accra uses approved GHS70 rate', () => { const input = body(); input.deliveryZone = 'outside_accra'; assert.equal(prepareOrder(input).amount, 67000); });
test('unknown delivery zones are rejected', () => { const input = body(); input.deliveryZone = 'unknown'; assert.throws(() => prepareOrder(input), /delivery area/); });
