import test from 'node:test';
import assert from 'node:assert/strict';
import { applyError, applyResult, beginPageChange, beginSearch, closeSelector, initialSelectorState, invalidateForParentChange, openSelector, setDraft, setPending } from './selectorLogic';

test('selector logic: stale older response does not overwrite newer page/search result', () => {
  let s = initialSelectorState<any>('customer:');
  s = openSelector(s, 'customer:');
  s = setDraft(s, 'Anna');
  s = beginSearch(s); // seq 1
  const seq1 = s.requestSeq;
  s = beginPageChange(s, 2); // seq 2
  const seq2 = s.requestSeq;
  // older response arrives after newer
  s = applyResult(s, seq1, { items: [{id:'old'}], page:1, pageSize:20, total:1, totalPages:1 });
  assert.equal(s.items.length, 0); // still loading/newer pending
  assert.equal(s.loading, true);
  s = applyResult(s, seq2, { items: [{id:'new'}], page:2, pageSize:20, total:21, totalPages:2 });
  assert.deepEqual(s.items, [{id:'new'}]);
  assert.equal(s.page, 2);
  assert.equal(s.loading, false);
});

test('selector logic: parent change invalidates stale state and pending selection context', () => {
  let s = initialSelectorState<any>('property:c1');
  s = openSelector(s, 'property:c1');
  s = beginSearch(s);
  s = applyResult(s, s.requestSeq, { items:[{id:'p1'}], page:1, pageSize:20, total:1, totalPages:1 });
  s = setPending(s, 'p1');
  // parent changes
  s = invalidateForParentChange(s, 'property:c2');
  assert.equal(s.parentKey, 'property:c2');
  assert.equal(s.pendingId, null);
  assert.deepEqual(s.items, []);
  assert.equal(s.open, false);
});

test('selector logic: stale error does not overwrite newer result', () => {
  let s = initialSelectorState<any>('asset:p1');
  s = openSelector(s, 'asset:p1');
  s = beginSearch(s);
  const seq1 = s.requestSeq;
  s = beginSearch(s);
  const seq2 = s.requestSeq;
  s = applyError(s, seq1, 'old error');
  assert.equal(s.error, null);
  assert.equal(s.loading, true);
  s = applyResult(s, seq2, { items:[{id:'a2'}], page:1, pageSize:20, total:1, totalPages:1 });
  assert.equal(s.error, null);
  assert.deepEqual(s.items, [{id:'a2'}]);
});

test('selector logic: close does not apply pending selection', () => {
  let s = initialSelectorState<any>('customer:');
  s = openSelector(s, 'customer:');
  s = beginSearch(s);
  s = applyResult(s, s.requestSeq, { items:[{id:'c1'}], page:1, pageSize:20, total:1, totalPages:1 });
  s = setPending(s, 'c1');
  s = closeSelector(s);
  assert.equal(s.open, false);
  assert.equal(s.pendingId, null);
  // caller keeps previous selected value because onSelect was never called
});
