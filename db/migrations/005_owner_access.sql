-- Explicit client-approved owner email. Requires a verified Neon Auth identity.
-- No other signup acquires owner permissions. Does not create or email a user.
INSERT INTO commerce.merchant_owners(email, enabled)
VALUES ('thygracemerch@gmail.com', true)
ON CONFLICT (email) DO UPDATE SET enabled = EXCLUDED.enabled;
