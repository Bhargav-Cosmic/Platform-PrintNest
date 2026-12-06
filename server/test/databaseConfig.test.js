import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertNonProductionDatabaseTarget,
  DatabaseClient,
  resolvePrivilegedSupabaseKey
} from '../database/dbClient.js';

test('backend Supabase client only accepts privileged server keys', () => {
  assert.equal(resolvePrivilegedSupabaseKey({ SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_public' }), '');
  assert.equal(resolvePrivilegedSupabaseKey({ SUPABASE_ANON_KEY: 'anon_public' }), '');
  assert.equal(resolvePrivilegedSupabaseKey({ SUPABASE_SERVICE_ROLE_KEY: 'service-key' }), 'service-key');
  assert.equal(resolvePrivilegedSupabaseKey({ SUPABASE_SECRET_KEY: 'secret-key', SUPABASE_SERVICE_ROLE_KEY: 'service-key' }), 'secret-key');
});

test('non-production PostgreSQL mode refuses remote endpoints unless explicitly opted into', () => {
  assert.throws(() => assertNonProductionDatabaseTarget({
    NODE_ENV: 'development',
    DATABASE_MODE: 'postgres',
    DATABASE_URL: 'postgres://user:password@db.example.invalid:5432/printnest'
  }), /Refusing a remote database endpoint outside production/);

  assert.doesNotThrow(() => assertNonProductionDatabaseTarget({
    NODE_ENV: 'development',
    DATABASE_MODE: 'postgres',
    DATABASE_URL: 'postgres://user:password@127.0.0.1:5432/printnest_test'
  }));

  assert.doesNotThrow(() => assertNonProductionDatabaseTarget({
    NODE_ENV: 'production',
    DATABASE_MODE: 'postgres',
    DATABASE_URL: 'postgres://user:password@db.example.invalid:5432/printnest'
  }));
});

test('DatabaseClient blocks dotenv-loaded remote database settings before opening a connection', () => {
  const keys = [
    'NODE_ENV', 'DATABASE_MODE', 'DATABASE_URL', 'SUPABASE_DB_URL',
    'SUPABASE_URL', 'PRINTNEST_ALLOW_REMOTE_DATABASE_IN_NONPRODUCTION'
  ];
  const previous = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  try {
    process.env.NODE_ENV = 'development';
    process.env.DATABASE_MODE = 'postgres';
    process.env.DATABASE_URL = 'postgres://local-test:local-test@database.example.invalid:5432/isolated_test';
    delete process.env.SUPABASE_DB_URL;
    delete process.env.SUPABASE_URL;
    delete process.env.PRINTNEST_ALLOW_REMOTE_DATABASE_IN_NONPRODUCTION;
    assert.throws(() => new DatabaseClient(), /Refusing a remote database endpoint outside production/);
  } finally {
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
});
