import test from 'node:test';
import assert from 'node:assert/strict';
import {createUbl,ublInput} from './shk-ubl.js';
test('UBL draft escapes values and calculates totals',()=>{
 const party={name:'A & B',street:'Weg 1',zip:'12345',city:'Berlin',country:'DE',email:'a@example.org'};
 const input=ublInput.parse({seller:{...party,vatId:'DE123456789',iban:'DE89370400440532013000'},buyer:{...party,reference:'0401',endpointScheme:'0204'}});
 const xml=createUbl('test','2026-01-01',{title:'Service < 1',netCents:10000,taxPercent:19,dueDate:'2026-01-30'},input);
 assert.match(xml,/A &amp; B/);assert.match(xml,/Service &lt; 1/);assert.match(xml,/119.00/);assert.throws(()=>ublInput.parse({}));
});
