import test from 'node:test';
import assert from 'node:assert/strict';
import {seed,day,clockAction,validBackup,answer,log} from './core.js';
test('Beispieldaten sind gültig und referenziell konsistent',()=>{const s=seed();assert.ok(validBackup(s));assert.ok(s.orders.every(o=>s.customers.some(c=>c.id===o.customerId)));assert.ok(s.orders.every(o=>o.date===day()));});
test('Stempeluhr zieht Pausen ab',()=>{const s=seed();const t=new Date('2026-01-01T08:00:00Z');const at=m=>new Date(+t+m*60000);clockAction(s,'start',at(0));clockAction(s,'pause',at(30));clockAction(s,'resume',at(45));clockAction(s,'stop',at(75));assert.equal(s.times[0].minutes,60);assert.equal(s.clock,null);assert.equal(s.audit.length,4);});
test('Ungültige Stempelaktionen und Backups werden abgelehnt',()=>{assert.throws(()=>clockAction(seed(),'pause'));assert.equal(Boolean(validBackup({version:1})),false);});
test('Assistent liest lokale Aufträge',()=>{assert.match(answer(seed(),'Welche Termine heute?'),/A-1001/);});
test('Änderungen werden protokolliert',()=>{const s=seed();log(s,'Test','A');assert.equal(s.audit[0].action,'Test');assert.equal(s.outbox.length,1);});
