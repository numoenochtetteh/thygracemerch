import { apiError, initializePayment } from '../../server/paystack.js';
export async function POST(request) {
  try { return await initializePayment(request); } catch (error) { return apiError(error); }
}
