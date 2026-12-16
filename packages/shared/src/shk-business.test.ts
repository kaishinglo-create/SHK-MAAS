import test from 'node:test';
import assert from 'node:assert/strict';
import {validateBusiness} from './shk-business.js';
test('financial amounts computed on server',()=>{const v=validateBusiness('INVOICE',{title:'Service',netCents:10000,taxPercent:19,dueDate:'2026-12-30',grossCents:1});assert.equal(v.grossCents,11900);assert.equal(v.taxCents,1900);});
test('reject invalid dates, reversed trips and excess tax',()=>{assert.throws(()=>validateBusiness('ABSENCE',{employee:'1',reason:'Urlaub',from:'2026-02-31',to:'2026-03-02'}));assert.throws(()=>validateBusiness('TRIP',{plate:'A',date:'2026-01-01',from:'A',to:'B',purpose:'C',odoStart:20,odoEnd:10,type:'Betrieblich'}));assert.throws(()=>validateBusiness('EXPENSE',{supplier:'A',date:'2026-01-01',grossCents:10,taxCents:11,category:'x',reference:'r'}));});
test('monitoring and time balances are derived',()=>{assert.equal(validateBusiness('MONITOR_READING',{metric:'Temp',value:90,limit:80,unit:'C',date:'2026-01-01'}).alert,'Grenzwert überschritten');assert.equal(validateBusiness('TIME_ENTRY',{employee:'1',date:'2026-01-01',minutes:480,targetMinutes:450}).balanceMinutes,30);});
import {businessAlerts} from './shk-business.js';
test('alerts include approved overdue invoices and upcoming vehicle deadlines',()=>{
 const alerts=businessAlerts([{id:'1',kind:'INVOICE',status:'APPROVED',payload:{dueDate:'2026-01-01'}},{id:'2',kind:'VEHICLE',status:'APPROVED',payload:{inspection:'2026-01-25',insurance:'2027-01-01'}},{id:'3',kind:'INVOICE',status:'PAID',payload:{dueDate:'2026-01-01'}}],'2026-01-10');
 assert.equal(alerts.length,2);assert.equal(alerts[0].overdue,true);
});
