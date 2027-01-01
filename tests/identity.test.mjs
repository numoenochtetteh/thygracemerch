import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPair, SignJWT, jwtVerify } from 'jose';
import { verifiedIdentity, requireMerchant, accountConfig } from '../server/identity.js';
const authUrl='https://auth.example.com/neondb/auth';
const env={ACCOUNT_FEATURES_ENABLED:'true',NEON_AUTH_BASE_URL:authUrl,NEON_AUTH_JWKS_URL:authUrl+'/.well-known/jwks.json'};
const id='00000000-0000-4000-8000-000000000000';
const {publicKey,privateKey}=await generateKeyPair('EdDSA');
const verifier=(token,_jwks,options)=>jwtVerify(token,publicKey,options);
async function request(claims={},options={}) {
 let token=new SignJWT({email:'untrusted@example.com',role:'admin',...claims}).setProtectedHeader({alg:'EdDSA'}).setSubject(id).setIssuer(options.issuer||'https://auth.example.com').setAudience(options.audience||'https://auth.example.com').setIssuedAt().setExpirationTime(options.expiration||'5m');
 return new Request('https://store.example.com/api/merchant/orders',{headers:{Authorization:`Bearer ${await token.sign(privateKey)}`}});
}
function db({verified=true,banned=false,owner=false,email='owner@example.com',exists=true}={}) {
 return {async query(sql,params){
   if(sql.includes('neon_auth."user"')) {assert.equal(params[0],id);return {rows:exists?[{id,email,emailVerified:verified,banned}]:[]};}
   if(sql.includes('merchant_owners')){assert.equal(params[0],email.toLowerCase());return {rows:owner?[{email}]:[]};}
   throw new Error('Unexpected data access');
 }};
}
test('accounts remain disabled until explicitly configured',()=>{
 assert.equal(accountConfig({}).enabled,false);assert.equal(accountConfig({...env,ACCOUNT_FEATURES_ENABLED:'false'}).authUrl,null);
});
test('anonymous request is rejected before any customer data is accessed',async()=>{
 await assert.rejects(()=>verifiedIdentity(new Request('https://store.example.com'),env,{query(){throw new Error('Data accessed');}},verifier),/Please sign in/);
});
test('JWTs are verified with the expected issuer, audience and expiration',async()=>{
 for(const options of [{issuer:'https://wrong.example.com'},{audience:'https://wrong.example.com'},{expiration:'-1s'}]){
   const req=await request({},options);await assert.rejects(()=>verifiedIdentity(req,env,db(),verifier),/session expired/);
 }
});
test('signed JWT email/admin claims cannot override the current database identity',async()=>{
 const user=await verifiedIdentity(await request(),env,db({email:'Buyer@Example.com'}),verifier);
 assert.equal(user.email,'buyer@example.com');
 const req=await request();await assert.rejects(()=>requireMerchant(req,env,db({owner:false}),verifier),/cannot access/);
});
test('unverified, banned and removed accounts cannot read orders',async()=>{
 for(const options of [{verified:false},{banned:true},{exists:false}]){const req=await request();await assert.rejects(()=>verifiedIdentity(req,env,db(options),verifier),/Verify your email/);}
});
test('only an enabled owner allowlist entry grants dashboard access',async()=>{
 const user=await requireMerchant(await request(),env,db({owner:true}),verifier);assert.equal(user.email,'owner@example.com');
});
test('unsigned and malformed bearer values are rejected',async()=>{
 const req=new Request('https://store.example.com',{headers:{Authorization:'Bearer unsigned.payload.signature'}});
 await assert.rejects(()=>verifiedIdentity(req,env,db(),verifier),/session expired/);
});
