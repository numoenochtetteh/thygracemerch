import { getDbPool } from '../../server/orders.js';
import { apiError,json } from '../../server/paystack.js';
export async function GET(){if(process.env.STOCK_CHECKOUT_ENABLED!=='true')return json({managed:false});try{const db=getDbPool();const {rows}=await db.query('SELECT p.handle,p.amount,p.compare_amount,p.active,s.color,s.size,(p.active AND s.on_hand>s.reserved) AS available FROM commerce.products p JOIN commerce.stock s USING(handle) ORDER BY p.handle,s.color,s.size');return json({managed:true,variants:rows});}catch(error){return apiError(error);}}
