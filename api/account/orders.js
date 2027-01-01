import { verifiedIdentity } from '../../server/identity.js';
import { getDbPool } from '../../server/orders.js';
import { apiError,json } from '../../server/paystack.js';
import { listOffset } from '../../server/merchant.js';
export async function GET(request){try{const db=getDbPool();const user=await verifiedIdentity(request,process.env,db);const {rows}=await db.query("SELECT reference,payment_status,currency,amount,items,created_at,fulfilment_status,delivery_note,inventory_state FROM commerce.orders WHERE lower(customer->>'email')=$1 ORDER BY created_at DESC,reference DESC LIMIT 25 OFFSET $2",[user.email,listOffset(request)]);return json({orders:rows});}catch(error){return apiError(error);}}
