import { ICustomerRepository } from '../interfaces/ICustomerRepository.js';

export class PostgresCustomerRepository extends ICustomerRepository {
  constructor() {
    super();
    const dbUrl = process.env.DATABASE_URL || process.env.SUPABASE_DB_URL;
    if (!dbUrl) {
      throw new Error(
        "[Database Configuration Error] DATABASE_MODE='postgres' requires a valid DATABASE_URL or SUPABASE_DB_URL in your .env file. For local testing without PostgreSQL, set DATABASE_MODE=local."
      );
    }
    this.dbUrl = dbUrl;
  }

  async get(phoneOrEmail) { throw new Error('PostgreSQL adapter connection will be activated in the Database Migration Phase.'); }
  async create(data) { throw new Error('PostgreSQL adapter connection will be activated in the Database Migration Phase.'); }
  async getAll() { throw new Error('PostgreSQL adapter connection will be activated in the Database Migration Phase.'); }
}
