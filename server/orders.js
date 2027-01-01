import pg from 'pg';
import { attachDatabasePool } from '@vercel/functions';

let pool;
export function getOrderStore(env = process.env) {
  if (env.VERCEL_ENV !== 'preview' || !env.DATABASE_URL) throw new Error('Preview order database is unavailable');
  if (!pool) {
    pool = new pg.Pool({ connectionString: env.DATABASE_URL, max: 3, connectionTimeoutMillis: 10000, idleTimeoutMillis: 5000, statement_timeout: 10000 });
    pool.on('error', () => console.error('Order database connection failed'));
    attachDatabasePool(pool);
  }
  return createOrderStore(pool);
}

// Parameterized SQL only. Credentials and customer records never enter browser responses.
export function createOrderStore(db) {
  return {
    async create(reference, order) {
      await db.query(`INSERT INTO commerce.orders (reference, currency, subtotal, shipping_amount, amount, customer, delivery, items)
        VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8::jsonb)`,
      [reference, order.currency, order.subtotal, order.delivery.amount, order.amount, JSON.stringify(order.customer), JSON.stringify(order.delivery), JSON.stringify(order.items)]);
    },
    async find(reference) {
      const { rows } = await db.query('SELECT reference, amount, currency, payment_status FROM commerce.orders WHERE reference = $1 AND mode = $2', [reference, 'test']);
      return rows[0] || null;
    },
    async record(reference, amount, status, transactionId) {
      // Atomic, monotonic confirmation: duplicate callbacks/webhooks cannot downgrade a paid order.
      const { rows } = await db.query(`UPDATE commerce.orders SET
        payment_status = CASE WHEN payment_status = 'paid' THEN 'paid' ELSE $3 END,
        provider_transaction_id = CASE WHEN payment_status = 'paid' THEN provider_transaction_id WHEN $3 = 'paid' THEN $4 ELSE provider_transaction_id END,
        paid_at = CASE WHEN payment_status = 'paid' THEN paid_at WHEN $3 = 'paid' THEN now() ELSE paid_at END,
        updated_at = now()
        WHERE reference = $1 AND amount = $2 AND mode = 'test'
        RETURNING reference, amount, currency, payment_status`, [reference, amount, status, transactionId]);
      if (!rows[0]) throw new Error('Order not found for payment');
      return rows[0];
    },
  };
}
