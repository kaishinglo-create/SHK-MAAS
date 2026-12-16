import test from 'node:test';
import assert from 'node:assert/strict';
import { FixtureVoiceProvider, callEventSchema } from './index.js';

test('fixture provider creates session', async () => {
  const p = new FixtureVoiceProvider();
  const r = await p.startSession({ provider:'fixture', externalCallId:'c1', fromNumber:'+49111', toNumber:'+49222', language:'de-DE' });
  assert.equal(r.sessionId, 'fixture:c1');
});

test('call event schema validates', () => {
  const parsed = callEventSchema.parse({ externalCallId:'c2', fromNumber:'+49111', toNumber:'+49222' });
  assert.equal(parsed.language, 'de-DE');
});
