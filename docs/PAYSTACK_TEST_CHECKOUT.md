# Paystack test checkout

This branch provides the payment rehearsal and live-release preparation. The deployed live storefront remains unchanged. See LIVE_CHECKOUT_RELEASE.md for production setup and outstanding launch checks.

## Included

- The cart passes directly to `/checkout`. Server prices the three current products and allowed colours/sizes, including GH₵50 Accra or GH₵70 beyond Accra delivery.
- Paystack hosted checkout handles payment details. No card details enter the storefront.
- A pending order is saved before contacting Paystack. Items, customer details, delivery and totals are immutable to the application role after insertion.
- Server verification checks the stored order, reference, amount, GHS currency, test domain and integration metadata before atomically recording payment.
- Signed receipt tokens authorize customer-return verification; responses contain no customer data.
- Duplicate callbacks/webhooks update the same reference. A paid order cannot be downgraded by a delayed pending/failed response.
- Signed charge.success webhooks re-query Paystack before saving. DB/provider failures are acknowledged only after a successful retry. No stock, emails or fulfilment actions run in this test phase.
- Preview payments refuse live keys; production support is prepared separately behind an explicit launch switch. Cart is deliberately kept during testing.

## Database and environment

Neon project `wandering-pine-29711817`, test branch `br-fancy-dew-blw0jfcq` (`paystack-test-checkout`), database `neondb`, schema `commerce`. The project's default production branch is untouched.

Migration code lives in `db/migrations`. Version 001 creates the test-only orders table. Create the restricted `checkout_app` role with read_only access on commerce (not admin), then apply 002. The app can insert orders, select them and update only payment-status columns; it cannot delete records or change saved totals/contact/item data.

Vercel Preview Secrets:

- `PAYSTACK_SECRET_KEY`: test secret (`sk_test_...`).
- `DATABASE_URL`: pooled TLS connection for `checkout_app`, scoped to `feat/paystack-test-checkout` only. Never prefix it with VITE_.
- `PAYSTACK_WEBHOOK_SECRET`: optional `whsec_...` signing secret. When set, timestamped Paystack-Signature validation is mandatory. Until generated, the documented legacy x-paystack-signature uses the test secret.

No database credentials belong in Git, public API responses or client bundles. Neon Console's Tables view can inspect test orders; there is no public order-list endpoint.

## Rehearsal

Open the branch preview and use synthetic contact details. Make a new test payment, return to the same tab and check the saved order in Neon. Test sessions created before storage was added have no database record; start a new checkout for them.

The callback URL is supplied per transaction. For background confirmation, configure the Paystack **test-mode** webhook URL as the stable branch preview URL followed by `/api/payments/webhook`. Vercel deployment protection must allow that endpoint to be reached by Paystack. Until configured and verified end-to-end, background webhook delivery is not active; customer-return verification still saves payment status.

## Before real orders

- Private owner order-management access, stock controls and operational order notifications.
- Confirmation-email delivery and approved business support details.
- Paystack live approval, a separate live database/configuration and an explicitly authorized production release.
- Live readiness checks including abandoned checkout, delayed confirmation, duplicates, refunds and delivery coverage.

## Validation

`node --test tests/paystack.test.mjs`
`node scripts/check-catalog.cjs`
`npx tsc --noEmit -p tsconfig.app.json`
`npm run build`
