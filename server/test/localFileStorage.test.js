import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createHash } from 'crypto';
import { createLocalFileStorage } from '../services/storage/localFileStorage.js';

test('local file storage promotes private PDFs, checksums them, and deletes them', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'printnest-storage-'));
  try {
    const storage = createLocalFileStorage(root);
    const name = 'doc_test123.pdf';
    const bytes = Buffer.from('%PDF-1.7\nprivate test');
    fs.writeFileSync(storage.getUploadPath(name), bytes);
    const key = storage.promoteUpload(name);
    assert.equal(key, `processing/${name}`);
    assert.equal(storage.checksumFile(storage.getPath(key)), createHash('sha256').update(bytes).digest('hex'));
    assert.equal(fs.existsSync(storage.getUploadPath(name)), false);
    assert.equal(storage.deleteObject(key), true);
    assert.equal(storage.deleteObject(key), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('local file storage rejects traversal and quarantines invalid upload bytes', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'printnest-storage-'));
  try {
    const storage = createLocalFileStorage(root);
    assert.throws(() => storage.getPath('../outside.pdf'));
    assert.throws(() => storage.getPath('processing/..\\outside.pdf'));
    const name = 'doc_badfile.pdf';
    fs.writeFileSync(storage.getUploadPath(name), 'not a pdf');
    const key = storage.quarantineUpload(name);
    assert.equal(key, `quarantine/${name}`);
    assert.equal(fs.existsSync(storage.getPath(key)), true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
