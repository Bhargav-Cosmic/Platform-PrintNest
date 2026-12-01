import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assertExecutionModeMatch, interactivePreflightFailures, normalizeExecutionMode } from '../src/executionPolicy.js';

test('normal and interactive execution modes normalize legacy server values', () => {
  assert.equal(normalizeExecutionMode('method_b'), 'normal');
  assert.equal(normalizeExecutionMode('visual_agent'), 'interactive');
  assert.equal(assertExecutionModeMatch('interactive', 'visual_agent'), 'interactive');
  assert.equal(assertExecutionModeMatch('normal', 'method_b'), 'normal');
});

test('mode mismatch is rejected before either print path can run', () => {
  assert.throws(() => assertExecutionModeMatch('interactive', 'normal'), error => error.code === 'MODE_MISMATCH' && error.submitted === false);
  assert.throws(() => assertExecutionModeMatch('bogus', 'normal'), error => error.code === 'MODE_MISMATCH');
});

test('interactive mode preflight requires an unlocked desktop and the expected Sumatra version', () => {
  assert.deepEqual(interactivePreflightFailures({ desktopUnlocked: false, sumatraHealthy: true, sumatraVersion: '3.6.1' }), ['Sign in to Windows and unlock this PC.']);
  assert.deepEqual(interactivePreflightFailures({ desktopUnlocked: true, sumatraHealthy: false, sumatraVersion: '3.6.0' }), [
    'SumatraPDF is unavailable or failed its health check.', 'SumatraPDF v3.6.1 is required.'
  ]);
  assert.deepEqual(interactivePreflightFailures({ desktopUnlocked: true, sumatraHealthy: true, sumatraVersion: '3.6.1' }), []);
});
