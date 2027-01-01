import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { Loader2 } from 'lucide-react';
import Layout from '@/components/Layout';
import { useCartStore } from '@/stores/cartStore';

type Receipt = { status: 'success' | 'failed' | 'pending'; reference: string; amount: number };
const money = (amount: number) => `GH₵${(amount / 100).toFixed(2)}`;
const sessionKey = 'thygrace-test-payment';
async function requestJson(path: string, body?: unknown) {
  const response = await fetch(path, body === undefined ? { cache: 'no-store' } : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!response.headers.get('content-type')?.includes('application/json')) throw new Error('Test checkout is not available on this deployment.');
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Please try again.');
  return data;
}
export default function CheckoutPage() {
  const { items } = useCartStore();
  const returning = useLocation().pathname === '/checkout/return';
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [deliveryZone, setDeliveryZone] = useState('accra');
  const deliveryFee = deliveryZone === 'accra' ? 5000 : 7000;
  const [customer, setCustomer] = useState({ name: '', email: '', phone: '', address: '' });
  const total = items.reduce((sum, item) => sum + Math.round(Number(item.price.amount) * 100) * item.quantity, 0);
  async function verify() {
    setBusy(true); setError('');
    try {
      const session = JSON.parse(sessionStorage.getItem(sessionKey) || 'null');
      if (!session?.token) throw new Error('Open the checkout in the same browser tab used to start this payment.');
      const reference = new URLSearchParams(window.location.search).get('reference');
      if (reference && reference !== session.reference) throw new Error('This payment does not match your checkout session.');
      const result = await requestJson('/api/payments/verify', { token: session.token });
      setReceipt(result);
      // Preserve the cart while testing. A test payment must not consume a real order.
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to check the payment.'); }
    finally { setBusy(false); }
  }
  useEffect(() => {
    let active = true;
    requestJson('/api/payments/config').then(data => { if (active) setEnabled(data.enabled); }).catch(() => { if (active) setEnabled(false); });
    return () => { active = false; };
  }, []);
  useEffect(() => { if (returning && enabled) void verify(); }, [returning, enabled]);
  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const data = await requestJson('/api/payments/initialize', { customer, deliveryZone, items: items.map(item => ({
        handle: item.product.node.handle, quantity: item.quantity,
        color: item.selectedOptions.find(option => option.name === 'Color')?.value,
        size: item.selectedOptions.find(option => option.name === 'Size')?.value,
      })) });
      sessionStorage.setItem(sessionKey, JSON.stringify({ token: data.token, reference: data.reference }));
      window.location.assign(data.authorizationUrl);
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to open Paystack.'); setBusy(false); }
  }
  const fieldClass = 'w-full border border-border bg-background p-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary';
  const buttonClass = 'min-h-12 px-6 bg-primary text-primary-foreground text-sm flex items-center justify-center gap-2 disabled:opacity-50';
  return <Layout>
    <Helmet><title>Test checkout — ThyGraceMerch</title><meta name="robots" content="noindex,nofollow" /></Helmet>
    <main className="page-padding py-10 max-w-5xl mx-auto">
      <Link to="/cart" className="text-xs underline underline-offset-4">Back to cart</Link>
      <h1 className="text-2xl font-semibold mt-6 mb-4">Test checkout</h1>
      <p className="text-sm p-4 border border-primary/30 bg-primary/5 mb-8">Preview only. No real money is collected and no order will be delivered. Use test contact details. Delivery within Ghana: GH₵50 within Accra or GH₵70 beyond Accra.</p>
      {enabled === null ? <p role="status">Checking checkout…</p> : !enabled ? <p>Online checkout is not available here yet. <Link to="/products" className="underline">Continue shopping</Link>.</p> : returning ? <section className="space-y-5" aria-live="polite">
        {busy && <p className="flex gap-2"><Loader2 className="w-5 h-5 animate-spin" /> Checking payment with Paystack…</p>}
        {receipt && <><h2 className="text-xl font-semibold">{receipt.status === 'success' ? 'Test payment confirmed' : receipt.status === 'pending' ? 'Payment is still pending' : 'Payment was not completed'}</h2><p className="text-sm break-all">Reference: {receipt.reference}</p><p>{money(receipt.amount)}</p><p className="text-sm">{receipt.status === 'success' ? 'Your test order has been saved and payment confirmed. Your cart has been kept. No delivery will be made.' : 'No order has been confirmed for delivery.'}</p></>}
        {error && <p role="alert" className="text-red-700">{error}</p>}
        <div className="flex gap-4 flex-wrap"><button className={buttonClass} disabled={busy} onClick={() => void verify()}>Check payment again</button><Link to="/checkout" className="border border-border px-6 min-h-12 flex items-center text-sm">Return to checkout</Link></div>
      </section> : !items.length ? <p>Your cart is empty. <Link to="/products" className="underline">Choose a tee</Link>.</p> : <div className="grid md:grid-cols-2 gap-8 md:gap-14">
        <form onSubmit={submit} className="space-y-5">
          <h2 className="text-base font-semibold">Contact and delivery details</h2>
          <label className="block text-sm">Full name<input required autoComplete="name" maxLength={100} className={`${fieldClass} mt-2`} value={customer.name} onChange={e => setCustomer({ ...customer, name: e.target.value })} /></label>
          <label className="block text-sm">Email<input required type="email" autoComplete="email" maxLength={254} className={`${fieldClass} mt-2`} value={customer.email} onChange={e => setCustomer({ ...customer, email: e.target.value })} /></label>
          <label className="block text-sm">Phone number<input required type="tel" autoComplete="tel" maxLength={25} className={`${fieldClass} mt-2`} value={customer.phone} onChange={e => setCustomer({ ...customer, phone: e.target.value })} /></label>
          <label className="block text-sm">Delivery address<textarea required autoComplete="street-address" minLength={5} maxLength={300} className={`${fieldClass} mt-2`} value={customer.address} onChange={e => setCustomer({ ...customer, address: e.target.value })} /></label>
          <label className="block text-sm">Delivery area (Ghana)<select className={`${fieldClass} mt-2`} value={deliveryZone} onChange={e => setDeliveryZone(e.target.value)}><option value="accra">Within Accra — GH₵50.00</option><option value="outside_accra">Beyond Accra — GH₵70.00</option></select></label>
          <p className="text-xs text-muted-foreground">These details are saved with your test order and sent to Paystack. Use test contact details.</p>
          {error && <p role="alert" className="text-red-700">{error}</p>}
          <button className={`${buttonClass} w-full`} disabled={busy}>{busy && <Loader2 className="w-4 h-4 animate-spin" />}{busy ? 'Opening Paystack…' : 'Continue to Paystack · Test payment'}</button>
        </form>
        <section className="border border-border p-5 self-start"><h2 className="text-base font-semibold mb-5">Order summary</h2><ul className="divide-y divide-border">{items.map(item => <li key={item.variantId} className="py-4 flex gap-4"><img src={item.product.node.images.edges[0]?.node.url} alt="" className="w-16 h-20 object-contain" /><div className="flex-1 text-sm"><p>{item.product.node.title}</p><p className="text-xs text-muted-foreground mt-1">{item.variantTitle} · Qty {item.quantity}</p><p className="mt-2">{money(Math.round(Number(item.price.amount) * 100) * item.quantity)}</p></div></li>)}</ul><div className="border-t border-border mt-4 pt-4 space-y-3 text-sm"><p className="flex justify-between"><span>Products subtotal</span><span>{money(total)}</span></p><p className="flex justify-between"><span>Delivery · {deliveryZone === 'accra' ? 'Within Accra' : 'Beyond Accra'}</span><span>{money(deliveryFee)}</span></p><p className="flex justify-between font-semibold"><span>Test payment total</span><span>{money(total + deliveryFee)}</span></p><p className="text-xs text-muted-foreground">Payments are tested in Ghana cedis (GHS).</p></div></section>
      </div>}
    </main>
  </Layout>;
}
