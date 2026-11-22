import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const auditPath = path.join(path.dirname(fileURLToPath(import.meta.url)), '../data/audit.jsonl');

export function writeAuditEvent(event) {
  fs.appendFileSync(auditPath, `${JSON.stringify({ at: new Date().toISOString(), ...event })}\n`, { encoding: 'utf8', mode: 0o600 });
}
