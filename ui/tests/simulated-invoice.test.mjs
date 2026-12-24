import test from 'node:test';
import assert from 'node:assert/strict';
import { SAMPLE_ADDRESS, simulatedInvoice, simulatedStatuses } from '../lib/simulated-invoice.ts';
import { SAMPLE_QR_TEXT } from '../lib/payment-qr.ts';

const createdAt='2026-01-01T12:00:00.000Z', now='2026-01-01T12:35:00.000Z', expiresAt='2026-01-01T13:00:00.000Z';
const minutes=(from,to)=>(Date.parse(to)-Date.parse(from))/60000;

test('simulation replaces scenarios consistently for zero, one and two confirmations', () => {
  for(const target of [0,1,2]) {
    for(const status of simulatedStatuses) {
      const result=simulatedInvoice(status,target,{createdAt,expiresAt},now);
      const effective=target===0 && status==='payment_detected'?'confirmed':status;
      assert.equal(result.status,effective);
      assert.equal(result.confirmations,effective==='confirmed'?target:effective==='payment_detected'?Math.max(0,target-1):0);
      assert.equal(result.timeline.some(e=>e.event==='detected'),['payment_detected','confirmed'].includes(effective));
      assert.equal(result.timeline.some(e=>e.event==='confirmed'),effective==='confirmed');
      assert.equal(result.timeline.some(e=>e.event==='expired'),effective==='expired');
      assert.deepEqual(result,simulatedInvoice(status,target,{createdAt,expiresAt},now));
    }
    assert.equal(simulatedInvoice('pending',target,{createdAt,expiresAt},now).timeline.length,1);
  }
});
test('a sample invoice keeps its own detection and confirmation times, in order', () => {
  const detectedAt='2026-01-01T12:20:00.000Z', confirmedAt='2026-01-01T12:32:00.000Z';
  const times=(status,own)=>simulatedInvoice(status,2,{createdAt,expiresAt,...own},now).timeline.map(e=>e.value);
  assert.deepEqual(times('confirmed',{detectedAt,confirmedAt}),[createdAt,detectedAt,confirmedAt]);
  assert.deepEqual(times('confirmed',{detectedAt,confirmedAt:null}),[createdAt,detectedAt,'2026-01-01T12:21:00.000Z']);
  assert.deepEqual(times('payment_detected',{detectedAt:null}),[createdAt,'2026-01-01T12:01:00.000Z']);
  assert.deepEqual(times('pending',{detectedAt,confirmedAt}),[createdAt]);
});
test('sample dates never contradict the chosen state', () => {
  const open=simulatedInvoice('pending',1,{createdAt,expiresAt},now);
  assert.deepEqual([open.createdAt,open.expiresAt],[createdAt,expiresAt]);
  const expired=simulatedInvoice('expired',1,{createdAt,expiresAt},now);
  assert.equal(minutes(expired.expiresAt,now),5);
  assert.equal(minutes(expired.createdAt,expired.expiresAt),60);
  assert.equal(expired.timeline.at(-1).value,expired.expiresAt);
  const old={createdAt:'2025-12-27T12:00:00.000Z',expiresAt:'2025-12-27T13:00:00.000Z'};
  assert.deepEqual([simulatedInvoice('expired',1,old,now).expiresAt],[old.expiresAt],'an expired sample keeps its own date');
  const reopened=simulatedInvoice('pending',1,old,now);
  assert.equal(minutes(reopened.createdAt,now),5);
  assert.equal(minutes(now,reopened.expiresAt),55);
});
test('sample pages hold nothing that could receive a payment', () => {
  assert.match(SAMPLE_QR_TEXT,/^(SAMPLE )+$/);
  assert.doesNotMatch(SAMPLE_ADDRESS,/^[1-9A-HJ-NP-Za-km-z]{95}$/);
});
