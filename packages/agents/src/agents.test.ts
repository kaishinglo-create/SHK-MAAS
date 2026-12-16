import test from 'node:test';
import assert from 'node:assert/strict';
import { requiresApproval } from './index.js';

test('phone assist requires approval for binding appointment', () => {
  assert.equal(requiresApproval('PHONE-ASSIST','binding_appointment'), true);
});

test('unknown agent defaults to approval required', () => {
  assert.equal(requiresApproval('X','anything'), true);
});


test('unlisted actions require approval', () => {
  assert.equal(requiresApproval('PHONE-ASSIST','unknown_action'), true);
});
