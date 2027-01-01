import { useEffect, useState, useCallback, type FormEvent } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link } from 'react-router-dom';
import Layout from '@/components/Layout';
import { accountRequest, orderMoney, type StoreOrder } from '@/lib/account';
type Product = { handle: string; title: string; amount: number; compare_amount: number | null; active: boolean; version: number };
type Stock = { handle: string; color: string; size: string; on_hand: number; reserved: number; version: number };
const field = 'border border-border bg-background p-2 text-sm w-full';
function OrderEditor({ order, save }: { order: StoreOrder; save: (body: unknown) => Promise<void> }) {
  const [status, setStatus] = useState(order.fulfilment_status); const [note, setNote] = useState(order.delivery_note); const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) { event.preventDefault(); setBusy(true); try { await save({ action: 'order', reference: order.reference, version: order.version, status, note }); } finally { setBusy(false); } }
  async function release() { if (!window.confirm('Release reserved stock from this unpaid order? A later payment may require manual stock review.')) return; setBusy(true); try { await save({ action: 'release', reference: order.reference, version: order.version }); } finally { setBusy(false); } }
  return <article className="border border-border p-5 space-y-4 text-sm"><div className="flex justify-between gap-4 flex-wrap"><p className="font-semibold break-all">{order.reference}</p><p>{orderMoney(order.amount)}</p></div>
    <p>{new Date(order.created_at).toLocaleString()} · Payment: <strong>{order.payment_status}</strong> · Stock: {order.inventory_state.replace('_', ' ')}</p>
    {order.inventory_state === 'needs_review' && <p className="text-amber-800 font-semibold">Paid order needs stock review. Contact the customer before arranging delivery.</p>}
    {order.customer && <div className="bg-muted/30 p-3 space-y-1"><p>{order.customer.name} · {order.customer.phone}</p><p className="break-all">{order.customer.email}</p><p>{order.customer.address}</p></div>}
    <ul>{order.items.map((item, i) => <li key={i}>{item.title} · {item.color} / {item.size} · Qty {item.quantity}</li>)}</ul>
    <form onSubmit={submit} className="grid sm:grid-cols-3 gap-3 items-end"><label>Delivery status<select className={`${field} mt-1`} value={status} onChange={e => setStatus(e.target.value)}>{['unfulfilled', 'processing', 'dispatched', 'delivered', 'on_hold'].map(s => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}</select></label>
      <label className="sm:col-span-2">Customer-visible delivery note<textarea className={`${field} mt-1`} maxLength={500} value={note} onChange={e => setNote(e.target.value)} /></label>
      <button disabled={busy} className="bg-primary text-primary-foreground px-4 py-3">Save delivery update</button>
    </form>
    {order.payment_status !== 'paid' && order.inventory_state === 'reserved' && <button onClick={() => void release()} disabled={busy} className="underline">Release unpaid stock reservation</button>}
  </article>;
}
function ProductEditor({ product, save }: { product: Product; save: (body: unknown) => Promise<void> }) {
  const [amount, setAmount] = useState((product.amount / 100).toString()); const [original, setOriginal] = useState(product.compare_amount ? (product.compare_amount / 100).toString() : ''); const [active, setActive] = useState(product.active); const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) { e.preventDefault(); setBusy(true); try { await save({ action: 'product', handle: product.handle, amount: Math.round(Number(amount) * 100), compareAmount: original.trim() ? Math.round(Number(original) * 100) : null, active, version: product.version }); } finally { setBusy(false); } }
  return <form onSubmit={submit} className="border border-border p-4 space-y-3 text-sm"><h3 className="font-semibold">{product.title}</h3><div className="grid sm:grid-cols-2 gap-3"><label>Selling price (GH₵)<input className={`${field} mt-1`} required type="number" min="1" step="0.01" value={amount} onChange={e => setAmount(e.target.value)} /></label><label>Original price (GH₵)<input className={`${field} mt-1`} type="number" min="1" step="0.01" value={original} onChange={e => setOriginal(e.target.value)} /></label></div><label className="flex gap-2"><input type="checkbox" checked={active} onChange={e => setActive(e.target.checked)} /> Available for sale when stock exists</label><button disabled={busy} className="bg-primary text-primary-foreground px-4 py-2">Save product</button></form>;
}
function StockEditor({ stock, save }: { stock: Stock; save: (body: unknown) => Promise<void> }) {
  const [quantity, setQuantity] = useState(stock.on_hand); const [busy, setBusy] = useState(false);
  return <form className="grid grid-cols-[1fr_5rem_auto] items-center gap-3 border-b border-border py-3 text-sm" onSubmit={async e => { e.preventDefault(); setBusy(true); try { await save({ action: 'stock', ...stock, onHand: quantity }); } finally { setBusy(false); } }}><div><p>{stock.color} / {stock.size}</p><p className="text-xs text-muted-foreground">Reserved: {stock.reserved} · Available: {stock.on_hand - stock.reserved}</p></div><input aria-label={`Stock ${stock.handle} ${stock.color} ${stock.size}`} className={field} type="number" min={stock.reserved} max={100000} step={1} required value={quantity} onChange={e => setQuantity(Number(e.target.value))} /><button disabled={busy} className="underline">Save</button></form>;
}
export default function ManagePage() {
  const [orders, setOrders] = useState<StoreOrder[]>([]); const [products, setProducts] = useState<Product[]>([]); const [stock, setStock] = useState<Stock[]>([]);
  const [tab, setTab] = useState('orders'); const [offset, setOffset] = useState(0); const [loading, setLoading] = useState(true); const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  const load = useCallback(async (page: number) => { const result = await accountRequest(`/api/merchant/orders?offset=${page}`); const catalog = await accountRequest('/api/merchant/catalog'); setOrders(result.orders); setProducts(catalog.products); setStock(catalog.stock); setOffset(page); }, []);
  useEffect(() => { load(0).catch(e => setError(e instanceof Error ? e.message : 'Unable to load store.')).finally(() => setLoading(false)); }, [load]);
  async function save(body: unknown) { setError(''); setNotice(''); try { await accountRequest('/api/merchant/manage', body); await load(offset); setNotice('Saved.'); } catch (e) { setError(e instanceof Error ? e.message : 'Unable to save.'); } }
  return <Layout><Helmet><title>Store dashboard — ThyGraceMerch</title><meta name="robots" content="noindex,nofollow" /></Helmet><main className="page-padding py-12 max-w-6xl mx-auto normal-case">
    <div className="flex justify-between items-center flex-wrap gap-4 mb-6"><h1 className="text-2xl font-semibold">Store dashboard</h1><Link className="text-sm underline" to="/account">Account & sign out</Link></div>
    {loading ? <p>Loading private store data…</p> : <><div className="flex gap-6 border-b border-border pb-4 mb-6"><button className={tab === 'orders' ? 'font-semibold underline' : ''} onClick={() => setTab('orders')}>Orders</button><button className={tab === 'products' ? 'font-semibold underline' : ''} onClick={() => setTab('products')}>Prices & stock</button><button className="text-sm ml-auto underline" onClick={() => void load(offset).catch(e => setError(e.message))}>Refresh</button></div>
      {tab === 'orders' ? <><p className="text-sm text-muted-foreground mb-5">Arrange delivery only after payment and stock are confirmed. Manage refunds in Paystack; place affected orders on hold here.</p><div className="space-y-5">{orders.map(order => <OrderEditor key={`${order.reference}:${order.version}`} order={order} save={save} />)}{!orders.length && <p>No orders on this page.</p>}</div><div className="flex gap-6 mt-6 text-sm"><button disabled={offset === 0} onClick={() => void load(Math.max(0, offset - 25)).catch(e => setError(e.message))}>Previous</button><button disabled={orders.length < 25} onClick={() => void load(offset + 25).catch(e => setError(e.message))}>Next</button></div></> : <><p className="text-sm text-muted-foreground mb-5">Enter physical stock remaining, including reserved pieces. Real sales start at zero until quantities are entered. Prices are shown in Ghana cedis.</p><div className="grid md:grid-cols-2 gap-6">{products.map(product => <section key={product.handle}><ProductEditor key={`${product.handle}:${product.version}`} product={product} save={save} /><div className="px-4">{stock.filter(row => row.handle === product.handle).map(row => <StockEditor key={`${row.handle}:${row.color}:${row.size}:${row.version}`} stock={row} save={save} />)}</div></section>)}</div></>}
    </>}
    {notice && <p role="status" className="mt-5 text-primary">{notice}</p>}{error && <div role="alert" className="mt-5 text-sm text-red-700"><p>{error}</p><Link to="/account" className="underline">Sign in with the authorised owner email</Link></div>}
  </main></Layout>;
}
