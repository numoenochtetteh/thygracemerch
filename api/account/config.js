import { accountConfig } from '../../server/identity.js';
import { json } from '../../server/paystack.js';
export function GET(){return json(accountConfig());}
