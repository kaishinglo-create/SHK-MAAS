import test from 'node:test';
import assert from 'node:assert/strict';
import { hasPermission, PERMISSIONS } from './roles.js';

test('admin has device manage permission', () => {
  assert.equal(hasPermission('ADMIN', PERMISSIONS.DEVICES_MANAGE), true);
});

test('monteur cannot approve invoices', () => {
  assert.equal(hasPermission('MONTEUR', PERMISSIONS.INVOICES_APPROVE), false);
});

test('geschaeftsfuehrung has audit read', () => {
  assert.equal(hasPermission('GESCHAEFTSFUEHRUNG', PERMISSIONS.AUDIT_READ), true);
});
