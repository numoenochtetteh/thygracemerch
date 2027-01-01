-- Apply to the isolated paystack-test-checkout branch only.
CREATE SCHEMA IF NOT EXISTS commerce;
CREATE TABLE commerce.orders (
  reference text PRIMARY KEY CHECK (reference ~ '^tg-test-[a-f0-9-]{36}$'),
  mode text NOT NULL DEFAULT 'test' CHECK (mode = 'test'),
  payment_status text NOT NULL DEFAULT 'pending' CHECK (payment_status IN ('pending', 'failed', 'paid')),
  currency text NOT NULL CHECK (currency = 'GHS'),
  subtotal integer NOT NULL CHECK (subtotal > 0),
  shipping_amount integer NOT NULL CHECK (shipping_amount IN (5000, 7000)),
  amount integer NOT NULL CHECK (amount = subtotal + shipping_amount),
  customer jsonb NOT NULL CHECK (jsonb_typeof(customer) = 'object'),
  delivery jsonb NOT NULL CHECK (jsonb_typeof(delivery) = 'object'),
  items jsonb NOT NULL CHECK (jsonb_typeof(items) = 'array' AND jsonb_array_length(items) BETWEEN 1 AND 20),
  provider_transaction_id text UNIQUE,
  paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((payment_status = 'paid') = (paid_at IS NOT NULL AND provider_transaction_id IS NOT NULL))
);
CREATE INDEX orders_created_at_idx ON commerce.orders (created_at DESC);
REVOKE ALL ON SCHEMA commerce FROM PUBLIC;
REVOKE ALL ON commerce.orders FROM PUBLIC;
