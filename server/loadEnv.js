import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load server/.env first (PostgreSQL + Supabase + SuperAdmin config), then root .env fallback
dotenv.config({ path: path.resolve(__dirname, '.env') });
dotenv.config({ path: path.resolve(__dirname, '../.env') });
dotenv.config();

process.env.SUPER_ADMIN_EMAIL ||= 'superadmin';
process.env.SUPER_ADMIN_TOKEN ||= 'superadmin@123';
