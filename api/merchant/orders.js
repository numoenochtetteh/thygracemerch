import { requireMerchant } from '../../server/identity.js';
import { getDbPool } from '../../server/orders.js';
import { apiError,json } from '../../server/paystack.js';
import { listOffset,orderColumns } from '../../server/merchant.js';
export async function GET(request){try{const db=getDbPool();await requireMerchant(request,process.env,db);const {rows}=await db.query(`SELECT ${orderColumns} FROM commerce.orders ORDER BY created_at DESC,reference DESC LIMIT 25 OFFSET $1`,[listOffset(request)]);return json({orders:rows});}catch(error){return apiError(error);}}
