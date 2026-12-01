export function isSubscriptionSchemaMissing(error) {
  if (error?.code === 'SUBSCRIPTION_SCHEMA_MISSING') return true;
  const message = String(error?.message || '');
  const referencesSubscriptionSchema = /(?:shop_subscriptions|subscription_plans|subscription_payments|subscription_usage|subscription_events|subscription_audit_logs)/i.test(message);
  return referencesSubscriptionSchema && (error?.code === '42P01' || error?.code === 'PGRST205');
}

export function subscriptionUnavailableDetails(error) {
  if (isSubscriptionSchemaMissing(error)) {
    return {
      status: 503,
      code: 'SUBSCRIPTION_SCHEMA_MISSING',
      message: 'Subscription database tables are not installed. Reconcile the database migration history, then apply the reviewed subscription migrations.'
    };
  }
  return {
    status: 503,
    code: 'SUBSCRIPTION_SERVICE_UNAVAILABLE',
    message: 'Subscription services are unavailable. Check the database connection and try again.'
  };
}

export function createSubscriptionSchemaError(cause) {
  const error = new Error(subscriptionUnavailableDetails(cause).message, { cause });
  error.code = 'SUBSCRIPTION_SCHEMA_MISSING';
  error.statusCode = 503;
  return error;
}
