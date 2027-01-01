-- Substitute checkout_live_app only when applying to production, after Auth exists there.
GRANT SELECT ON commerce.products, commerce.stock, commerce.merchant_owners, commerce.order_events TO checkout_app;
GRANT UPDATE (amount, compare_amount, active, version, updated_at) ON commerce.products TO checkout_app;
GRANT UPDATE (on_hand, reserved, version) ON commerce.stock TO checkout_app;
GRANT UPDATE (inventory_state, fulfilment_status, delivery_note, version) ON commerce.orders TO checkout_app;
GRANT INSERT ON commerce.order_events TO checkout_app;
GRANT USAGE ON SEQUENCE commerce.order_events_id_seq TO checkout_app;
GRANT USAGE ON SCHEMA neon_auth TO checkout_app;
GRANT SELECT (id, email, "emailVerified", banned) ON neon_auth."user" TO checkout_app;
