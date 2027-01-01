import { json, checkoutState, deliveryZones } from '../../server/paystack.js';
export function GET() { return json({ ...checkoutState(), deliveryPriced: true, deliveryZones }); }
