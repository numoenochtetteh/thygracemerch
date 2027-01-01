import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { reserveOrder, recordStockPayment, linesForStock } from '../server/stock.js';
import { prepareOrder } from '../server/paystack.js';
import { manageStore, validateProductUpdate, listOffset } from '../server/merchant.js';
const ref=n=>`tg-test-00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const body=(quantity=1)=>({deliveryZone:'accra',customer:{name:'Test Customer',email:'buyer@example.com',phone:'+233200000000',address:'Synthetic test address'},items:[{handle:'word-piece',color:'White',size:'XL',quantity}]});
async function fixture(t) {
 const db=new PGlite();
 await db.exec(readFileSync(new URL('../db/migrations/001_test_orders.sql',import.meta.url),'utf8'));
 await db.exec(readFileSync(new URL('../db/migrations/003_store_operations.sql',import.meta.url),'utf8'));
 await db.exec('UPDATE commerce.products SET active=true; UPDATE commerce.stock SET on_hand=3');
 const pool={query:(...args)=>db.query(...args),connect:async()=>({query:(...args)=>db.query(...args),release(){}})};
 t.after(()=>db.close()); return {db,pool};
}
const stock=async db=>(await db.query("SELECT on_hand,reserved FROM commerce.stock WHERE handle='word-piece' AND color='White' AND size='XL'")).rows[0];
test('duplicate cart lines are aggregated for stock checks',()=>{
 const items=[...body(2).items,...body(2).items]; assert.equal(linesForStock(items).length,1);assert.equal(linesForStock(items)[0].quantity,4);
});
test('SQL transaction reserves real stock and refuses a second overselling order',async t=>{
 const {db,pool}=await fixture(t);
 const order=await reserveOrder(pool,ref(1),body(3),prepareOrder,'test');
 assert.equal(order.amount,80000);assert.deepEqual(await stock(db),{on_hand:3,reserved:3});
 await assert.rejects(()=>reserveOrder(pool,ref(2),body(1),prepareOrder,'test'),/sold out/);
 assert.equal((await db.query('SELECT count(*)::int AS count FROM commerce.orders')).rows[0].count,1);
 assert.deepEqual(await stock(db),{on_hand:3,reserved:3});
});
test('successful payment consumes stock once, including duplicate confirmation',async t=>{
 const {db,pool}=await fixture(t); const order=await reserveOrder(pool,ref(1),body(2),prepareOrder,'test');
 for(let n=0;n<2;n++)assert.equal((await recordStockPayment(pool,ref(1),order.amount,'paid','123456','test')).payment_status,'paid');
 assert.deepEqual(await stock(db),{on_hand:1,reserved:0});
 assert.equal((await db.query('SELECT count(*)::int AS count FROM commerce.order_events')).rows[0].count,1);
 await recordStockPayment(pool,ref(1),order.amount,'pending',null,'test');
 assert.equal((await db.query('SELECT payment_status FROM commerce.orders')).rows[0].payment_status,'paid');
});
test('failed payment releases reservation without consuming stock',async t=>{
 const {db,pool}=await fixture(t); const order=await reserveOrder(pool,ref(1),body(2),prepareOrder,'test');
 await recordStockPayment(pool,ref(1),order.amount,'failed',null,'test');
 assert.deepEqual(await stock(db),{on_hand:3,reserved:0});
 assert.equal((await db.query('SELECT inventory_state FROM commerce.orders')).rows[0].inventory_state,'released');
});
test('late payment reclaims available stock after a reservation was released',async t=>{
 const {db,pool}=await fixture(t); const order=await reserveOrder(pool,ref(1),body(2),prepareOrder,'test');
 await recordStockPayment(pool,ref(1),order.amount,'failed',null,'test');
 const saved=await recordStockPayment(pool,ref(1),order.amount,'paid','123456','test');
 assert.equal(saved.inventory_state,'committed');assert.deepEqual(await stock(db),{on_hand:1,reserved:0});
});
test('late paid order is held for stock review if other orders reserved the stock',async t=>{
 const {db,pool}=await fixture(t); const order=await reserveOrder(pool,ref(1),body(3),prepareOrder,'test');
 await recordStockPayment(pool,ref(1),order.amount,'failed',null,'test');
 await reserveOrder(pool,ref(2),body(3),prepareOrder,'test');
 const saved=await recordStockPayment(pool,ref(1),order.amount,'paid','123456','test');
 assert.equal(saved.inventory_state,'needs_review');assert.equal(saved.payment_status,'paid');
 assert.deepEqual(await stock(db),{on_hand:3,reserved:3});
 const version=(await db.query('SELECT version FROM commerce.orders WHERE reference=$1',[ref(1)])).rows[0].version;
 await assert.rejects(()=>manageStore(pool,{action:'order',reference:ref(1),version,status:'dispatched',note:''},'owner@example.com'),/stock must be confirmed/);
});
test('inventory reservation rolls back when duplicate lines exceed stock',async t=>{
 const {db,pool}=await fixture(t); const input=body(2);input.items.push({...input.items[0]});
 await assert.rejects(()=>reserveOrder(pool,ref(1),input,prepareOrder,'test'),/sold out/);
 assert.deepEqual(await stock(db),{on_hand:3,reserved:0});
});
test('checkout uses database prices and refuses inactive products',async t=>{
 const {db,pool}=await fixture(t);
 await db.exec("UPDATE commerce.products SET compare_amount=40000,amount=35000 WHERE handle='word-piece'");
 assert.equal((await reserveOrder(pool,ref(1),body(1),prepareOrder,'test')).amount,40000);
 await db.exec("UPDATE commerce.products SET active=false WHERE handle='word-piece'");
 await assert.rejects(()=>reserveOrder(pool,ref(2),body(1),prepareOrder,'test'),/unavailable/);
});
test('stock edit cannot remove reserved pieces or overwrite a concurrent update',async t=>{
 const {db,pool}=await fixture(t); await reserveOrder(pool,ref(1),body(2),prepareOrder,'test');
 const update={action:'stock',handle:'word-piece',color:'White',size:'XL',onHand:1,version:2};
 await assert.rejects(()=>manageStore(pool,update,'owner@example.com'),/below reserved/);
 await manageStore(pool,{...update,onHand:5},'owner@example.com');
 await assert.rejects(()=>manageStore(pool,{...update,onHand:8},'owner@example.com'),/Stock changed/);
 assert.deepEqual(await stock(db),{on_hand:5,reserved:2});
});
test('delivery updates require payment, follow stages and check order version',async t=>{
 const {db,pool}=await fixture(t); const order=await reserveOrder(pool,ref(1),body(1),prepareOrder,'test');
 await assert.rejects(()=>manageStore(pool,{action:'order',reference:ref(1),version:1,status:'processing',note:''},'owner@example.com'),/Payment and stock/);
 await recordStockPayment(pool,ref(1),order.amount,'paid','123456','test');
 await manageStore(pool,{action:'order',reference:ref(1),version:2,status:'processing',note:'Preparing your tee'},'owner@example.com');
 await assert.rejects(()=>manageStore(pool,{action:'order',reference:ref(1),version:2,status:'dispatched',note:''},'owner@example.com'),/order changed/);
 await manageStore(pool,{action:'order',reference:ref(1),version:3,status:'dispatched',note:'Rider will call'},'owner@example.com');
 assert.equal((await db.query('SELECT fulfilment_status FROM commerce.orders')).rows[0].fulfilment_status,'dispatched');
});
test('manual unpaid reservation release is idempotent and paid stock cannot be released',async t=>{
 const {db,pool}=await fixture(t); const order=await reserveOrder(pool,ref(1),body(1),prepareOrder,'test');
 await manageStore(pool,{action:'release',reference:ref(1),version:1},'owner@example.com');
 assert.deepEqual(await stock(db),{on_hand:3,reserved:0});
 await assert.rejects(()=>manageStore(pool,{action:'release',reference:ref(1),version:2},'owner@example.com'),/Only reserved stock/);
 await recordStockPayment(pool,ref(1),order.amount,'paid','123456','test');
 await assert.rejects(()=>manageStore(pool,{action:'release',reference:ref(1),version:3},'owner@example.com'),/Only reserved stock/);
});
test('catalogue edits enforce real selling/original prices and optimistic version',async t=>{
 const {db,pool}=await fixture(t); const update={action:'product',handle:'word-piece',amount:25000,compareAmount:30000,active:true,version:1};
 await manageStore(pool,update,'owner@example.com');
 await assert.rejects(()=>manageStore(pool,update,'owner@example.com'),/product changed/);
 assert.throws(()=>validateProductUpdate({...update,compareAmount:24000}),/valid price/);
 assert.throws(()=>validateProductUpdate({...update,amount:250.5}),/valid price/);
 assert.equal((await db.query('SELECT count(*)::int AS count FROM commerce.order_events')).rows[0].count,1);
});
test('unrecognised dashboard actions do not create administrator access',async t=>{
 const {db,pool}=await fixture(t);
 await assert.rejects(()=>manageStore(pool,{action:'create-owner',email:'attacker@example.com'},'owner@example.com'),/Unknown store action/);
 assert.equal((await db.query('SELECT count(*)::int AS count FROM commerce.merchant_owners')).rows[0].count,0);
});
test('pagination rejects negative, SQL-like or unbounded input',()=>{
 for(const value of ['-1','0;SELECT','10001','1.5'])assert.throws(()=>listOffset(new Request(`https://example.com/?offset=${encodeURIComponent(value)}`)));
 assert.equal(listOffset(new Request('https://example.com/?offset=25')),25);
});
