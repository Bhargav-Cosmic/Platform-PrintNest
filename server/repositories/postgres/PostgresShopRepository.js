import { IShopRepository } from '../interfaces/IShopRepository.js';
import { dbClient } from '../../database/dbClient.js';

const VALID_SHOP_COLUMNS = new Set([
  'id', 'name', 'slug', 'owner_name', 'email', 'phone', 'address', 'city', 'state', 'pincode',
  'status', 'pricing_version', 'subscription_plan', 'subscription_status', 'trial_days_left',
  'agent_token', 'agent_status', 'settings', 'pricing', 'services', 'created_at', 'updated_at'
]);

function sanitizeShopPayload(payload) {
  const sanitized = {};
  for (const [key, val] of Object.entries(payload)) {
    if (VALID_SHOP_COLUMNS.has(key)) {
      sanitized[key] = val;
    }
  }
  return sanitized;
}

export class PostgresShopRepository extends IShopRepository {
  constructor() {
    super();
    const dbUrl = process.env.DATABASE_URL || process.env.SUPABASE_DB_URL;
    const isPlaceholder = (val) => !val || val.includes('<I_WILL_ADD') || val.includes('[YOUR-');
    if (!dbUrl || isPlaceholder(dbUrl)) {
      throw new Error(
        "[Database Configuration Error] DATABASE_MODE='postgres' requires a valid DATABASE_URL or SUPABASE_DB_URL in your .env file. For local testing without PostgreSQL, set DATABASE_MODE=local."
      );
    }
    this.dbUrl = dbUrl;
  }

  async getById(id) {
    const sb = dbClient.supabaseClient;
    if (sb) {
      const { data, error } = await sb.from('shops').select('*').eq('id', id).maybeSingle();
      if (error) throw new Error(`[PostgresShopRepository] getById failed: ${error.message}`);
      return data;
    }
    const pool = dbClient.getPool();
    const res = await pool.query('SELECT * FROM shops WHERE id = $1', [id]);
    return res.rows[0] || null;
  }

  async getBySlug(slug) {
    const sb = dbClient.supabaseClient;
    if (sb) {
      const { data, error } = await sb.from('shops').select('*').eq('slug', slug).maybeSingle();
      if (error) throw new Error(`[PostgresShopRepository] getBySlug failed: ${error.message}`);
      return data;
    }
    const pool = dbClient.getPool();
    const res = await pool.query('SELECT * FROM shops WHERE slug = $1', [slug]);
    return res.rows[0] || null;
  }

  async getByAgentToken(token) {
    const sb = dbClient.supabaseClient;
    if (sb) {
      const { data, error } = await sb.from('shops').select('*').eq('agent_token', token).maybeSingle();
      if (error) throw new Error(`[PostgresShopRepository] getByAgentToken failed: ${error.message}`);
      return data;
    }
    const pool = dbClient.getPool();
    const res = await pool.query('SELECT * FROM shops WHERE agent_token = $1', [token]);
    return res.rows[0] || null;
  }

  async getAll() {
    const sb = dbClient.supabaseClient;
    if (sb) {
      const { data, error } = await sb.from('shops').select('*').order('created_at', { ascending: true });
      if (error) throw new Error(`[PostgresShopRepository] getAll failed: ${error.message}`);
      return data || [];
    }
    const pool = dbClient.getPool();
    const res = await pool.query('SELECT * FROM shops ORDER BY created_at ASC');
    return res.rows;
  }

  async create(shopData) {
    const payload = sanitizeShopPayload(shopData);
    const sb = dbClient.supabaseClient;
    if (sb) {
      const { data, error } = await sb.from('shops').insert([payload]).select().single();
      if (error) throw new Error(`[PostgresShopRepository] create failed: ${error.message}`);
      return data;
    }
    const pool = dbClient.getPool();
    const fields = Object.keys(payload);
    const values = Object.values(payload);
    const placeholders = fields.map((_, i) => `$${i + 1}`).join(', ');
    const query = `INSERT INTO shops (${fields.join(', ')}) VALUES (${placeholders}) RETURNING *`;
    const res = await pool.query(query, values);
    return res.rows[0];
  }

  async update(id, updates) {
    const payload = sanitizeShopPayload(updates);
    const sb = dbClient.supabaseClient;
    if (sb) {
      const { data, error } = await sb.from('shops').update(payload).eq('id', id).select().single();
      if (error) throw new Error(`[PostgresShopRepository] update failed: ${error.message}`);
      return data;
    }
    const pool = dbClient.getPool();
    const fields = Object.keys(payload);
    const values = Object.values(payload);
    const setClause = fields.map((f, i) => `${f} = $${i + 1}`).join(', ');
    const query = `UPDATE shops SET ${setClause}, updated_at = NOW() WHERE id = $${fields.length + 1} RETURNING *`;
    const res = await pool.query(query, [...values, id]);
    return res.rows[0] || null;
  }

  async delete(id) {
    const sb = dbClient.supabaseClient;
    if (sb) {
      const { error } = await sb.from('shops').delete().eq('id', id);
      if (error) throw new Error(`[PostgresShopRepository] delete failed: ${error.message}`);
      return true;
    }
    const pool = dbClient.getPool();
    await pool.query('DELETE FROM shops WHERE id = $1', [id]);
    return true;
  }
}
