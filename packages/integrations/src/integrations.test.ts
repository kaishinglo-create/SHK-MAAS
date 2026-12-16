import test from 'node:test';
import assert from 'node:assert/strict';
import { FixtureSupplierAdapter, FixtureManufacturerAdapter } from './index.js';

test('fixture supplier search returns result', async () => {
  const a = new FixtureSupplierAdapter();
  const r = await a.searchProducts('pumpe');
  assert.equal(r[0].sku, 'FIX-001');
});

test('fixture manufacturer lookup', async () => {
  const a = new FixtureManufacturerAdapter();
  const r = await a.lookupBySerial('SER123');
  assert.equal(r.serial, 'SER123');
});
