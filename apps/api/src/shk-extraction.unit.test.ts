import test from 'node:test';
import assert from 'node:assert/strict';
import {extractHints} from './shk-extraction.js';
test('extracts reviewable receipt and nameplate hints',()=>{const r=extractHints('Brutto: 119,00\nSeriennummer: AB12345\nModell: V200');assert.deepEqual(r.grossCentsCandidates,[11900]);assert.equal(r.serialCandidate,'AB12345');assert.equal(r.modelCandidate,'V200');assert.equal(r.requiresReview,true);});
