import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createHash } from 'crypto';

const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const localStorageRoot = path.resolve(process.env.LOCAL_STORAGE_DIR || path.join(serverRoot, 'uploads'));
const buckets = ['temporary', 'processing', 'quarantine', 'audit-export'];
const safeFileName = /^doc_[a-zA-Z0-9_.-]+\.pdf$/i;

export function createLocalFileStorage(root = localStorageRoot) {
  const absoluteRoot = path.resolve(root);
  const directories = Object.fromEntries(buckets.map(name => [name, path.join(absoluteRoot, name)]));
  for (const directory of Object.values(directories)) fs.mkdirSync(directory, { recursive: true });

  function objectPath(key) {
    if (typeof key !== 'string' || !key || key.includes('\\')) throw new Error('Invalid local storage key.');
    const parts = key.split('/');
    if (parts.length !== 2 || !buckets.includes(parts[0]) || !safeFileName.test(parts[1])) throw new Error('Invalid local storage key.');
    const result = path.resolve(absoluteRoot, parts[0], parts[1]);
    if (!result.startsWith(`${absoluteRoot}${path.sep}`)) throw new Error('Storage key escapes the local storage root.');
    return result;
  }

  function legacyPath(fileName) {
    if (typeof fileName !== 'string' || path.basename(fileName) !== fileName || !safeFileName.test(fileName)) throw new Error('Invalid legacy file name.');
    return path.join(absoluteRoot, fileName);
  }

  function moveFile(source, destination) {
    try { fs.renameSync(source, destination); }
    catch (error) {
      if (!['EPERM', 'EXDEV'].includes(error.code)) throw error;
      fs.copyFileSync(source, destination, fs.constants.COPYFILE_EXCL);
      fs.unlinkSync(source);
    }
  }

  return {
    root: absoluteRoot,
    directory(bucket) {
      if (!directories[bucket]) throw new Error('Unknown local storage bucket.');
      return directories[bucket];
    },
    getPath(key) { return objectPath(key); },
    getUploadPath(fileName) { return path.join(directories.temporary, path.basename(fileName)); },
    promoteUpload(fileName) {
      if (path.basename(fileName) !== fileName || !safeFileName.test(fileName)) throw new Error('Invalid uploaded file name.');
      const source = path.join(directories.temporary, fileName);
      const destination = path.join(directories.processing, fileName);
      moveFile(source, destination);
      return `processing/${fileName}`;
    },
    quarantineUpload(fileName) {
      if (path.basename(fileName) !== fileName || !safeFileName.test(fileName)) throw new Error('Invalid uploaded file name.');
      const source = path.join(directories.temporary, fileName);
      const destination = path.join(directories.quarantine, fileName);
      try { moveFile(source, destination); } catch (error) { if (error.code !== 'ENOENT') throw error; }
      return `quarantine/${fileName}`;
    },
    checksumFile(filePath) {
      const hash = createHash('sha256');
      const descriptor = fs.openSync(filePath, 'r');
      try {
        const buffer = Buffer.alloc(64 * 1024);
        let read;
        do { read = fs.readSync(descriptor, buffer, 0, buffer.length, null); if (read) hash.update(buffer.subarray(0, read)); } while (read);
      } finally { fs.closeSync(descriptor); }
      return hash.digest('hex');
    },
    resolveForRead(key, legacyName) {
      if (key) return objectPath(key);
      return legacyPath(legacyName);
    },
    deleteObject(key, legacyName) {
      const target = key ? objectPath(key) : legacyPath(legacyName);
      try { fs.unlinkSync(target); return true; } catch (error) { if (error.code === 'ENOENT') return false; throw error; }
    },
    createSignedDownloadUrl(storageKey, expiresInSeconds = 1800) {
      return `/api/files/download?key=${encodeURIComponent(storageKey)}`;
    },
    uploadBuffer(storageKey, buffer) {
      const target = objectPath(storageKey);
      fs.writeFileSync(target, buffer);
      return { path: target };
    },
    reapTemporaryFiles({ olderThanMs = 30 * 60 * 1000, now = Date.now() } = {}) {
      let removed = 0;
      for (const name of fs.readdirSync(directories.temporary)) {
        if (!safeFileName.test(name)) continue;
        const target = path.join(directories.temporary, name);
        try { if (now - fs.statSync(target).mtimeMs >= olderThanMs) { fs.unlinkSync(target); removed += 1; } } catch { /* concurrent upload cleanup */ }
      }
      return removed;
    }
  };
}

export const localFileStorage = createLocalFileStorage();
