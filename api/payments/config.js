import { json, testCheckoutEnabled, deliveryZones } from '../../server/paystack.js';
export function GET() { return json({ enabled: testCheckoutEnabled(), mode: 'test', deliveryPriced: true, deliveryZones }); }
