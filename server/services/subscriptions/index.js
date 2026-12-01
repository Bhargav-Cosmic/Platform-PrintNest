import { dbClient } from '../../database/dbClient.js';
import { activeDatabaseMode } from '../../repositories/index.js';
import { createSubscriptionRepository } from './subscriptionRepository.js';
import { createSubscriptionService } from './subscriptionService.js';

export const subscriptionRepository = createSubscriptionRepository({
  mode: activeDatabaseMode,
  client: dbClient
});

export const subscriptionService = createSubscriptionService({
  repository: subscriptionRepository
});
