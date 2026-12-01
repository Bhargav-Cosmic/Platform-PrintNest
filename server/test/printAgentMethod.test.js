import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  dispatchActiveAgentJob,
  dispatchMethodBJob,
  getAgentRoomForShop,
  getPrintAgentMethod,
  getPrintExecutionMode
} from '../services/printAgentMethod.js';

test('legacy shops and Method A shops resolve to method_a / normal room', () => {
  assert.equal(getPrintAgentMethod({ id: 'shop-legacy' }), 'method_a');
  assert.equal(getPrintExecutionMode({ id: 'shop-legacy' }), 'normal');
  assert.equal(getAgentRoomForShop({ id: 'shop-legacy' }), 'agent_shop-legacy');
  assert.equal(getPrintAgentMethod({ id: 'shop-a', settings: { print_agent_method: 'method_a' } }), 'method_a');
});

test('Method A dispatch targets only the Method A shop room', () => {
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

test('Method B / visual_agent / interactive dispatch targets only the visual_agent room', () => {
  assert.equal(getPrintExecutionMode({ settings: { print_agent_method: 'method_b' } }), 'interactive');
  assert.equal(getPrintExecutionMode({ settings: { print_agent_method: 'visual_agent' } }), 'interactive');
  assert.equal(getPrintAgentMethod({ settings: { print_execution_mode: 'interactive' } }), 'method_b');

  const events = [];
  const io = { to: room => ({ emit: (event, payload) => events.push({ room, event, payload }) }) };
  const result = dispatchMethodBJob(io, { id: 'shop-b', settings: { print_agent_method: 'method_b' } }, { job_id: 'job-b' });
  assert.deepEqual(result, {
    dispatched: true,
    method: 'method_b',
    mode: 'interactive',
    room: 'visual_agent_shop-b'
  });
  assert.deepEqual(events, [{
    room: 'visual_agent_shop-b',
    event: 'NEW_PRINT_JOB',
    payload: { job_id: 'job-b', execution_mode: 'interactive', agent_method: 'method_b' }
  }]);
});

test('unsupported saved methods fail closed without sending to either agent', () => {
  let sent = false;
  const io = { to: () => ({ emit: () => { sent = true; } }) };
  const shop = { id: 'shop-x', settings: { print_agent_method: 'method_unknown' } };

  assert.deepEqual(dispatchActiveAgentJob(io, shop, { job_id: 'job-x' }), {
    dispatched: false,
    method: 'method_unknown',
    reason: 'unsupported_method'
  });
  assert.equal(sent, false);
});

test('agent reconnect delivery emits directly on the socket', () => {
  const events = [];
  const socket = { emit: (...args) => events.push(args) };
  const payload = { job_id: 'job-a' };

  const result = dispatchActiveAgentJob(socket, { id: 'shop-a', settings: { print_agent_method: 'method_a' } }, payload, { direct: true });
  assert.equal(result.dispatched, true);
  assert.deepEqual(events, [['NEW_PRINT_JOB', { ...payload, execution_mode: 'normal', agent_method: 'method_a' }]]);
});
