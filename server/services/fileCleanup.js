import { store } from '../data/store.js';
import { localFileStorage } from './storage/localFileStorage.js';
const unpaidRetentionMs = Number(process.env.UNPAID_FILE_RETENTION_HOURS || 24) * 60 * 60 * 1000;
const failedRetentionMs = Number(process.env.FAILED_FILE_RETENTION_HOURS || 72) * 60 * 60 * 1000;

export function cleanupExpiredOrderFiles(now = Date.now()) {
  let removedOrders = 0;
  for (const order of store.orders) {
    if (!order.files?.length || order.file_expired) continue;
    const age = now - Date.parse(order.created_at || '');
    const retention = order.payment?.status === 'pending' ? unpaidRetentionMs : failedRetentionMs;
    if (!Number.isFinite(age) || age < retention || ['ready', 'completed'].includes(order.status)) continue;

    for (const file of order.files) {
      try { localFileStorage.deleteObject(file.storage_key || null, file.stored_name); } catch (error) {
        if (error.code !== 'ENOENT') console.warn(`[Privacy] Could not expire local print file: ${error.message}`);
      }
    }
    store.updateOrder(order.id, { files: [], file_expired: true, status: 'expired' });
    removedOrders += 1;
  }
  localFileStorage.reapTemporaryFiles();
  return removedOrders;
}
