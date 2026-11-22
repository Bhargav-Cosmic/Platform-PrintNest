import { createClient } from '@supabase/supabase-js';
import pg from 'pg';

const { Pool } = pg;

export class DatabaseClient {
  constructor() {
    this.mode = (process.env.DATABASE_MODE || 'local').toLowerCase().trim();
    this.supabaseUrl = process.env.SUPABASE_URL;
    this.supabaseKey = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY;
    this.databaseUrl = process.env.DATABASE_URL || process.env.SUPABASE_DB_URL;
    this.pool = null;
    this.supabaseClient = null;

    if (this.mode === 'postgres' || this.mode === 'supabase') {
      this._init();
    }
  }

  _init() {
    const isPlaceholder = (val) => !val || val.includes('<I_WILL_ADD') || val.includes('[YOUR-DATABASE-PASSWORD]');

    if (this.databaseUrl && !isPlaceholder(this.databaseUrl)) {
      this.pool = new Pool({
        connectionString: this.databaseUrl,
        ssl: { rejectUnauthorized: false },
        connectionTimeoutMillis: 5000,
        idleTimeoutMillis: 10000
      });
    }

    if (this.supabaseUrl && this.supabaseKey && !isPlaceholder(this.supabaseUrl) && !isPlaceholder(this.supabaseKey)) {
      this.supabaseClient = createClient(this.supabaseUrl, this.supabaseKey, {
        auth: { persistSession: false, autoRefreshToken: false }
      });
    }

    if (!this.pool && !this.supabaseClient) {
      const missing = [];
      if (!this.databaseUrl || isPlaceholder(this.databaseUrl)) missing.push('DATABASE_URL');
      if (!this.supabaseUrl || isPlaceholder(this.supabaseUrl)) missing.push('SUPABASE_URL');
      if (!this.supabaseKey || isPlaceholder(this.supabaseKey)) missing.push('SUPABASE_SECRET_KEY / SUPABASE_SERVICE_ROLE_KEY');

      throw new Error(
        `[Database Configuration Error] DATABASE_MODE='${this.mode}' requires either a valid DATABASE_URL or SUPABASE_URL + SUPABASE_SECRET_KEY in environment variables. Missing or placeholder values: ${missing.join(', ')}. For local testing without PostgreSQL, set DATABASE_MODE=local.`
      );
    }
  }

  getSupabase() {
    if (!this.supabaseClient) {
      if (this.mode === 'local') return null;
      throw new Error('[Database Client] Supabase client is not initialized. Ensure SUPABASE_URL and SUPABASE_SECRET_KEY are set.');
    }
    return this.supabaseClient;
  }

  getPool() {
    if (!this.pool) {
      if (this.mode === 'local') return null;
      throw new Error('[Database Client] PostgreSQL pool is not initialized. Ensure DATABASE_URL is set.');
    }
    return this.pool;
  }

  async query(text, params = []) {
    if (this.pool) {
      return this.pool.query(text, params);
    }
    throw new Error('[Database Client] Raw SQL queries require a configured DATABASE_URL pool connection.');
  }

  async validateConnection() {
    if (this.mode === 'local') {
      return { status: 'healthy', mode: 'local', message: 'Local JSON storage active.' };
    }

    const results = { status: 'pending', mode: this.mode };

    if (this.pool) {
      try {
        const client = await this.pool.connect();
        try {
          const res = await client.query('SELECT NOW() AS current_time, current_database() AS db_name');
          results.pool = { status: 'connected', db: res.rows[0]?.db_name, time: res.rows[0]?.current_time };
        } finally {
          client.release();
        }
      } catch (err) {
        results.pool = { status: 'error', message: err.message };
      }
    }

    if (this.supabaseClient) {
      try {
        const { error } = await this.supabaseClient.from('shops').select('id').limit(1);
        if (error) {
          results.supabase = { status: 'error', message: error.message };
        } else {
          results.supabase = { status: 'connected', url: this.supabaseUrl };
        }
      } catch (err) {
        results.supabase = { status: 'error', message: err.message };
      }
    }

    results.status = (results.pool?.status === 'connected' || results.supabase?.status === 'connected') ? 'healthy' : 'failed';
    return results;
  }
}

export const dbClient = new DatabaseClient();
