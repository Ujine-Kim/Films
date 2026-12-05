import { Pool, types, defaults } from 'pg';

// Columns are TIMESTAMP (no time zone) and hold UTC. Read and write them as UTC
// whatever the machine's time zone is — otherwise rental end times and code
// expiry shift by the local UTC offset (e.g. 3 hours on a computer set to Moscow).
types.setTypeParser(types.builtins.TIMESTAMP, (s: string) => new Date(s.replace(' ', 'T') + 'Z'));
defaults.parseInputDatesAsUTC = true;

const pool = new Pool({
  connectionString: process.env.DATABASE_URL || 'postgres://armenak:armenak@localhost:5432/armenak_films',
  options: '-c timezone=UTC', // NOW() in UTC too
});

// Auto-create tables on startup
export async function initDB() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      email VARCHAR(255) UNIQUE NOT NULL,
      created_at TIMESTAMP DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS magic_codes (
      id SERIAL PRIMARY KEY,
      email VARCHAR(255) NOT NULL,
      code VARCHAR(6) NOT NULL,
      expires_at TIMESTAMP NOT NULL,
      used BOOLEAN DEFAULT FALSE
    );
    ALTER TABLE magic_codes ADD COLUMN IF NOT EXISTS attempts INTEGER NOT NULL DEFAULT 0;
    CREATE TABLE IF NOT EXISTS purchases (
      id SERIAL PRIMARY KEY,
      user_id INTEGER REFERENCES users(id),
      film_slug VARCHAR(100) NOT NULL,
      type VARCHAR(10) CHECK (type IN ('rent', 'buy')),
      expires_at TIMESTAMP,
      created_at TIMESTAMP DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS orders (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id),
      film_slug VARCHAR(100) NOT NULL,
      type VARCHAR(10) NOT NULL CHECK (type IN ('rent', 'buy')),
      amount NUMERIC(10, 2) NOT NULL,
      currency VARCHAR(3) NOT NULL DEFAULT 'RUB',
      status VARCHAR(20) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'paid', 'canceled')),
      provider VARCHAR(20) NOT NULL DEFAULT 'yookassa',
      provider_payment_id VARCHAR(100) UNIQUE,
      created_at TIMESTAMP DEFAULT NOW(),
      paid_at TIMESTAMP
    );
    ALTER TABLE purchases ADD COLUMN IF NOT EXISTS order_id INTEGER UNIQUE REFERENCES orders(id);
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS refunded_at TIMESTAMP;
    ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_status_check;
    ALTER TABLE orders ADD CONSTRAINT orders_status_check
      CHECK (status IN ('pending', 'paid', 'canceled', 'refunded'));
  `);
  console.log('Database tables ready');
}

export async function pingDB() {
  await pool.query('SELECT 1');
}

export async function findOrCreateUser(email: string) {
  const { rows } = await pool.query(
    `INSERT INTO users (email) VALUES ($1)
     ON CONFLICT (email) DO UPDATE SET email = EXCLUDED.email
     RETURNING id, email, created_at`,
    [email]
  );
  return rows[0];
}

export const MAX_CODE_ATTEMPTS = 5;

export async function saveCode(email: string, code: string) {
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
  // Only the newest code is valid: requesting a new one cancels earlier codes,
  // so repeated requests can't multiply the number of guesses.
  await pool.query(
    'UPDATE magic_codes SET used = TRUE WHERE email = $1 AND used = FALSE',
    [email]
  );
  await pool.query(
    'INSERT INTO magic_codes (email, code, expires_at) VALUES ($1, $2, $3)',
    [email, code, expiresAt]
  );
}

export async function verifyCode(email: string, code: string) {
  const { rowCount } = await pool.query(
    `UPDATE magic_codes SET used = TRUE
     WHERE email = $1 AND code = $2 AND used = FALSE AND expires_at > NOW()
       AND attempts < $3`,
    [email, code, MAX_CODE_ATTEMPTS]
  );
  if ((rowCount ?? 0) > 0) return true;

  // Wrong code: count the failed attempt against the active code.
  // After MAX_CODE_ATTEMPTS failures the code stops working.
  await pool.query(
    `UPDATE magic_codes SET attempts = attempts + 1
     WHERE email = $1 AND used = FALSE AND expires_at > NOW()`,
    [email]
  );
  return false;
}

// ── Orders ──
// A purchase (= access to a film) is created only from a paid order.

export interface Order {
  id: number;
  user_id: number;
  film_slug: string;
  type: 'rent' | 'buy';
  amount: string; // NUMERIC comes back as string, e.g. "499.00"
  currency: string;
  status: 'pending' | 'paid' | 'canceled' | 'refunded';
  provider_payment_id: string | null;
  created_at: Date;
  paid_at: Date | null;
  refunded_at: Date | null;
}

export async function createOrder(
  userId: number, filmSlug: string, type: 'rent' | 'buy', amount: number, currency = 'RUB'
): Promise<Order> {
  const { rows } = await pool.query(
    `INSERT INTO orders (user_id, film_slug, type, amount, currency)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [userId, filmSlug, type, amount.toFixed(2), currency]
  );
  return rows[0];
}

export async function setOrderPaymentId(orderId: number, paymentId: string) {
  await pool.query('UPDATE orders SET provider_payment_id = $2 WHERE id = $1', [orderId, paymentId]);
}

export async function getOrder(orderId: number): Promise<Order | null> {
  const { rows } = await pool.query('SELECT * FROM orders WHERE id = $1', [orderId]);
  return rows[0] || null;
}

/**
 * Marks the order paid and grants access in one transaction.
 * Safe to call repeatedly (duplicate webhooks, polling): access is granted once.
 * Returns true if this call is the one that granted access.
 */
export async function markOrderPaid(orderId: number, rentHours: number): Promise<boolean> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      // Not from 'refunded': a refunded payment still reads "succeeded" at YooKassa,
      // and re-checking it must not hand the film back.
      `UPDATE orders SET status = 'paid', paid_at = NOW()
       WHERE id = $1 AND status IN ('pending', 'canceled') RETURNING *`,
      [orderId]
    );
    const order: Order | undefined = rows[0];
    if (order) {
      const expiresAt = order.type === 'rent'
        ? new Date(Date.now() + rentHours * 60 * 60 * 1000)
        : null;
      await client.query(
        `INSERT INTO purchases (user_id, film_slug, type, expires_at, order_id)
         VALUES ($1, $2, $3, $4, $5) ON CONFLICT (order_id) DO NOTHING`,
        [order.user_id, order.film_slug, order.type, expiresAt, order.id]
      );
    }
    await client.query('COMMIT');
    return !!order;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Marks a paid order refunded and removes the access it granted, in one transaction.
 * Returns true if this call is the one that revoked access.
 */
export async function markOrderRefunded(orderId: number): Promise<boolean> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rowCount } = await client.query(
      `UPDATE orders SET status = 'refunded', refunded_at = NOW()
       WHERE id = $1 AND status = 'paid'`,
      [orderId]
    );
    if (rowCount) {
      await client.query('DELETE FROM purchases WHERE order_id = $1', [orderId]);
    }
    await client.query('COMMIT');
    return !!rowCount;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export async function markOrderCanceled(orderId: number) {
  await pool.query(
    `UPDATE orders SET status = 'canceled' WHERE id = $1 AND status = 'pending'`,
    [orderId]
  );
}

export async function getUserPurchases(userId: number) {
  const { rows } = await pool.query(
    `SELECT id, film_slug, type, expires_at, created_at FROM purchases
     WHERE user_id = $1 AND (type = 'buy' OR expires_at > NOW())
     ORDER BY created_at DESC`,
    [userId]
  );
  return rows;
}

export async function getUserAccess(userId: number, filmSlug: string) {
  const { rows } = await pool.query(
    `SELECT type, expires_at FROM purchases
     WHERE user_id = $1 AND film_slug = $2 AND (type = 'buy' OR expires_at > NOW())
     ORDER BY type ASC LIMIT 1`,
    [userId, filmSlug]
  );
  if (rows.length === 0) return null;
  return { type: rows[0].type, expiresAt: rows[0].expires_at };
}
