import { json, testCheckoutEnabled } from '../../server/paystack.js';
export function GET() { return json({ enabled: testCheckoutEnabled(), mode: 'test', deliveryPriced: false }); }
