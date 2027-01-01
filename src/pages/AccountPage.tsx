import { useEffect, useState, type FormEvent } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link } from 'react-router-dom';
import Layout from '@/components/Layout';
import { getAuthClient, accountRequest, orderMoney, type StoreOrder } from '@/lib/account';
export default function AccountPage() {
  const [ready, setReady] = useState<boolean | null>(null);
  const [email, setEmail] = useState(''); const [otp, setOtp] = useState('');
  const [sent, setSent] = useState(false); const [signedIn, setSignedIn] = useState(false);
  const [merchant, setMerchant] = useState(false); const [busy, setBusy] = useState(false);
  const [error, setError] = useState(''); const [orders, setOrders] = useState<StoreOrder[]>([]);
  const [offset, setOffset] = useState(0);
  async function load(page = 0) {
    const me = await accountRequest('/api/account/me'); setEmail(me.email); setMerchant(me.merchant); setSignedIn(true);
    const result = await accountRequest(`/api/account/orders?offset=${page}`); setOrders(result.orders); setOffset(page);
  }
  useEffect(() => { let active = true; (async () => {
    try { const auth = await getAuthClient(); if (!active) return; setReady(Boolean(auth)); if (auth) { const { data } = await auth.getSession(); if (data?.user) await load(); } }
    catch (e) { if (active) setError(e instanceof Error ? e.message : 'Unable to load account.'); }
  })(); return () => { active = false; }; }, []);
  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError('');
    try { const auth = await getAuthClient(); if (!auth) throw new Error('Account access is unavailable.');
      if (!sent) { const result = await auth.emailOtp.sendVerificationOtp({ email, type: 'sign-in' }); if (result.error) throw new Error(result.error.message || 'Unable to send a code.'); setSent(true); }
      else { const result = await auth.signIn.emailOtp({ email, otp }); if (result.error) throw new Error(result.error.message || 'Check the code and try again.'); await load(); }
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to sign in.'); } finally { setBusy(false); }
  }
  async function pageOrders(page: number) { setBusy(true); setError(''); try { await load(page); } catch (e) { setError(e instanceof Error ? e.message : 'Unable to load orders.'); } finally { setBusy(false); } }
  async function logout() { setBusy(true); try { await (await getAuthClient())?.signOut(); setSignedIn(false); setOrders([]); setOtp(''); setSent(false); setMerchant(false); } finally { setBusy(false); } }
  const input = 'w-full border border-border bg-background p-3 mt-2 text-sm';
  return <Layout><Helmet><title>Account — ThyGraceMerch</title><meta name="robots" content="noindex,nofollow" /></Helmet>
    <main className="page-padding py-14 max-w-4xl mx-auto normal-case"><h1 className="text-2xl font-semibold mb-6">Your orders</h1>
      {ready === null ? <p>Loading account…</p> : !ready ? <p>Account access is being prepared. You can check out as a guest. For order updates, <Link className="underline" to="/contact">contact us</Link> with your payment reference.</p> : signedIn ? <>
        <div className="flex justify-between gap-4 flex-wrap mb-8"><p className="text-sm break-all">{email}</p><div className="flex gap-5 text-sm">{merchant && <Link to="/manage" className="underline">Store dashboard</Link>}<button onClick={() => void logout()} disabled={busy} className="underline">Sign out</button></div></div>
        {orders.length ? <div className="space-y-5">{orders.map(order => <article key={order.reference} className="border border-border p-5 space-y-3 text-sm">
          <p className="font-semibold break-all">{order.reference}</p><p>{new Date(order.created_at).toLocaleDateString()} · {orderMoney(order.amount)}</p>
          <p>Payment: {order.payment_status} · Delivery: {order.fulfilment_status.replace('_', ' ')}</p>
          {order.inventory_state === 'needs_review' && <p className="text-amber-800">Payment received. We need to confirm stock before delivery. Please contact support.</p>}
          <ul>{order.items.map((item, i) => <li key={i}>{item.title} · {item.color} / {item.size} · Qty {item.quantity}</li>)}</ul>
          {order.delivery_note && <p>Delivery update: {order.delivery_note}</p>}
        </article>)}</div> : <p>No orders found for this email. Use the same email you entered at checkout.</p>}
        <div className="flex gap-6 mt-7 text-sm"><button disabled={offset === 0 || busy} onClick={() => void pageOrders(Math.max(0, offset - 25))}>Previous</button><button disabled={orders.length < 25 || busy} onClick={() => void pageOrders(offset + 25)}>Next</button></div>
      </> : <form onSubmit={submit} className="max-w-sm space-y-5"><p className="text-sm text-muted-foreground">Use your checkout email. We’ll send a sign-in code to verify it.</p>
        <label className="block text-sm">Email<input className={input} type="email" required autoComplete="email" value={email} onChange={e => { setEmail(e.target.value); setSent(false); }} /></label>
        {sent && <label className="block text-sm">Sign-in code<input className={input} required inputMode="numeric" autoComplete="one-time-code" value={otp} onChange={e => setOtp(e.target.value)} /></label>}
        <button disabled={busy} className="w-full bg-primary text-primary-foreground p-3 text-sm">{busy ? 'Please wait…' : sent ? 'Sign in' : 'Send sign-in code'}</button>
        {sent && <button type="button" className="text-sm underline" disabled={busy} onClick={() => { setSent(false); setOtp(''); }}>Request another code</button>}
      </form>}
      {error && <p role="alert" className="mt-5 text-sm text-red-700">{error}</p>}
    </main>
  </Layout>;
}
