import { verifiedIdentity,isMerchant } from '../../server/identity.js';
import { getDbPool } from '../../server/orders.js';
import { apiError,json } from '../../server/paystack.js';
export async function GET(request){try{const db=getDbPool();const user=await verifiedIdentity(request,process.env,db);return json({email:user.email,merchant:await isMerchant(user,db)});}catch(error){return apiError(error);}}
