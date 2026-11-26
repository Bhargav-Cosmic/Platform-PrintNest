import { randomBytes } from 'crypto';
import path from 'path';
import { store } from '../data/store.js';

const GRANT_TTL_MS = 15 * 60 * 1000;
const ACTIVE_AGENT_STATUSES = new Set(['queued', 'downloading', 'validating', 'printing']);

export function createAgentFileGrantStore({ findOrder, now = () => Date.now(), ttlMs = GRANT_TTL_MS }) {
  const grants = new Map();

  const validateGrantOrder = (grant, order) => {
    if (!order || order.shop_id !== grant.shopId || order.payment?.status !== 'paid') return false;
    return ACTIVE_AGENT_STATUSES.has(order.status);
  };

  return {
    createJobPayload(order) {
      for (const [token, grant] of grants) if (grant.expiresAt <= now()) grants.delete(token);
      const files = (order.files || []).flatMap((file) => {
        const fileName = path.basename(file.stored_name || '');
        if (!fileName || fileName !== file.stored_name || !/^doc_[a-zA-Z0-9_.-]+\.pdf$/i.test(fileName)) return [];
        const token = randomBytes(32).toString('hex');
        grants.set(token, { fileName, storageKey: file.storage_key || null, orderId: order.id, shopId: order.shop_id, expiresAt: now() + ttlMs });
        return [{ url: `/api/files/${token}`, original_name: file.original_name, settings: file.settings || {} }];
      });

      return {
        job_id: order.id,
        customer_name: order.customer_name,
        files,
        file_url: files[0]?.url,
        file_name: files[0]?.original_name,
        print_config: order.print_config,
        pricing: order.pricing_breakdown
      };
    },

    consume(token) {
      const grant = grants.get(token);
      grants.delete(token);
      if (!grant || grant.expiresAt < now()) return null;

      const order = findOrder(grant.orderId);
      if (!validateGrantOrder(grant, order)) return null;
      return grant;
    },

    async consumeAsync(token, asyncFindOrder = findOrder) {
      const grant = grants.get(token);
      grants.delete(token);
      if (!grant || grant.expiresAt < now()) return null;

      const order = await asyncFindOrder(grant.orderId);
      if (!validateGrantOrder(grant, order)) return null;
      return grant;
    },

    revokeOrderGrants(orderId) {
      for (const [token, grant] of grants) {
        if (grant.orderId === orderId) grants.delete(token);
      }
    }
  };
}

const grantStore = createAgentFileGrantStore({ findOrder: id => store.getOrderById(id) });
export const createAgentJobPayload = order => grantStore.createJobPayload(order);
export const consumeAgentFileGrant = token => grantStore.consume(token);
export const consumeAgentFileGrantAsync = (token, asyncFindOrder) => grantStore.consumeAsync(token, asyncFindOrder);
export const revokeAgentOrderGrants = orderId => grantStore.revokeOrderGrants(orderId);
