# Paystack test checkout

This branch is a Preview-only payment rehearsal. The live storefront remains unchanged.

## Included

- Current cart passes directly to `/checkout` (no reselecting items in a hosted store).
- Server computes GHS totals from an allowlist of three current products, allowed colours and M–3XL sizes.
- Paystack's hosted checkout handles payment details. No card details enter the storefront.
- Server verifies reference, amount, currency, test domain and integration metadata before showing success.
- A signed session token prevents arbitrary transaction lookups. Verification exposes no customer data.
- Test contact details and item selections are recorded as Paystack transaction metadata.
- Every payment endpoint refuses production deployments and live secret keys.

## Preview environment

`PAYSTACK_SECRET_KEY` must be stored as a Secret for Preview, beginning `sk_test_`. Never use a VITE_ prefix. There is no public-key requirement for the hosted redirect flow.

Open the branch preview, choose a tee and continue through Cart → Checkout. Use synthetic contact details and Paystack's test payment controls. On return, check the reference against Paystack's Test Transactions page. Cart remains intact throughout the rehearsal.

## Delivery rates

Client-approved Ghana rates: GH₵50 within Accra; GH₵70 beyond Accra. The selected zone is priced on the server and included in the Paystack total and metadata. International delivery is not offered by this test checkout.

## Still required before live payments

1. Confirm delivery coverage and any international delivery process before accepting orders outside Ghana.
2. Durable order storage, owner order access, stock controls and authenticated webhook processing. This test verifies on customer return; it does not provide background fulfilment.
3. Confirmation-email delivery setup and approved business support details.
4. Approved live Paystack account and secure live environment configuration.
5. Successful live release checks, including duplicate callbacks, delayed confirmation and failed payment handling.

Do not enter callback or webhook URLs in the Paystack dashboard yet. The callback URL is supplied by the server per test transaction. No webhook is implemented or required for this read-only rehearsal; a webhook must not acknowledge fulfilment that has not been recorded durably.

## Validation

`node --test tests/paystack.test.mjs`
`npx tsc --noEmit -p tsconfig.app.json`
`npm run build`
