/**
 * @interface IShopRepository
 * Defines standard CRUD operations for Shop tenants.
 */
export class IShopRepository {
  async getById(id) { throw new Error('Not implemented'); }
  async getBySlug(slug) { throw new Error('Not implemented'); }
  async getByAgentToken(token) { throw new Error('Not implemented'); }
  async getAll() { throw new Error('Not implemented'); }
  async create(shopData) { throw new Error('Not implemented'); }
  async update(id, updates) { throw new Error('Not implemented'); }
  async delete(id) { throw new Error('Not implemented'); }
}
