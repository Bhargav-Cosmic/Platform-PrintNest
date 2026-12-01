import { store } from '../data/store.js';
import { orderRepository, shopRepository, activeDatabaseMode } from '../repositories/index.js';

export async function ensureOrderShopPersisted(order, {
  mode = activeDatabaseMode,
  shops = shopRepository,
  shopStore = store
} = {}) {
  if (mode === 'local') return;
  const shopId = String(order?.shop_id || '').trim();
  if (!shopId) throw new Error('Cannot persist an order without a shop ID.');

  if (await shops.getById(shopId)) return;
  const shop = shopStore.getShopById(shopId);
  if (!shop) {
    throw new Error(`Cannot persist order: shop "${shopId}" is missing from the shop registry.`);
  }

  try {
    await shops.create(shop);
  } catch (createError) {
    // Another request may have created this shop after the initial lookup.
    const concurrentlyCreatedShop = await shops.getById(shopId);
    if (!concurrentlyCreatedShop) {
      throw new Error(`Cannot persist order: shop "${shopId}" could not be saved to the database. ${createError.message}`);
    }
  }
}

/**
 * Persist an order before acknowledging checkout. PostgreSQL is authoritative in
 * production; the in-memory store is only a cache there. Local mode delegates to
 * its repository, which writes the existing JSON store.
 */
export async function persistOrder(order) {
  await ensureOrderShopPersisted(order);
  const saved = await orderRepository.create(order);
  const persistedOrder = saved || order;
  if (activeDatabaseMode !== 'local') store.createOrder(persistedOrder);
  return persistedOrder;
}
