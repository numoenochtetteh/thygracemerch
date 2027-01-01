import { apiError, receiveWebhook } from '../../server/paystack.js';
export async function POST(request) {
  try { return await receiveWebhook(request); } catch (error) { return apiError(error); }
}
