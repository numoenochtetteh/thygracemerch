import { createAuthClient, type ReactBetterAuthClient } from '@neon/auth';
import { BetterAuthReactAdapter } from '@neon/auth/react/adapters';
type AuthClient = ReactBetterAuthClient;
let client: AuthClient | null = null;
export async function getAuthClient() {
  if (client) return client;
  const response = await fetch('/api/account/config', { cache: 'no-store' });
  if (!response.headers.get('content-type')?.includes('application/json')) return null;
  const config = await response.json();
  if (!response.ok || !config.enabled || !config.authUrl) return null;
  client = createAuthClient(config.authUrl, { adapter: BetterAuthReactAdapter({ fetchOptions: { credentials: 'include' } }) });
  return client;
}
export async function accountRequest(path: string, body?: unknown) {
  const auth = await getAuthClient();
  if (!auth) throw new Error('Account access is being prepared.');
  const { data, error } = await auth.token();
  if (error || !data?.token) throw new Error('Please sign in again.');
  const response = await fetch(path, { method: body === undefined ? 'GET' : 'POST', cache: 'no-store', headers: { Authorization: `Bearer ${data.token}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || 'The request could not be completed.');
  return payload;
}
export type StoreOrder = { reference: string; payment_status: string; amount: number; shipping_amount?: number; created_at: string; inventory_state: string; fulfilment_status: string; delivery_note: string; version: number; customer?: { name: string; email: string; phone: string; address: string }; items: Array<{ handle: string; title: string; color: string; size: string; quantity: number }> };
export const orderMoney = (amount: number) => `GH₵${(amount / 100).toFixed(2)}`;
