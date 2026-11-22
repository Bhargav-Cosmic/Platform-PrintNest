/**
 * @interface IOrderRepository
 * Defines standard CRUD operations for customer orders.
 */
export class IOrderRepository {
  async getById(id) { throw new Error('Not implemented'); }
  async getByShopId(shopId) { throw new Error('Not implemented'); }
  async getByCustomer(phoneOrEmail) { throw new Error('Not implemented'); }
  async create(orderData) { throw new Error('Not implemented'); }
  async update(id, updates) { throw new Error('Not implemented'); }
  async getAll() { throw new Error('Not implemented'); }
}
