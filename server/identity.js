import { createRemoteJWKSet, jwtVerify } from 'jose';
import { getDbPool } from './orders.js';
import { StoreError } from './store-errors.js';
const keysets = new Map();
export function accountConfig(env = process.env) {
  return { enabled: env.ACCOUNT_FEATURES_ENABLED === 'true' && Boolean(env.NEON_AUTH_BASE_URL && env.NEON_AUTH_JWKS_URL), authUrl: env.ACCOUNT_FEATURES_ENABLED === 'true' ? env.NEON_AUTH_BASE_URL : null };
}
export async function verifiedIdentity(request, env = process.env, db, verify = jwtVerify) {
  if (!accountConfig(env).enabled) throw new StoreError('Account access is being prepared. Guest checkout remains available.', 503);
  const header = request.headers.get('authorization') || '';
  if (!/^Bearer [A-Za-z0-9_.-]{20,12000}$/.test(header)) throw new StoreError('Please sign in.',401);
  const base = new URL(env.NEON_AUTH_BASE_URL);
  const jwks = new URL(env.NEON_AUTH_JWKS_URL);
  if(base.protocol !== 'https:' || jwks.origin !== base.origin) throw new StoreError('Account service is unavailable.',503);
  if(!keysets.has(jwks.href)) keysets.set(jwks.href,createRemoteJWKSet(jwks,{timeoutDuration:5000}));
  let payload;
  try { ({payload}=await verify(header.slice(7),keysets.get(jwks.href),{algorithms:['EdDSA'],issuer:base.origin,audience:base.origin,requiredClaims:['sub','exp','iat']})); }
  catch { throw new StoreError('Your session expired. Please sign in again.',401); }
  if(typeof payload.sub!=='string' || !/^[a-f0-9-]{36}$/i.test(payload.sub)) throw new StoreError('Invalid session.',401);
  db ||= getDbPool(env);
  const { rows }=await db.query('SELECT id,email,"emailVerified",banned FROM neon_auth."user" WHERE id=$1',[payload.sub]);
  const user=rows[0];
  if(!user || user.banned || user.emailVerified!==true) throw new StoreError('Verify your email before viewing orders.',403);
  return { id:user.id,email:user.email.toLowerCase() };
}
export async function isMerchant(user,db) {
  const {rows}=await db.query('SELECT email FROM commerce.merchant_owners WHERE email=$1 AND enabled=true',[user.email]);
  return Boolean(rows[0]);
}
export async function requireMerchant(request,env=process.env,db,verify) {
  db ||= getDbPool(env);
  const user=await verifiedIdentity(request,env,db,verify);
  if(!await isMerchant(user,db)) throw new StoreError('This account cannot access the store dashboard.',403);
  return user;
}
