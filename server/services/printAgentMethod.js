const METHOD_TO_EXECUTION_MODE = Object.freeze({
  method_a: 'normal',
  normal: 'normal',
  method_b: 'interactive',
  visual_agent: 'interactive',
  interactive: 'interactive'
});

/** Legacy shops default to Method A (normal silent background agent). */
export function getPrintExecutionMode(shop) {
  const configured = shop?.settings?.print_execution_mode || shop?.print_execution_mode || shop?.settings?.print_agent_method;
  if (configured == null || configured === '') return 'normal';
  return METHOD_TO_EXECUTION_MODE[String(configured).toLowerCase()] || null;
}

export function getPrintAgentMethod(shop) {
  const mode = getPrintExecutionMode(shop);
  if (!mode) return String(shop?.settings?.print_agent_method || shop?.settings?.print_execution_mode || shop?.print_execution_mode || 'unknown');
  return mode === 'interactive' ? 'method_b' : 'method_a';
}

export function getAgentRoomForShop(shop) {
  const mode = getPrintExecutionMode(shop);
  if (!mode || !shop?.id) return null;
  return mode === 'interactive' ? `visual_agent_${shop.id}` : `agent_${shop.id}`;
}

export function dispatchMethodBJob(target, shop, payload, { direct = false } = {}) {
  const mode = getPrintExecutionMode(shop);
  const method = mode === 'interactive' ? 'method_b' : 'method_a';
  if (!mode) return { dispatched: false, method: getPrintAgentMethod(shop), reason: 'unsupported_method' };
  if (!target || !shop?.id || !payload) {
    return { dispatched: false, method, reason: 'transport_unavailable' };
  }

  const room = getAgentRoomForShop(shop);
  const job = { ...payload, execution_mode: mode, agent_method: method };
  if (direct) target.emit('NEW_PRINT_JOB', job);
  else target.to(room).emit('NEW_PRINT_JOB', job);
  return { dispatched: true, method, mode, room };
}

export const dispatchActiveAgentJob = dispatchMethodBJob;
