import { store } from '../../data/store.js';
import { IShopRepository } from '../interfaces/IShopRepository.js';

export class LocalShopRepository extends IShopRepository {
  async getById(id) {
    return store.getShopById(id);
  }

  async getBySlug(slug) {
    return store.getShopBySlug(slug);
  }

  async getByAgentToken(token) {
    return store.getShopByAgentToken(token);
  }

  async getAll() {
    return store.getAllShops();
  }

  async create(shopData) {
    return store.createShop(shopData);
  }

  async update(id, updates) {
    return store.updateShop(id, updates);
  }

  async delete(id) {
    return store.deleteShop(id);
  }
}

export const localShopRepository = new LocalShopRepository();
