import { requireMerchant } from '../../server/identity.js';
import { getDbPool } from '../../server/orders.js';
import { apiError,json } from '../../server/paystack.js';
export async function GET(request){try{const db=getDbPool();await requireMerchant(request,process.env,db);const products=await db.query('SELECT handle,title,amount,compare_amount,active,version FROM commerce.products ORDER BY handle');const stock=await db.query('SELECT handle,color,size,on_hand,reserved,version FROM commerce.stock ORDER BY handle,color,size');return json({products:products.rows,stock:stock.rows});}catch(error){return apiError(error);}}
