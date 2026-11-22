import { IFileStorage } from './IFileStorage.js';

export class SupabaseStorage extends IFileStorage {
  constructor() {
    super();
    const url = process.env.SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;
    if (!url || !key) {
      throw new Error(
        "[Storage Configuration Error] STORAGE_MODE='supabase' requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in your .env file. For local testing with disk storage, set STORAGE_MODE=local."
      );
    }
    this.url = url;
    this.key = key;
  }

  getUploadPath(fileName) { throw new Error('Supabase Storage adapter will be connected in Cloud Storage Migration Phase.'); }
  promoteUpload(fileName) { throw new Error('Supabase Storage adapter will be connected in Cloud Storage Migration Phase.'); }
  quarantineUpload(fileName) { throw new Error('Supabase Storage adapter will be connected in Cloud Storage Migration Phase.'); }
  resolveForRead(key, legacyName) { throw new Error('Supabase Storage adapter will be connected in Cloud Storage Migration Phase.'); }
  deleteObject(key, legacyName) { throw new Error('Supabase Storage adapter will be connected in Cloud Storage Migration Phase.'); }
  checksumFile(filePath) { throw new Error('Supabase Storage adapter will be connected in Cloud Storage Migration Phase.'); }
  reapTemporaryFiles(options) { throw new Error('Supabase Storage adapter will be connected in Cloud Storage Migration Phase.'); }
}
