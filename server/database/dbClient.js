import { createClient } from '@supabase/supabase-js';
import pg from 'pg';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import WebSocket from 'ws';

if (typeof globalThis.WebSocket === 'undefined') {
  globalThis.WebSocket = WebSocket;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '../.env') });
dotenv.config();

const { Pool } = pg;

export function resolvePrivilegedSupabaseKey(env = process.env) {
  const key = env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY || '';
  return String(key).trim();
}

function isLoopbackEndpoint(value) {
  if (!value) return true;
  try {
    const hostname = new URL(value).hostname.replace(/^\[|\]$/g, '').toLowerCase();
    return ['localhost', '127.0.0.1', '::1'].includes(hostname);
  } catch {
    return false;
  }
}

export function assertNonProductionDatabaseTarget(env = process.env) {
  const mode = String(env.DATABASE_MODE || 'local').toLowerCase().trim();
  const nodeEnv = String(env.NODE_ENV || '').toLowerCase().trim();
  if (!['postgres', 'supabase'].includes(mode) || nodeEnv === 'production') return;

  const remoteDatabase = [env.DATABASE_URL, env.SUPABASE_DB_URL]
    .some(value => value && !isLoopbackEndpoint(value));
  const remoteSupabase = env.SUPABASE_URL && !isLoopbackEndpoint(env.SUPABASE_URL);
  if ((remoteDatabase || remoteSupabase)
      && env.PRINTNEST_ALLOW_REMOTE_DATABASE_IN_NONPRODUCTION !== 'true') {
    throw new Error(
      'Refusing a remote database endpoint outside production. Use DATABASE_MODE=local or a loopback PostgreSQL URL; remote non-production access requires PRINTNEST_ALLOW_REMOTE_DATABASE_IN_NONPRODUCTION=true.'
    );
  }
}

export class DatabaseClient {
  constructor() {
    this.pool = null;
    this.supabaseClient = null;
    this._ensureInit();
  }

  _ensureInit() {
    this.mode = (process.env.DATABASE_MODE || 'local').toLowerCase().trim();
    this.supabaseUrl = process.env.SUPABASE_URL;
    this.supabaseKey = resolvePrivilegedSupabaseKey();
    this.databaseUrl = process.env.DATABASE_URL || process.env.SUPABASE_DB_URL;

    assertNonProductionDatabaseTarget(process.env);

    if (this.mode !== 'postgres' && this.mode !== 'supabase') {
      return;
    }

    const isPlaceholder = (val) => !val || val.includes('<I_WILL_ADD') || val.includes('[YOUR-DATABASE-PASSWORD]');

    if (!this.pool && this.databaseUrl && !isPlaceholder(this.databaseUrl)) {
      this.pool = new Pool({
        connectionString: this.databaseUrl,
        ssl: { rejectUnauthorized: false },
        connectionTimeoutMillis: 10000,
        idleTimeoutMillis: 20000,
        keepAlive: true,
        keepAliveInitialDelayMillis: 10000,
        max: 5
      });
      this.pool.on('error', (err) => {
        console.warn('[DB Pool] Idle PostgreSQL client disconnected:', err.message);
      });
    }

    if (!this.supabaseClient && this.supabaseUrl && this.supabaseKey && !isPlaceholder(this.supabaseUrl) && !isPlaceholder(this.supabaseKey)) {
      this.supabaseClient = createClient(this.supabaseUrl, this.supabaseKey, {
        auth: { persistSession: false, autoRefreshToken: false },
        realtime: { websocket: WebSocket }
      });
    }

    if (!this.pool && !this.supabaseClient) {
      const missing = [];
      if (!this.databaseUrl || isPlaceholder(this.databaseUrl)) missing.push('DATABASE_URL');
      if (!this.supabaseUrl || isPlaceholder(this.supabaseUrl)) missing.push('SUPABASE_URL');
        if (!this.supabaseKey || isPlaceholder(this.supabaseKey)) missing.push('SUPABASE_SECRET_KEY / SUPABASE_SERVICE_ROLE_KEY (backend service key)');

      throw new Error(
        `[Database Configuration Error] DATABASE_MODE='${this.mode}' requires either a valid DATABASE_URL or SUPABASE_URL + SUPABASE_SECRET_KEY / SUPABASE_SERVICE_ROLE_KEY in environment variables. A publishable or anon key cannot be used for backend database operations. Missing or placeholder values: ${missing.join(', ')}. For local testing without PostgreSQL, set DATABASE_MODE=local.`
      );
    }
  }

  getSupabase() {
    this._ensureInit();
    return this.supabaseClient;
  }

  getPool() {
    this._ensureInit();
    return this.pool;
  }

  async query(text, params = []) {
    this._ensureInit();
    if (this.pool) {
      return this.pool.query(text, params);
    }
    throw new Error('[Database Client] Raw SQL queries require a configured DATABASE_URL pool connection.');
  }

  async validateConnection() {
    this._ensureInit();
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
