import test from 'node:test';
import assert from 'node:assert/strict';
import { calculators, calculateShk } from './shk-calculators.js';
test('all calculator defaults produce finite results',()=>{for(const t of calculators){const v=Object.fromEntries(t.fields.map(f=>[f.key,f.initial]));assert.ok(Number.isFinite(calculateShk(t.id,v).value),t.id);}});
test('transmission and flow calculations',()=>{assert.equal(calculateShk('heat-transmission',{area:20,u:0.3,delta:20}).value,120);assert.equal(calculateShk('water-power',{flow:1,spread:20}).value,23.26);});
test('reject invalid inputs',()=>{assert.throws(()=>calculateShk('pipe-velocity',{flow:1,diameter:0}));assert.throws(()=>calculateShk('heat-load',{area:NaN}));assert.throws(()=>calculateShk('missing',{}));});
