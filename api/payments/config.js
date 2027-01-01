import { json, testCheckoutEnabled, deliveryZones } from '../../server/paystack.js';
export function GET() { return json({ enabled: testCheckoutEnabled() && Boolean(process.env.DATABASE_URL), mode: 'test', deliveryPriced: true, deliveryZones }); }
