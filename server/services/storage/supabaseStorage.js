import { IFileStorage } from './IFileStorage.js';
import { createClient } from '@supabase/supabase-js';
import { createHash } from 'crypto';
import fs from 'fs';
import path from 'path';
import WebSocket from 'ws';

if (typeof globalThis.WebSocket === 'undefined') {
  globalThis.WebSocket = WebSocket;
}

export class SupabaseStorage extends IFileStorage {
  constructor(options = {}) {
    super();
    this.url = options.url || process.env.SUPABASE_URL;
    this.key = options.key || process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY;
    this.bucket = options.bucket || process.env.SUPABASE_STORAGE_BUCKET || 'printnest-print-files';

    const isPlaceholder = (val) => !val || val.includes('<I_WILL_ADD') || val.includes('[YOUR-');

    if (!options.lazy && (!this.url || !this.key || isPlaceholder(this.url) || isPlaceholder(this.key))) {
      throw new Error(
        "[Storage Configuration Error] STORAGE_MODE='supabase' requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in your .env file. For local testing with disk storage, set STORAGE_MODE=local."
      );
    }

    if (this.url && this.key && !isPlaceholder(this.url) && !isPlaceholder(this.key)) {
      this.client = createClient(this.url, this.key, {
        auth: { persistSession: false, autoRefreshToken: false },
        realtime: { websocket: WebSocket }
      });
    } else {
      this.client = null;
    }
  }

  _requireClient() {
    if (!this.client) {
      throw new Error(
        "[Storage Configuration Error] Supabase Storage client is not active. Check SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY."
      );
    }
    return this.client;
  }

  getUploadPath(fileName) {
    const cleanName = path.basename(fileName);
    return `temporary/${cleanName}`;
  }

  async uploadBuffer(storageKey, buffer, contentType = 'application/pdf') {
    const client = this._requireClient();
    const { data, error } = await client.storage.from(this.bucket).upload(storageKey, buffer, {
      contentType,
      upsert: true
    });
    if (error) {
      throw new Error(`[SupabaseStorage] uploadBuffer failed for '${storageKey}': ${error.message}`);
    }
    return data;
  }

  async downloadBuffer(storageKey) {
    const client = this._requireClient();
    const { data, error } = await client.storage.from(this.bucket).download(storageKey);
    if (error) {
      throw new Error(`[SupabaseStorage] downloadBuffer failed for '${storageKey}': ${error.message}`);
    }
    const arrayBuffer = await data.arrayBuffer();
    return Buffer.from(arrayBuffer);
  }

  async promoteUpload(fileName) {
    const client = this._requireClient();
    const cleanName = path.basename(fileName);
    const sourcePath = `temporary/${cleanName}`;
    const destinationPath = `processing/${cleanName}`;

    // Supabase Storage copy
    const { error: copyError } = await client.storage.from(this.bucket).copy(sourcePath, destinationPath);
    if (copyError) {
      throw new Error(`[SupabaseStorage] promoteUpload copy failed: ${copyError.message}`);
    }

    // Remove from temporary
    const { error: removeError } = await client.storage.from(this.bucket).remove([sourcePath]);
    if (removeError) {
      console.warn(`[SupabaseStorage] Warning: Failed to clean up temporary copy '${sourcePath}': ${removeError.message}`);
    }

    return destinationPath;
  }

  async quarantineUpload(fileName) {
    const client = this._requireClient();
    const cleanName = path.basename(fileName);
    const sourcePath = `temporary/${cleanName}`;
    const destinationPath = `quarantine/${cleanName}`;

    try {
      await client.storage.from(this.bucket).copy(sourcePath, destinationPath);
      await client.storage.from(this.bucket).remove([sourcePath]);
    } catch (error) {
      console.warn(`[SupabaseStorage] quarantineUpload notice: ${error.message}`);
    }

    return destinationPath;
  }

  async resolveForRead(key, legacyName) {
    const targetKey = key || legacyName;
    return {
      storageKey: targetKey,
      bucket: this.bucket
    };
  }

  async createSignedDownloadUrl(storageKey, expiresInSeconds = 1800) {
    const client = this._requireClient();
    const { data, error } = await client.storage.from(this.bucket).createSignedUrl(storageKey, expiresInSeconds);
    if (error) {
      throw new Error(`[SupabaseStorage] createSignedDownloadUrl failed for '${storageKey}': ${error.message}`);
    }
    return data.signedUrl;
  }

  async deleteObject(key, legacyName) {
    const client = this._requireClient();
    const targetKey = key || legacyName;
    if (!targetKey) return false;

    const { error } = await client.storage.from(this.bucket).remove([targetKey]);
    if (error) {
      console.error(`[SupabaseStorage] Error deleting object '${targetKey}':`, error.message);
      return false;
    }
    return true;
  }

  checksumFile(filePathOrBuffer) {
    const hash = createHash('sha256');
    if (Buffer.isBuffer(filePathOrBuffer)) {
      hash.update(filePathOrBuffer);
      return hash.digest('hex');
    }
    if (typeof filePathOrBuffer === 'string' && fs.existsSync(filePathOrBuffer)) {
      const buffer = fs.readFileSync(filePathOrBuffer);
      hash.update(buffer);
      return hash.digest('hex');
    }
    return null;
  }

  async reapTemporaryFiles({ olderThanMs, olderThanMinutes = 30, now = Date.now() } = {}) {
    const client = this._requireClient();
    const retentionMs = olderThanMs || (olderThanMinutes * 60 * 1000);
    let removedCount = 0;

    try {
      const { data: files, error } = await client.storage.from(this.bucket).list('temporary', {
        limit: 100,
        sortBy: { column: 'created_at', order: 'asc' }
      });

      if (error) {
        console.error(`[SupabaseStorage] reapTemporaryFiles list error: ${error.message}`);
        return 0;
      }

      if (!files || files.length === 0) return 0;

      const keysToDelete = [];
      for (const file of files) {
        if (!file.name || file.name === '.emptyFolderPlaceholder') continue;
        const fileAge = now - Date.parse(file.created_at || file.updated_at || 0);
        if (fileAge >= retentionMs) {
          keysToDelete.push(`temporary/${file.name}`);
        }
      }

      if (keysToDelete.length > 0) {
        const { error: delError } = await client.storage.from(this.bucket).remove(keysToDelete);
        if (delError) {
          console.error(`[SupabaseStorage] reapTemporaryFiles deletion error: ${delError.message}`);
        } else {
          removedCount = keysToDelete.length;
          console.log(`[SupabaseStorage] Successfully reaped ${removedCount} expired temporary files.`);
        }
      }
    } catch (err) {
      console.error(`[SupabaseStorage] reapTemporaryFiles unhandled error: ${err.message}`);
    }

    return removedCount;
  }
}
