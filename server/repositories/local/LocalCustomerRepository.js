import { store } from '../../data/store.js';
import { ICustomerRepository } from '../interfaces/ICustomerRepository.js';

export class LocalCustomerRepository extends ICustomerRepository {
  async get(phoneOrEmail) {
    return store.getCustomer(phoneOrEmail);
  }

  async create(customerData) {
    return store.createCustomer(customerData);
  }

  async update(id, updates) {
    return store.updateCustomer(id, updates);
  }

  async getAll() {
    return store.customers;
  }
}

export const localCustomerRepository = new LocalCustomerRepository();
