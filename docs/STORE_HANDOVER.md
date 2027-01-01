# ThyGraceMerch store handover and activation plan

## Client decisions

Every tee sells for GH₵250, with GH₵300 displayed as the original price. Accra delivery is GH₵50; other Ghana locations cost GH₵70. Historical paid orders retain their original amounts.

Owner dashboard email: thygracemerch@gmail.com. Public support phone: 0544603588 (+233544603588). This phone is not a payout instruction. The client must verify the settlement bank/MoMo destination in Paystack's Account/payout settings.

King Jesus: Black only. WORD Piece: Black and White. Purpose: White only. Sizes M, L, XL, 2XL and 3XL. The client subsequently supplied 100 pieces of every size and colour for each tee: 20 variants, 2,000 total. Migration 006 records that initial entry once without overwriting later stock edits.

## Approved database changes

Project wandering-pine-29711817, database neondb:
- Test branch br-fancy-dew-blw0jfcq (paystack-test-checkout).
- Production branch br-patient-violet-blloqeep (production).

Apply db/migrations/003_store_operations.sql on each branch: creates products, stock, owner allowlist and audit tables, adds inventory/delivery/version columns to orders, seeds three inactive GH₵250/GH₵300 products and 20 zero-stock variants, and denies PUBLIC table access. Existing orders are retained with inventory_state=not_required and unchanged prices.

Apply 004_store_operations_grants.sql after managed Auth exists: restricted app SELECT plus column-level updates for catalogue, inventory, delivery and versions; audit INSERT/sequence usage; read only the identity fields needed to check verified users. Use checkout_app on test and substitute checkout_live_app on production. No DELETE, schema-admin or saved-order amount/customer edits.

Apply 005_owner_access.sql on each branch: dashboard access only for the supplied client email. Access additionally requires a current, verified, unbanned identity; JWT role/email claims do not grant ownership.

The client approved the versioned plan. Migrations 003–005 have been applied to both branches, including restricted grants and the sole owner email. Managed Auth is provisioned on both branches. Automatic approval review rejected the email-verification configuration again; that configuration remains blocked, and account features remain disabled.

## Exact pending identity setup — require approval

Managed Neon Auth was provisioned on test, with the stable feature preview as a trusted origin. It is not yet activated in the app. Provision the same managed service on production, keeping branches separate. Configure email/password service to require email verification, use OTP verification on signup/signin and revoke sessions after password resets. Website sign-in itself uses emailed one-time codes, not a website password.

Trust only the stable test deployment on test and https://thygracemerch.com on production (add www only if actually used). Configure a client-owned production SMTP provider; Neon's shared development email service is not the launch mail setup. No SMTP account or credentials have been provided, and no verification emails have been sent by this work.

Save each branch's NEON_AUTH_BASE_URL and same-origin NEON_AUTH_JWKS_URL to its matching Vercel environment. Enable ACCOUNT_FEATURES_ENABLED only after verified client login, non-owner denial and customer order isolation pass. Owner page: /manage; customer order history: /account.

## Client stock management

Sign in with thygracemerch@gmail.com, open Store dashboard and count stock separately for each colour and size. Enter physical on-hand quantities, then activate products that can be sold. Reserved pieces cannot be removed by stock edits. Prices and stock use version checks to reject stale updates.

New checkout reserves available stock transactionally before Paystack initialization. Verified successful payment consumes stock once. Confirmed failure releases it. Abandoned pending reservations require owner review and explicit release in the dashboard; there is no automatic reservation expiry. A late payment after release consumes remaining stock if available, otherwise marks the paid order for stock review and blocks delivery progression. Resolve with the customer, including a Paystack refund where appropriate; the dashboard does not issue refunds or silently cancel paid orders.

Paid orders progress from unfulfilled to processing to dispatched to delivered. Customer-visible delivery notes belong in the order update field. Review paid and stock-review orders daily. This version has no automated order email/notification service; use the dashboard and Paystack notifications until that is implemented and tested.

## Before opening real sales

1. Apply the approved database/identity setup above, then test owner access, customer isolation, stock entry and delivery updates on Preview.
2. Verify Paystack webhook delivery independent of browser return. Preview protection currently blocks unauthenticated provider callbacks; use an approved narrowly scoped solution rather than removing all protection. Production endpoint is /api/payments/webhook and must exist before configuration.
3. Deploy the reviewed feature to production with CHECKOUT_LIVE_ENABLED=false. Confirm Production uses live Paystack credentials and production database; Preview keeps test credentials and test database.
4. Confirm the client-supplied stock counts and verify catalogue prices and Ghana delivery totals. Enable STOCK_CHECKOUT_ENABLED and then CHECKOUT_LIVE_ENABLED only when release checks pass.
5. With the payer's explicit agreement to the amount, perform one small real purchase. Match Paystack transaction, paid order, stock decrement and receipt; check duplicate notification handling. Do not use test cards/details on the live path.
6. Verify Paystack payout destination and any continuing compliance requests. Give the client their own project access, not developer passwords. No paid service upgrade has been requested or made.

If stopping sales, set CHECKOUT_LIVE_ENABLED=false and redeploy. Keep verification/webhooks available for already-started payments. Never restore old order/stock snapshots over newly paid orders.

## Validation completed locally

Payment and identity functional tests, actual Postgres-compatible SQL tests using ephemeral PGlite, catalogue checks, TypeScript and production build. Local SQL tests do not prove provider email/webhook delivery or multi-connection production load. Remote owner login, final launch and a real purchase remain pending.

## Release record

The client authorized production publication of GH₵250/GH₵300 prices and colour labels beside the WORD Piece name. Checkout remains paused until provider webhook delivery is checked. Auth remains disabled pending the separately blocked settings and production SMTP setup.
