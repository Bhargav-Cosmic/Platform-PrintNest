import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mapSpoolerStatus, readSpoolerState } from '../src/spoolerStatus.js';

test('spooler status reports only PRINTED or COMPLETE as printed', () => {
  assert.equal(mapSpoolerStatus(0x80), 'printed');
  assert.equal(mapSpoolerStatus(0x1000), 'printed');
  assert.equal(mapSpoolerStatus(0x08), 'spooling');
  assert.equal(mapSpoolerStatus(0x10), 'spooling');
  assert.equal(mapSpoolerStatus(0), 'queued');
});

test('spooler failure and deletion flags are not reported as success', () => {
  assert.equal(mapSpoolerStatus(0x02), 'error');
  assert.equal(mapSpoolerStatus(0x20), 'error');
  assert.equal(mapSpoolerStatus(0x40), 'error');
  assert.equal(mapSpoolerStatus(0x100), 'deleted');
  assert.equal(readSpoolerState({ raw_status: 0x80 }), 'printed');
});
