import { store } from '../../data/store.js';
import { IOrderRepository } from '../interfaces/IOrderRepository.js';

export class LocalOrderRepository extends IOrderRepository {
  async getById(id) {
    return store.getOrderById(id);
  }

  async getByTrackingIdentifier(identifier) {
    const clean = String(identifier || '').trim().replace(/^#/, '');
    if (!clean) {
      return null;
    }
    const lower = clean.toLowerCase();
    return (
      store.orders.find((order) => {
        const orderId = String(order?.id || '').toLowerCase();
        const orderNumber = String(order?.order_number || '').toLowerCase();
        return orderId === lower || orderNumber === lower;
      }) || null
    );
  }

  async getByShopId(shopId) {
    return store.getOrdersByShopId(shopId);
  }

  async getByCustomer(phoneOrEmail) {
    return store.getOrdersByCustomer(phoneOrEmail);
  }

  async create(orderData) {
    return store.createOrder(orderData);
  }

  async update(id, updates) {
    return store.updateOrder(id, updates);
  }

  async getAll() {
    return store.orders;
  }
}

export const localOrderRepository = new LocalOrderRepository();
