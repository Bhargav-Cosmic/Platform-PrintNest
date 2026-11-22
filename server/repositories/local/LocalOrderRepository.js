import { store } from '../../data/store.js';
import { IOrderRepository } from '../interfaces/IOrderRepository.js';

export class LocalOrderRepository extends IOrderRepository {
  async getById(id) {
    return store.getOrderById(id);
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
