import { apiError, verifyPayment } from '../../server/paystack.js';
export async function POST(request) {
  try { return await verifyPayment(request); } catch (error) { return apiError(error); }
}
