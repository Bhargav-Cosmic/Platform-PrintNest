import { randomInt } from 'crypto';

const PAIRING_TTL_MS = 10 * 60 * 1000;

export function createAgentPairingStore({ now = () => Date.now(), ttlMs = PAIRING_TTL_MS } = {}) {
  const pendingCodes = new Map();
  return {
    create(shopId) {
      for (const [code, record] of pendingCodes) {
        if (record.shopId === shopId || record.expiresAt <= now()) pendingCodes.delete(code);
      }
      let code;
      do { code = String(randomInt(0, 1_000_000)).padStart(6, '0'); } while (pendingCodes.has(code));
      const expiresAt = now() + ttlMs;
      pendingCodes.set(code, { shopId, expiresAt });
      return { code, expires_at: new Date(expiresAt).toISOString() };
    },
    consume(code) {
      const record = pendingCodes.get(String(code || ''));
      pendingCodes.delete(String(code || ''));
      return record && record.expiresAt > now() ? record.shopId : null;
    },
    clear() { pendingCodes.clear(); }
  };
}

const pairingStore = createAgentPairingStore();
export const createPairingCode = shopId => pairingStore.create(shopId);
export const consumePairingCode = code => pairingStore.consume(code);
