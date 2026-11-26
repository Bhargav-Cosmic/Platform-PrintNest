import { store } from '../data/store.js';
import { orderRepository, activeDatabaseMode } from '../repositories/index.js';

/**
 * Persist an order before acknowledging checkout. PostgreSQL is authoritative in
 * production; the in-memory store is only a cache there. Local mode delegates to
 * its repository, which writes the existing JSON store.
 */
export async function persistOrder(order) {
  const saved = await orderRepository.create(order);
  const persistedOrder = saved || order;
  if (activeDatabaseMode !== 'local') store.createOrder(persistedOrder);
  return persistedOrder;
}
