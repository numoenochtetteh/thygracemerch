-- Client instruction: 100 of every design / colour / size (20 variants).
-- One-time initial entry only; never overwrite subsequent stock edits or reservations.
WITH seeded AS (
  UPDATE commerce.stock SET on_hand=100, version=version+1
  WHERE on_hand=0 AND reserved=0 AND version=1
  RETURNING handle,color,size
)
INSERT INTO commerce.order_events(actor,event,details)
SELECT 'client-approved-setup','initial_stock',jsonb_build_object('perVariant',100,'variantCount',count(*)) FROM seeded HAVING count(*)>0;
UPDATE commerce.products SET active=true, version=version+1, updated_at=now()
WHERE active=false AND version=1;
