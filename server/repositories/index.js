import { localShopRepository } from './local/LocalShopRepository.js';
import { localOrderRepository } from './local/LocalOrderRepository.js';
import { localCustomerRepository } from './local/LocalCustomerRepository.js';
import { PostgresShopRepository } from './postgres/PostgresShopRepository.js';
import { PostgresOrderRepository } from './postgres/PostgresOrderRepository.js';
import { PostgresCustomerRepository } from './postgres/PostgresCustomerRepository.js';

const mode = (process.env.DATABASE_MODE || 'local').toLowerCase().trim();

let shopRepo;
let orderRepo;
let customerRepo;

if (mode === 'postgres' || mode === 'supabase') {
  shopRepo = new PostgresShopRepository();
  orderRepo = new PostgresOrderRepository();
  customerRepo = new PostgresCustomerRepository();
} else if (mode === 'local') {
  shopRepo = localShopRepository;
  orderRepo = localOrderRepository;
  customerRepo = localCustomerRepository;
} else {
  throw new Error(`[Database Configuration Error] Unknown DATABASE_MODE='${mode}'. Valid options are 'local' or 'postgres'.`);
}

export const shopRepository = shopRepo;
export const orderRepository = orderRepo;
export const customerRepository = customerRepo;
export { mode as activeDatabaseMode };
