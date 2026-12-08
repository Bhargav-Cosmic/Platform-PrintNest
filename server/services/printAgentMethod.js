/** Method A (normal silent background agent) is the sole supported print agent method. */
export function getPrintExecutionMode() {
  return 'normal';
}

export function getPrintAgentMethod() {
  return 'method_a';
}

export function getAgentRoomForShop(shop) {
  if (!shop?.id) return null;
  return `agent_${shop.id}`;
}

export function dispatchActiveAgentJob(target, shop, payload, { direct = false } = {}) {
  if (!target || !shop?.id || !payload) {
    return { dispatched: false, method: 'method_a', reason: 'transport_unavailable' };
  }

  const room = getAgentRoomForShop(shop);
  const job = { ...payload, execution_mode: 'normal', agent_method: 'method_a' };
  if (direct) target.emit('NEW_PRINT_JOB', job);
  else target.to(room).emit('NEW_PRINT_JOB', job);
  return { dispatched: true, method: 'method_a', mode: 'normal', room };
}
