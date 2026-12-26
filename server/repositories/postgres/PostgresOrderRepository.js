import { IOrderRepository } from '../interfaces/IOrderRepository.js';
import { dbClient } from '../../database/dbClient.js';

const VALID_ORDER_COLUMNS = new Set([
  'id', 'order_number', 'shop_id', 'customer_id', 'customer_name', 'customer_phone',
  'customer_email', 'type', 'status', 'payment', 'files', 'summary', 'pickup_code',
  'notes', 'file_expired', 'print_config', 'pricing_breakdown', 'pricing_snapshot',
  'pricing_version', 'created_at', 'updated_at'
]);

function sanitizeOrderPayload(payload) {
  const sanitized = {};
  for (const [key, val] of Object.entries(payload)) {
    if (VALID_ORDER_COLUMNS.has(key)) {
      sanitized[key] = val;
    }
  }
  return sanitized;
}

export class PostgresOrderRepository extends IOrderRepository {
  constructor() {
    super();
    if (!dbClient.getPool() && !dbClient.getSupabase()) {
      throw new Error(
        "[Database Configuration Error] DATABASE_MODE='postgres' requires a configured PostgreSQL pool or privileged Supabase service client. For local testing without PostgreSQL, set DATABASE_MODE=local."
      );
    }
  }

  async getById(id) {
    const sb = dbClient.supabaseClient;
    if (sb) {
      const { data, error } = await sb.from('orders').select('*').eq('id', id).maybeSingle();
      if (error) throw new Error(`[PostgresOrderRepository] getById failed: ${error.message}`);
      return data;
    }
    const pool = dbClient.getPool();
    const res = await pool.query('SELECT * FROM orders WHERE id = $1', [id]);
    return res.rows[0] || null;
  }

  async getByTrackingIdentifier(identifier) {
    const value = String(identifier || '').trim().replace(/^#/, '');
    if (!value) {
      return null;
    }
    const sb = dbClient.supabaseClient;
    if (sb) {
      const byId = await sb.from('orders').select('*').eq('id', value).maybeSingle();
      if (byId.error) {
        throw new Error(`[PostgresOrderRepository] order lookup failed: ${byId.error.message}`);
      }
      if (byId.data) {
        return byId.data;
      }
      const byNumber = await sb.from('orders').select('*').ilike('order_number', value).maybeSingle();
      if (byNumber.error) {
        throw new Error(`[PostgresOrderRepository] order lookup failed: ${byNumber.error.message}`);
      }
      return byNumber.data || null;
    }
    const pool = dbClient.getPool();
    const res = await pool.query(
      'SELECT * FROM orders WHERE LOWER(id) = LOWER($1) OR LOWER(order_number) = LOWER($1) LIMIT 1',
      [value]
    );
    return res.rows[0] || null;
  }

  async getByShopId(shopId) {
    const sb = dbClient.supabaseClient;
    if (sb) {
      const { data, error } = await sb.from('orders').select('*').eq('shop_id', shopId).order('created_at', { ascending: false });
      if (error) throw new Error(`[PostgresOrderRepository] getByShopId failed: ${error.message}`);
      return data || [];
    }
    const pool = dbClient.getPool();
    const res = await pool.query('SELECT * FROM orders WHERE shop_id = $1 ORDER BY created_at DESC', [shopId]);
    return res.rows;
  }

  async getByCustomer(phoneOrEmail) {
    const sb = dbClient.supabaseClient;
    if (sb) {
      const { data, error } = await sb
        .from('orders')
        .select('*')
        .or(`customer_phone.eq.${phoneOrEmail},customer_email.eq.${phoneOrEmail}`)
        .order('created_at', { ascending: false });
      if (error) throw new Error(`[PostgresOrderRepository] getByCustomer failed: ${error.message}`);
      return data || [];
    }
    const pool = dbClient.getPool();
    const res = await pool.query(
      'SELECT * FROM orders WHERE customer_phone = $1 OR customer_email = $1 ORDER BY created_at DESC',
      [phoneOrEmail]
    );
    return res.rows;
  }

  async create(orderData) {
    const payload = sanitizeOrderPayload(orderData);
    const sb = dbClient.supabaseClient;
    if (sb) {
      const { data, error } = await sb.from('orders').insert([payload]).select().single();
      if (error) throw new Error(`[PostgresOrderRepository] create failed: ${error.message}`);
      return data;
    }
    const pool = dbClient.getPool();
    const fields = Object.keys(payload);
    const values = Object.values(payload);
    const placeholders = fields.map((_, i) => `$${i + 1}`).join(', ');
    const query = `INSERT INTO orders (${fields.join(', ')}) VALUES (${placeholders}) RETURNING *`;
    const res = await pool.query(query, values);
    return res.rows[0];
  }

  async update(id, updates) {
    const payload = sanitizeOrderPayload(updates);
    const sb = dbClient.supabaseClient;
    if (sb) {
      const { data, error } = await sb.from('orders').update(payload).eq('id', id).select().single();
      if (error) throw new Error(`[PostgresOrderRepository] update failed: ${error.message}`);
      return data;
    }
    const pool = dbClient.getPool();
    const fields = Object.keys(payload);
    const values = Object.values(payload);
    const setClause = fields.map((f, i) => `${f} = $${i + 1}`).join(', ');
    const query = `UPDATE orders SET ${setClause}, updated_at = NOW() WHERE id = $${fields.length + 1} RETURNING *`;
    const res = await pool.query(query, [...values, id]);
    return res.rows[0] || null;
  }

  async getAll() {
    const sb = dbClient.supabaseClient;
    if (sb) {
      const { data, error } = await sb.from('orders').select('*').order('created_at', { ascending: false });
      if (error) throw new Error(`[PostgresOrderRepository] getAll failed: ${error.message}`);
      return data || [];
    }
    const pool = dbClient.getPool();
    const res = await pool.query('SELECT * FROM orders ORDER BY created_at DESC');
    return res.rows;
  }
}
