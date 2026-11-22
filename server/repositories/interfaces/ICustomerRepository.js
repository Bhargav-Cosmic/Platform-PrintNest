/**
 * @interface ICustomerRepository
 * Defines standard CRUD operations for customer directory.
 */
export class ICustomerRepository {
  async get(phoneOrEmail) { throw new Error('Not implemented'); }
  async create(customerData) { throw new Error('Not implemented'); }
  async update(id, updates) { throw new Error('Not implemented'); }
  async getAll() { throw new Error('Not implemented'); }
}
