import { localFileStorage } from './localFileStorage.js';
import { SupabaseStorage } from './supabaseStorage.js';

const mode = (process.env.STORAGE_MODE || 'local').toLowerCase().trim();

let activeStorage;

if (mode === 'supabase') {
  activeStorage = new SupabaseStorage();
} else if (mode === 'local') {
  activeStorage = localFileStorage;
} else {
  throw new Error(`[Storage Configuration Error] Unknown STORAGE_MODE='${mode}'. Valid options are 'local' or 'supabase'.`);
}

export const fileStorage = activeStorage;
export { localFileStorage };
export { mode as activeStorageMode };
