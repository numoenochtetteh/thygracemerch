import { StoreError } from './store-errors.js';

export function linesForStock(items) {
  const grouped = new Map();
  for (const item of items) {
    const key = JSON.stringify([item.handle, item.color, item.size]);
    const row = grouped.get(key) || { handle: item.handle, color: item.color, size: item.size, quantity: 0 };
    row.quantity += item.quantity; grouped.set(key, row);
  }
  return [...grouped.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, row]) => row);
}
export async function stockRows(client, items) {
  const result = [];
  for (const item of linesForStock(items)) {
    const { rows } = await client.query('SELECT on_hand, reserved FROM commerce.stock WHERE handle=$1 AND color=$2 AND size=$3 FOR UPDATE', [item.handle,item.color,item.size]);
    if (!rows[0]) throw new StoreError('This size or colour is unavailable.', 409);
    result.push({ ...item, ...rows[0] });
  }
  return result;
}
export async function reserveOrder(pool, reference, body, validate, mode) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const handles = [...new Set(body.items.map(item => item.handle))].sort();
    const { rows } = await client.query('SELECT handle,title,amount,active FROM commerce.products WHERE handle=ANY($1::text[]) ORDER BY handle FOR SHARE', [handles]);
    const prices = Object.fromEntries(rows.filter(p=>p.active).map(p=>[p.handle,{title:p.title,amount:p.amount,colors:['Black','White']}]));
    const order = validate(body, prices);
    const stock = await stockRows(client, order.items);
    if (stock.some(s => s.on_hand - s.reserved < s.quantity)) throw new StoreError('A selected size has sold out or is reserved. Please update your cart.',409);
    for (const s of stock) await client.query('UPDATE commerce.stock SET reserved=reserved+$4, version=version+1 WHERE handle=$1 AND color=$2 AND size=$3',[s.handle,s.color,s.size,s.quantity]);
    await client.query(`INSERT INTO commerce.orders(reference,mode,currency,subtotal,shipping_amount,amount,customer,delivery,items,inventory_state)
      VALUES($1,$2,'GHS',$3,$4,$5,$6::jsonb,$7::jsonb,$8::jsonb,'reserved')`,[reference,mode,order.subtotal,order.delivery.amount,order.amount,JSON.stringify(order.customer),JSON.stringify(order.delivery),JSON.stringify(order.items)]);
    await client.query('COMMIT'); return order;
  } catch(error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
}
export async function recordStockPayment(pool, reference, amount, status, transactionId, mode) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query('SELECT * FROM commerce.orders WHERE reference=$1 AND amount=$2 AND mode=$3 FOR UPDATE',[reference,amount,mode]);
    const order=rows[0]; if(!order) throw new StoreError('Order not found.',404);
    if(order.payment_status==='paid') { await client.query('COMMIT'); return order; }
    let inventory=order.inventory_state;
    if(status==='paid' && ['reserved','released'].includes(inventory)) {
      const stock=await stockRows(client,order.items);
      if(inventory==='released' && stock.some(s=>s.on_hand-s.reserved<s.quantity)) inventory='needs_review';
      else {
        for(const s of stock) await client.query('UPDATE commerce.stock SET on_hand=on_hand-$4, reserved=reserved-$5, version=version+1 WHERE handle=$1 AND color=$2 AND size=$3',[s.handle,s.color,s.size,s.quantity,inventory==='reserved'?s.quantity:0]);
        inventory='committed';
      }
    } else if(status==='failed' && inventory==='reserved') {
      for(const s of await stockRows(client,order.items)) await client.query('UPDATE commerce.stock SET reserved=reserved-$4, version=version+1 WHERE handle=$1 AND color=$2 AND size=$3',[s.handle,s.color,s.size,s.quantity]);
      inventory='released';
    }
    const result=await client.query(`UPDATE commerce.orders SET payment_status=$3,provider_transaction_id=CASE WHEN $3='paid' THEN $4 ELSE NULL END,
      paid_at=CASE WHEN $3='paid' THEN now() ELSE NULL END,inventory_state=$5,version=version+1,updated_at=now()
      WHERE reference=$1 AND amount=$2 RETURNING reference,amount,currency,payment_status,inventory_state`,[reference,amount,status,transactionId,inventory]);
    await client.query("INSERT INTO commerce.order_events(reference,actor,event,details) VALUES($1,'paystack',$2,$3::jsonb)",[reference,`payment_${status}`,JSON.stringify({inventory})]);
    await client.query('COMMIT'); return result.rows[0];
  } catch(error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
}
