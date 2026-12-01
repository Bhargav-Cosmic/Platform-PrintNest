import { randomInt } from 'crypto';

const PAIRING_TTL_MS = 10 * 60 * 1000;

export function createAgentPairingStore({ now = () => Date.now(), ttlMs = PAIRING_TTL_MS } = {}) {
  const pendingCodes = new Map();
  return {
    create(shopId, channel = 'normal') {
      for (const [code, record] of pendingCodes) {
        if ((record.shopId === shopId && record.channel === channel) || record.expiresAt <= now()) {
          pendingCodes.delete(code);
        }
      }
      let code;
      do { code = String(randomInt(0, 1_000_000)).padStart(6, '0'); } while (pendingCodes.has(code));
      const expiresAt = now() + ttlMs;
      pendingCodes.set(code, { shopId, channel, expiresAt });
      return { code, expires_at: new Date(expiresAt).toISOString() };
    },
    consume(code, expectedChannel = 'normal') {
      const key = String(code || '');
      const record = pendingCodes.get(key);
      if (!record) return null;
      if (expectedChannel && record.channel !== expectedChannel) return null;
      pendingCodes.delete(key);
      return record.expiresAt > now() ? record.shopId : null;
    },
    clear() { pendingCodes.clear(); }
  };
}

const pairingStore = createAgentPairingStore();
export const createPairingCode = shopId => pairingStore.create(shopId, 'normal');
export const consumePairingCode = code => pairingStore.consume(code, 'normal');
export const createVisualPairingCode = shopId => pairingStore.create(shopId, 'visual_agent');
export const consumeVisualPairingCode = code => pairingStore.consume(code, 'visual_agent');
