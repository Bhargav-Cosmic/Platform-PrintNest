export function customerOwnsOrder(order, customerId) {
  return Boolean(order && customerId && order.customer_id && order.customer_id === customerId);
}

export function shopMembershipMatches(membership, shopId) {
  return Boolean(membership && membership.status !== 'revoked' && membership.shop_id === shopId);
}

export function customerOrderQueryMatches(customer, query) {
  const value = String(query || '').trim().toLowerCase();
  return Boolean(value && (value === String(customer?.phone || '').trim().toLowerCase()
    || value === String(customer?.email || '').trim().toLowerCase()));
}
