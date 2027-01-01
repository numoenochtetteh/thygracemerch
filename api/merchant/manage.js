import { requireMerchant } from '../../server/identity.js';
import { getDbPool } from '../../server/orders.js';
import { apiError,json,readBody,requestOrigin } from '../../server/paystack.js';
import { manageStore } from '../../server/merchant.js';
export async function POST(request){try{requestOrigin(request);const db=getDbPool();const user=await requireMerchant(request,process.env,db);await manageStore(db,await readBody(request),user.email);return json({saved:true});}catch(error){return apiError(error);}}
