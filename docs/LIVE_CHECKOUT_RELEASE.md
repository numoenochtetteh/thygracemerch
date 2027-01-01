# Live checkout release preparation

## Current state

- Live checkout code is prepared on the payment feature branch. Production is not deployed or enabled.
- Paystack Production secret was saved by the project owner. Its value has not been read back.
- The production orders table and restricted checkout_live_app role have been provisioned, and the Production DATABASE_URL has been saved. Stock and account migrations below remain pending.
- Test orders and the test connection remain on paystack-test-checkout. A real order is never stored in that test branch.

## Production database changes to review

Project: wandering-pine-29711817 (thygracemerch).
Branch: br-patient-violet-blloqeep (production).
Database: neondb.

1. Apply db/production/001_live_orders.sql: create the commerce schema and orders table, constrain mode to live and references to tg-live-, and deny PUBLIC access. There are no existing production application tables or orders to migrate.
2. Create checkout_live_app with read_only access restricted to commerce. Do not use admin access or neon_superuser.
3. Apply db/production/002_checkout_role_grants.sql: grant INSERT and column-level UPDATE for payment status, provider transaction id and timestamps only. SELECT is supplied by the role's read_only setting. No DELETE or ability to update saved customer/items/amounts.
4. Store its pooled, TLS-verified URL in Vercel DATABASE_URL as a Production Secret. Never overwrite Preview DATABASE_URL.

The SQL is versioned in those two files. This setup alone does not deploy code, activate new payments or charge a customer.

## Payment modes

Preview requires sk_test_; Production requires sk_live_. Other environments and mixed modes are refused. Production requests must come from https://thygracemerch.com, and callbacks use that same origin. Provider verification checks the saved order, reference, amount, GHS currency, mode and integration metadata.

Both CHECKOUT_LIVE_ENABLED=true and STOCK_CHECKOUT_ENABLED=true are required to start a live payment. Leave it unset/false until ready. Pausing it stops new payments while already-started payments can still be verified or confirmed by signed webhooks.

A pending order is stored before Paystack is contacted. The restricted DB role cannot change saved items, contact information or amounts. Provider failures keep that pending record for reconciliation. Confirmations atomically update the same order. No shipment or email is triggered by this code.

The production receipt page shows the saved order reference and amount. Its cart is cleared once only when the current cart exactly matches the cart used for the payment. Test carts are kept. A changed cart is preserved.

## Webhook setup and evidence

After the production endpoint is deployed, the live webhook destination will be:
https://thygracemerch.com/api/payments/webhook

Do not save it as active until the endpoint exists. In Paystack Live Mode, configure it and add PAYSTACK_WEBHOOK_SECRET to Vercel Production if a dedicated whsec_ signing secret is generated. Timestamped signatures are mandatory when that secret is configured. Legacy x-paystack-signature remains supported for integrations still signed with the secret key. No private key belongs in chat, Git or a VITE_ variable.

Before enabling live checkout, configure and test the equivalent test webhook at the payment branch preview URL. Confirm a charge.success event reaches the endpoint and commits a paid status without relying on browser return. Local mocked webhook tests do not prove provider delivery. Confirm Vercel protection permits provider access without disabling protection broadly.

## Operational decisions before launch

The owner can inspect private orders in Neon Console. The owner dashboard and stock reservations are implemented on the feature branch, with activation pending the operations migrations and verified sign-in setup. Automatic order emails are not implemented. Confirm how the client will monitor new paid orders and manage available sizes/stock before opening sales. Paystack dashboard payments alone should not be used to infer the saved delivery/item details.

Pre-approved status permits payments under Paystack's rules, with additional reviews potentially continuing. Confirm payout readiness and monitor any further information requests.

## Deployment and verification

Keep the feature branch Preview deployment available. Do not merge/promote production until the database is provisioned, webhook delivery is verified and the release is authorized.

After an authorized production release, verify config/origin handling and make a small real payment only with the payer's explicit authorization. Confirm Paystack live transaction, Neon paid record and customer receipt match. Test a repeat notification without creating duplicate orders. Check client access and the delivery process. Do not call the live payment path using test details or test cards.

## Validation

- node --test tests/paystack.test.mjs
- npx tsc --noEmit -p tsconfig.app.json
- node scripts/check-catalog.cjs
- npm run build

## Stock and owner dashboard activation

See STORE_HANDOVER.md for the exact pending migrations, identity settings and stock-entry workflow. Do not enable account or stock flags before those prerequisites pass.
