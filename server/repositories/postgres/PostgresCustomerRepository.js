import { ICustomerRepository } from '../interfaces/ICustomerRepository.js';
import { dbClient } from '../../database/dbClient.js';

export class PostgresCustomerRepository extends ICustomerRepository {
  constructor() {
    super();
  }

  async get(phoneOrEmail) {
    const sb = dbClient.supabaseClient;
    if (sb) {
      const { data, error } = await sb
        .from('customers')
        .select('*')
        .or(`phone.eq.${phoneOrEmail},email.eq.${phoneOrEmail}`)
        .maybeSingle();
      if (error) throw new Error(`[PostgresCustomerRepository] get failed: ${error.message}`);
      return data;
    }
    const pool = dbClient.getPool();
    const res = await pool.query(
      'SELECT * FROM customers WHERE phone = $1 OR email = $1 LIMIT 1',
      [phoneOrEmail]
    );
    return res.rows[0] || null;
  }

  async create(customerData) {
    const sb = dbClient.supabaseClient;
    if (sb) {
      const { data, error } = await sb.from('customers').insert([customerData]).select().single();
      if (error) throw new Error(`[PostgresCustomerRepository] create failed: ${error.message}`);
      return data;
    }
    const pool = dbClient.getPool();
    const fields = Object.keys(customerData);
    const values = Object.values(customerData);
    const placeholders = fields.map((_, i) => `$${i + 1}`).join(', ');
    const query = `INSERT INTO customers (${fields.join(', ')}) VALUES (${placeholders}) RETURNING *`;
    const res = await pool.query(query, values);
    return res.rows[0];
  }

  async update(id, updates) {
    const sb = dbClient.supabaseClient;
    if (sb) {
      const { data, error } = await sb.from('customers').update(updates).eq('id', id).select().single();
      if (error) throw new Error(`[PostgresCustomerRepository] update failed: ${error.message}`);
      return data;
    }
    const pool = dbClient.getPool();
    const fields = Object.keys(updates);
    const values = Object.values(updates);
    const setClause = fields.map((f, i) => `${f} = $${i + 1}`).join(', ');
    const query = `UPDATE customers SET ${setClause}, updated_at = NOW() WHERE id = $${fields.length + 1} RETURNING *`;
    const res = await pool.query(query, [...values, id]);
    return res.rows[0] || null;
  }

  async getAll() {
    const sb = dbClient.supabaseClient;
    if (sb) {
      const { data, error } = await sb.from('customers').select('*').order('created_at', { ascending: false });
      if (error) throw new Error(`[PostgresCustomerRepository] getAll failed: ${error.message}`);
      return data || [];
    }
    const pool = dbClient.getPool();
    const res = await pool.query('SELECT * FROM customers ORDER BY created_at DESC');
    return res.rows;
  }
}
