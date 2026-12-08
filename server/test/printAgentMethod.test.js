import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  dispatchActiveAgentJob,
  getAgentRoomForShop,
  getPrintAgentMethod,
  getPrintExecutionMode
} from '../services/printAgentMethod.js';

test('all shops resolve to method_a / normal room', () => {
  assert.equal(getPrintAgentMethod({ id: 'shop-legacy' }), 'method_a');
  assert.equal(getPrintExecutionMode({ id: 'shop-legacy' }), 'normal');
  assert.equal(getAgentRoomForShop({ id: 'shop-legacy' }), 'agent_shop-legacy');
  assert.equal(getPrintAgentMethod({ id: 'shop-a', settings: { print_agent_method: 'method_a' } }), 'method_a');
});

test('Method A dispatch targets the Method A shop room', () => {
  const emissions = [];
  const io = { to: room => ({ emit: (event, payload) => emissions.push({ room, event, payload }) }) };
  const shop = { id: 'shop-a', settings: { print_agent_method: 'method_a' } };
  const payload = { job_id: 'job-a' };

  assert.deepEqual(dispatchActiveAgentJob(io, shop, payload), {
    dispatched: true,
    method: 'method_a',
    mode: 'normal',
    room: 'agent_shop-a'
  });
  assert.deepEqual(emissions, [{
    room: 'agent_shop-a',
    event: 'NEW_PRINT_JOB',
    payload: { ...payload, execution_mode: 'normal', agent_method: 'method_a' }
  }]);
});

test('agent reconnect delivery emits directly on the socket', () => {
  const events = [];
  const socket = { emit: (...args) => events.push(args) };
  const payload = { job_id: 'job-a' };

  const result = dispatchActiveAgentJob(socket, { id: 'shop-a', settings: { print_agent_method: 'method_a' } }, payload, { direct: true });
  assert.equal(result.dispatched, true);
  assert.deepEqual(events, [['NEW_PRINT_JOB', { ...payload, execution_mode: 'normal', agent_method: 'method_a' }]]);
});
