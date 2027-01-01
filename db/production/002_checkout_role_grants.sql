-- Create checkout_live_app with Neon access=read_only, schemas=[commerce] first.
-- It must not be a member of neon_superuser. Never use a database-owner credential in the app.
GRANT INSERT ON commerce.orders TO checkout_live_app;
GRANT UPDATE (payment_status, provider_transaction_id, paid_at, updated_at) ON commerce.orders TO checkout_live_app;
