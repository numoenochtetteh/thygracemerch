CREATE TABLE commerce.products (
  handle text PRIMARY KEY,
  title text NOT NULL,
  amount integer NOT NULL CHECK (amount > 0),
  compare_amount integer CHECK (compare_amount > amount),
  active boolean NOT NULL DEFAULT false,
  version integer NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE commerce.stock (
  handle text NOT NULL REFERENCES commerce.products(handle),
  color text NOT NULL,
  size text NOT NULL CHECK (size IN ('M','L','XL','2XL','3XL')),
  on_hand integer NOT NULL DEFAULT 0 CHECK (on_hand >= 0),
  reserved integer NOT NULL DEFAULT 0 CHECK (reserved >= 0 AND reserved <= on_hand),
  version integer NOT NULL DEFAULT 1,
  PRIMARY KEY (handle, color, size)
);
CREATE TABLE commerce.merchant_owners (
  email text PRIMARY KEY CHECK (email = lower(email)),
  enabled boolean NOT NULL DEFAULT true
);
ALTER TABLE commerce.orders ADD COLUMN inventory_state text NOT NULL DEFAULT 'not_required' CHECK (inventory_state IN ('not_required','reserved','released','committed','needs_review'));
ALTER TABLE commerce.orders ADD COLUMN fulfilment_status text NOT NULL DEFAULT 'unfulfilled' CHECK (fulfilment_status IN ('unfulfilled','processing','dispatched','delivered','on_hold'));
ALTER TABLE commerce.orders ADD COLUMN delivery_note text NOT NULL DEFAULT '';
ALTER TABLE commerce.orders ADD COLUMN version integer NOT NULL DEFAULT 1;
CREATE TABLE commerce.order_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  reference text REFERENCES commerce.orders(reference),
  actor text NOT NULL,
  event text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO commerce.products(handle,title,amount,compare_amount) VALUES ('king-jesus-tee','King Jesus Tee',25000,30000),('word-piece','WORD Piece',25000,30000),('purpose-life-tee','Purpose Tee',25000,30000);
INSERT INTO commerce.stock(handle,color,size) SELECT handle,color,size FROM (VALUES ('king-jesus-tee','Black'),('word-piece','Black'),('word-piece','White'),('purpose-life-tee','White')) v(handle,color) CROSS JOIN (VALUES ('M'),('L'),('XL'),('2XL'),('3XL')) s(size);
REVOKE ALL ON commerce.products, commerce.stock, commerce.merchant_owners, commerce.order_events FROM PUBLIC;
