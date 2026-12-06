import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  applyMigrations,
  validateMigrationTarget
} from '../database/applyMigrations.js';

function fakeClient({ schemaExists = false, initialLedger = [] } = {}) {
  const rows = new Map(initialLedger);
  const calls = [];
  let ledgerExists = initialLedger.length > 0;
  const client = {
    calls,
    async connect() {},
    async end() {},
    async query(sql, values = []) {
      const statement = String(sql).trim();
      calls.push({ statement, values });
      if (statement.startsWith('SELECT pg_advisory_lock') || statement.startsWith('SELECT pg_advisory_unlock')) {
        return { rows: [] };
      }
      if (statement.startsWith('CREATE TABLE public.printnest_schema_migrations')) {
        ledgerExists = true;
        return { rows: [] };
      }
      if (statement.includes('to_regclass')) {
        if (statement.includes('AS table_name')) {
          return { rows: [{ table_name: ledgerExists ? 'printnest_schema_migrations' : null }] };
        }
        return {
          rows: [{
            shops: schemaExists ? 'shops' : null,
            orders: null,
            products: null,
            subscriptions: null
          }]
        };
      }
      if (statement.startsWith('SELECT migration_name, checksum_sha256')) {
        return {
          rows: [...rows].map(([migration_name, checksum_sha256]) => ({
            migration_name,
            checksum_sha256
          }))
        };
      }
      if (statement.startsWith('INSERT INTO public.printnest_schema_migrations')) {
        ledgerExists = true;
        rows.set(values[0], values[1]);
        return { rows: [] };
      }
      if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(statement)) return { rows: [] };
      if (statement.includes('FAIL_MIGRATION')) throw new Error('test migration failure');
      return { rows: [] };
    }
  };
  return client;
}

async function withMigrations(files, run) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'printnest-migrations-'));
  try {
    for (const [name, contents] of Object.entries(files)) {
      await fs.writeFile(path.join(dir, name), contents, 'utf8');
    }
    return await run(dir);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

test('remote migration targets require explicit opt-in and production authorization', () => {
  assert.throws(
    () => validateMigrationTarget('postgres://db.example.test/app'),
    /Remote databases require/
  );
  assert.throws(
    () => validateMigrationTarget('postgres://db.example.test/app', {
      target: 'production',
      allowRemote: true
    }),
    /MIGRATIONS_ALLOW_PRODUCTION/
  );
  assert.equal(validateMigrationTarget('postgres://localhost/app'), 'local');
});

test('migration runner records checksums, skips applied files and refuses edited migrations', async () => {
  await withMigrations({ '001_first.sql': 'SELECT 1;', '002_second.sql': 'SELECT 2;' }, async migrationDir => {
    const client = fakeClient();
    const settings = {
      databaseUrl: 'postgres://localhost/app',
      migrationDir,
      migrationFiles: ['001_first.sql', '002_second.sql'],
      clientFactory: () => client,
      logger: { info() {} }
    };

    const first = await applyMigrations(settings);
    assert.deepEqual(first.applied, ['001_first.sql', '002_second.sql']);
    assert.deepEqual(first.skipped, []);
    assert.equal(client.calls.filter(call => call.statement === 'COMMIT').length, 2);

    const second = await applyMigrations(settings);
    assert.deepEqual(second.applied, []);
    assert.deepEqual(second.skipped, ['001_first.sql', '002_second.sql']);

    await fs.writeFile(path.join(migrationDir, '001_first.sql'), 'SELECT 3;', 'utf8');
    await assert.rejects(applyMigrations(settings), /has changed; create a new migration/);
  });
});

test('migration failure rolls back and dry run does not create schema state', async () => {
  await withMigrations({
    '001_fail.sql': 'SELECT FAIL_MIGRATION;',
    '002_pending.sql': 'SELECT 2;'
  }, async migrationDir => {
    const client = fakeClient();
    const settings = {
      databaseUrl: 'postgres://localhost/app',
      migrationDir,
      migrationFiles: ['001_fail.sql'],
      clientFactory: () => client,
      logger: { info() {} }
    };
    await assert.rejects(applyMigrations(settings), /Migration 001_fail.sql failed/);
    assert.equal(client.calls.some(call => call.statement === 'ROLLBACK'), true);

    client.calls.length = 0;
    await applyMigrations({
      ...settings,
      migrationFiles: ['002_pending.sql'],
      dryRun: true
    });
    assert.equal(client.calls.some(call => call.statement.startsWith('CREATE TABLE')), false);
    assert.equal(client.calls.some(call => call.statement === 'BEGIN'), false);
  });
});

test('refuses to apply migrations to an existing schema with no migration ledger', async () => {
  await withMigrations({ '001_first.sql': 'SELECT 1;' }, async migrationDir => {
    const client = fakeClient({ schemaExists: true });
    await assert.rejects(
      applyMigrations({
        databaseUrl: 'postgres://localhost/app',
        migrationDir,
        migrationFiles: ['001_first.sql'],
        clientFactory: () => client,
        logger: { info() {} }
      }),
      /Migration history is missing.*already contains PrintNest tables/
    );
    assert.equal(client.calls.some(call => call.statement.startsWith('CREATE TABLE public.printnest_schema_migrations')), false);
    assert.equal(client.calls.some(call => call.statement === 'BEGIN'), false);
  });
});

test('refuses unknown and non-contiguous migration history', async () => {
  await withMigrations({ '001_first.sql': 'SELECT 1;', '002_second.sql': 'SELECT 2;' }, async migrationDir => {
    const unknownClient = fakeClient({ initialLedger: [['099_untracked.sql', 'deadbeef']] });
    await assert.rejects(
      applyMigrations({
        databaseUrl: 'postgres://localhost/app',
        migrationDir,
        migrationFiles: ['001_first.sql', '002_second.sql'],
        clientFactory: () => unknownClient,
        logger: { info() {} }
      }),
      /unrecognized entries/
    );

    const gapClient = fakeClient({ initialLedger: [['002_second.sql', 'deadbeef']] });
    await assert.rejects(
      applyMigrations({
        databaseUrl: 'postgres://localhost/app',
        migrationDir,
        migrationFiles: ['001_first.sql', '002_second.sql'],
        clientFactory: () => gapClient,
        logger: { info() {} }
      }),
      /not a contiguous prefix/
    );
  });
});
