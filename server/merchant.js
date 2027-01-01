import { StoreError } from './store-errors.js';
import { stockRows } from './stock.js';
export const orderColumns = 'reference,mode,payment_status,currency,subtotal,shipping_amount,amount,customer,delivery,items,paid_at,created_at,updated_at,inventory_state,fulfilment_status,delivery_note,version';
export function listOffset(request) {
  const raw=new URL(request.url).searchParams.get('offset')||'0';
  if(!/^\d{1,5}$/.test(raw) || Number(raw)>10000) throw new StoreError('Invalid page.');
  return Number(raw);
}
const integer=(value,min,max)=>Number.isSafeInteger(value)&&value>=min&&value<=max;
export function validateProductUpdate(body) {
  if(typeof body.handle!=='string' || body.handle.length>80 || !integer(body.amount,100,100000000) || !integer(body.version,1,2147483647) || typeof body.active!=='boolean' || (body.compareAmount!==null && (!integer(body.compareAmount,100,100000000)||body.compareAmount<=body.amount))) throw new StoreError('Enter a valid price, original price and availability.');
}
export async function manageStore(db, body, actor) {
  const client=await db.connect();
  try {
    await client.query('BEGIN');
    if(body.action==='product') {
      validateProductUpdate(body);
      const result=await client.query('UPDATE commerce.products SET amount=$2,compare_amount=$3,active=$4,version=version+1,updated_at=now() WHERE handle=$1 AND version=$5 RETURNING handle',[body.handle,body.amount,body.compareAmount,body.active,body.version]);
      if(!result.rows[0])throw new StoreError('This product changed. Reload before saving.',409);
      await client.query("INSERT INTO commerce.order_events(actor,event,details) VALUES($1,'product_updated',$2::jsonb)",[actor,JSON.stringify({handle:body.handle,amount:body.amount,compareAmount:body.compareAmount,active:body.active})]);
    } else if(body.action==='stock') {
      if(typeof body.handle!=='string'||typeof body.color!=='string'||typeof body.size!=='string'||!integer(body.onHand,0,100000)||!integer(body.version,1,2147483647))throw new StoreError('Enter a whole stock quantity.');
      const result=await client.query('UPDATE commerce.stock SET on_hand=$4,version=version+1 WHERE handle=$1 AND color=$2 AND size=$3 AND version=$5 AND reserved<=$4 RETURNING handle',[body.handle,body.color,body.size,body.onHand,body.version]);
      if(!result.rows[0])throw new StoreError('Stock changed or the quantity is below reserved stock. Reload before saving.',409);
      await client.query("INSERT INTO commerce.order_events(actor,event,details) VALUES($1,'stock_updated',$2::jsonb)",[actor,JSON.stringify({handle:body.handle,color:body.color,size:body.size,onHand:body.onHand})]);
    } else if(['order','release'].includes(body.action)) {
      if(typeof body.reference!=='string'||!/^tg-(test|live)-[a-f0-9-]{36}$/.test(body.reference)||!integer(body.version,1,2147483647))throw new StoreError('Invalid order.');
      const {rows}=await client.query('SELECT reference,payment_status,inventory_state,items,version,fulfilment_status FROM commerce.orders WHERE reference=$1 FOR UPDATE',[body.reference]);
      const order=rows[0]; if(!order)throw new StoreError('Order not found.',404);
      if(order.version!==body.version)throw new StoreError('This order changed. Reload before saving.',409);
      if(body.action==='release') {
        if(order.payment_status==='paid'||order.inventory_state!=='reserved')throw new StoreError('Only reserved stock on an unpaid order can be released.',409);
        for(const row of await stockRows(client,order.items))await client.query('UPDATE commerce.stock SET reserved=reserved-$4,version=version+1 WHERE handle=$1 AND color=$2 AND size=$3',[row.handle,row.color,row.size,row.quantity]);
        await client.query("UPDATE commerce.orders SET inventory_state='released',version=version+1,updated_at=now() WHERE reference=$1",[body.reference]);
      } else {
        const states=['unfulfilled','processing','dispatched','delivered','on_hold'];
        if(!states.includes(body.status)||typeof body.note!=='string'||body.note.length>500||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(body.note))throw new StoreError('Enter a valid delivery status and note.');
        if(['processing','dispatched','delivered'].includes(body.status)&&(order.payment_status!=='paid'||!['committed','not_required'].includes(order.inventory_state)))throw new StoreError('Payment and stock must be confirmed before delivery.',409);
        const transitions={unfulfilled:['unfulfilled','processing','on_hold'],processing:['processing','dispatched','on_hold'],dispatched:['dispatched','delivered','on_hold'],delivered:['delivered','on_hold'],on_hold:states};
        if(!transitions[order.fulfilment_status].includes(body.status))throw new StoreError('Choose the next delivery stage or place this order on hold.',409);
        await client.query('UPDATE commerce.orders SET fulfilment_status=$2,delivery_note=$3,version=version+1,updated_at=now() WHERE reference=$1',[body.reference,body.status,body.note.trim()]);
      }
      await client.query('INSERT INTO commerce.order_events(reference,actor,event,details) VALUES($1,$2,$3,$4::jsonb)',[body.reference,actor,body.action==='release'?'stock_released':'delivery_updated',JSON.stringify({status:body.status||null,note:body.note||null})]);
    } else throw new StoreError('Unknown store action.');
    await client.query('COMMIT');
  } catch(error) { await client.query('ROLLBACK');throw error; } finally {client.release();}
}
