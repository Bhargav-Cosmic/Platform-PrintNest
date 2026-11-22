import { store } from '../data/store.js';
import { fileStorage, localFileStorage } from './storage/index.js';

// Retention configuration: PRINT_FILE_RETENTION_MINUTES defaults to 30 minutes
const retentionMinutes = Number(process.env.PRINT_FILE_RETENTION_MINUTES || 30);
const defaultRetentionMs = retentionMinutes * 60 * 1000;

// Legacy fallbacks if specifically configured
const unpaidRetentionMs = process.env.UNPAID_FILE_RETENTION_HOURS
  ? Number(process.env.UNPAID_FILE_RETENTION_HOURS) * 60 * 60 * 1000
  : defaultRetentionMs;
const failedRetentionMs = process.env.FAILED_FILE_RETENTION_HOURS
  ? Number(process.env.FAILED_FILE_RETENTION_HOURS) * 60 * 60 * 1000
  : defaultRetentionMs;

// Active order statuses whose files must NEVER be deleted
const PROTECTED_ACTIVE_STATUSES = new Set(['pending', 'confirmed', 'queued', 'printing', 'ready']);

// Terminal statuses eligible for file deletion after retention window expires
const TERMINAL_STATUSES = new Set(['completed', 'cancelled', 'failed', 'expired']);

/**
 * Safely cleans up expired print job files and abandoned uploads.
 * Guarantees:
 * 1. Active or pending print jobs are NEVER deleted.
 * 2. Files needed by print agents are NEVER deleted while active.
 * 3. Terminal jobs (completed/cancelled/failed) files deleted only after retention window (30 mins).
 * 4. Abandoned temporary uploads deleted after 30 mins.
 * 5. Uses standard Storage API (deleteObject), never internal SQL.
 */
export async function cleanupExpiredOrderFiles(now = Date.now(), options = {}) {
  const activeStorage = options.storage || fileStorage || localFileStorage;
  const effectiveRetentionMs = options.retentionMs || defaultRetentionMs;
  let removedOrders = 0;
  let deletedFiles = 0;
  const failures = [];

  const orders = options.orders || store.orders;

  for (const order of orders) {
    if (!order.files?.length || order.file_expired) continue;

    // Safety Rule 1: Never delete files belonging to pending or active print jobs
    if (PROTECTED_ACTIVE_STATUSES.has(order.status)) {
      continue;
    }

    // Safety Rule 2: Never delete if agent is actively printing/processing
    if (order.agent_active || order.is_agent_printing) {
      continue;
    }

    // Safety Rule 3: Only clean terminal statuses or failed payment orders
    const isTerminal = TERMINAL_STATUSES.has(order.status);
    const isFailedPayment = order.payment?.status === 'failed' || order.payment?.status === 'cancelled';
    const isAbandonedPendingPayment = order.payment?.status === 'pending' && !PROTECTED_ACTIVE_STATUSES.has(order.status);

    if (!isTerminal && !isFailedPayment && !isAbandonedPendingPayment) {
      continue;
    }

    // Determine timestamp when order entered terminal status
    const terminalTime = Date.parse(order.completed_at || order.cancelled_at || order.updated_at || order.created_at || '');
    if (!Number.isFinite(terminalTime)) continue;

    const age = now - terminalTime;
    const requiredRetention = (order.payment?.status === 'pending') ? unpaidRetentionMs : effectiveRetentionMs;

    // Must be older than retention window (e.g. 30 minutes)
    if (age < requiredRetention) {
      continue;
    }

    // Safely delete order files using the Storage API
    let allDeleted = true;
    for (const file of order.files) {
      try {
        const key = file.storage_key || null;
        const legacyName = file.stored_name;
        const deleted = await activeStorage.deleteObject(key, legacyName);
        if (deleted !== false) {
          deletedFiles += 1;
        }
      } catch (error) {
        allDeleted = false;
        failures.push({ orderId: order.id, file: file.file_name, error: error.message });
        console.warn(`[FileCleanup] Warning: Could not delete storage object for order ${order.id}: ${error.message}`);
      }
    }

    if (allDeleted && typeof store.updateOrder === 'function') {
      store.updateOrder(order.id, { files: [], file_expired: true, status: order.status === 'completed' ? 'completed' : 'expired' });
      removedOrders += 1;
    }
  }

  // Reap abandoned temporary uploads (files uploaded but never submitted in an order)
  let reapedTemporary = 0;
  try {
    if (typeof activeStorage.reapTemporaryFiles === 'function') {
      reapedTemporary = await activeStorage.reapTemporaryFiles({ olderThanMs: effectiveRetentionMs, now });
    }
  } catch (err) {
    failures.push({ scope: 'reapTemporaryFiles', error: err.message });
    console.warn(`[FileCleanup] Warning: Failed to reap temporary files: ${err.message}`);
  }

  console.log(`[FileCleanup] Execution complete: ${removedOrders} orders cleaned (${deletedFiles} files deleted), ${reapedTemporary} abandoned uploads reaped, ${failures.length} failures.`);

  return {
    removedOrders,
    deletedFiles,
    reapedTemporary,
    failures
  };
}
