import { randomBytes } from 'crypto';
import path from 'path';
import { store } from '../data/store.js';

const GRANT_TTL_MS = 2 * 60 * 1000;

export function createAgentFileGrantStore({ findOrder, now = () => Date.now(), ttlMs = GRANT_TTL_MS }) {
  const grants = new Map();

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
      if (!order || order.shop_id !== grant.shopId || !['paid', 'pay_at_counter'].includes(order.payment?.status)) return null;
      if (!['queued', 'printing'].includes(order.status)) return null;
      return grant;
    }
  };
}

const grantStore = createAgentFileGrantStore({ findOrder: id => store.getOrderById(id) });
export const createAgentJobPayload = order => grantStore.createJobPayload(order);
export const consumeAgentFileGrant = token => grantStore.consume(token);
