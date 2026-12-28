import { store } from '../data/store.js';
import { orderRepository, shopRepository, activeDatabaseMode } from '../repositories/index.js';

const persistedShopIds = new Set();

export async function ensureOrderShopPersisted(order, {
  mode = activeDatabaseMode,
  shops = shopRepository,
  shopStore = store,
  force = false
} = {}) {
  if (mode === 'local') return;
  const shopId = String(order?.shop_id || '').trim();
  if (!shopId) throw new Error('Cannot persist an order without a shop ID.');

  const canUseCache = !force && shops === shopRepository;
  if (canUseCache && persistedShopIds.has(shopId)) return;

  if (await shops.getById(shopId)) {
    if (shops === shopRepository) persistedShopIds.add(shopId);
    return;
  }
  const shop = shopStore.getShopById(shopId);
  if (!shop) {
    throw new Error(`Cannot persist order: shop "${shopId}" is missing from the shop registry.`);
  }

  try {
    await shops.create(shop);
    if (shops === shopRepository) persistedShopIds.add(shopId);
  } catch (createError) {
    // Another request may have created this shop after the initial lookup.
    const concurrentlyCreatedShop = await shops.getById(shopId);
    if (!concurrentlyCreatedShop) {
      throw new Error(`Cannot persist order: shop "${shopId}" could not be saved to the database. ${createError.message}`);
    }
    if (shops === shopRepository) persistedShopIds.add(shopId);
  }
}

/**
 * Persist an order before acknowledging checkout. PostgreSQL is authoritative in
 * production; the in-memory store is only a cache there. Local mode delegates to
 * its repository, which writes the existing JSON store.
 */
export async function persistOrder(order) {
  await ensureOrderShopPersisted(order);
  let saved;
  try {
    saved = await orderRepository.create(order);
  } catch (err) {
    const shopId = String(order?.shop_id || '').trim();
    const isForeignKeyMissing = err?.code === '23503' || /foreign key/i.test(err?.message || '');
    if (activeDatabaseMode !== 'local' && shopId && isForeignKeyMissing && persistedShopIds.has(shopId)) {
      persistedShopIds.delete(shopId);
      await ensureOrderShopPersisted(order, { force: true });
      saved = await orderRepository.create(order);
    } else {
      throw err;
    }
  }
  const persistedOrder = saved || order;
  if (activeDatabaseMode !== 'local') store.createOrder(persistedOrder, { skipDatabaseSync: true });
  return persistedOrder;
}
