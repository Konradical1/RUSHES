import assert from 'node:assert/strict';
import { test } from 'node:test';
import { accounts, planOf, type Info } from './plan.ts';

const now = Date.parse('2027-01-10T00:00:00Z');
const info = (sub = {}, ent = {}): Info => ({
  request_date_ms: now,
  subscriber: {
    entitlements: { rushes_gold: { expires_date: '2027-02-01T00:00:00Z', product_identifier: 'gold_monthly', ...ent } },
    subscriptions: { gold_monthly: { store: 'app_store', ...sub } },
  },
});
test('active, cancelled, failed card, refunded, never bought', () => {
  assert.deepEqual(planOf(info()), { until_at: '2027-02-01T00:00:00.000Z', product: 'gold_monthly', store: 'app_store', renews: true, as_of: '2027-01-10T00:00:00.000Z' });
  const cancelled = planOf(info({ unsubscribe_detected_at: '2027-01-09T00:00:00Z' }));
  assert.equal(cancelled.renews, false);
  assert.equal(cancelled.until_at, '2027-02-01T00:00:00.000Z'); // paid for, so kept to the end
  assert.equal(planOf(info({}, { grace_period_expires_date: '2027-02-17T00:00:00Z' })).until_at, '2027-02-17T00:00:00.000Z');
  assert.equal(planOf(info({ refunded_at: '2027-01-05T00:00:00Z' })).until_at, '2027-01-05T00:00:00.000Z');
  assert.equal(planOf({ request_date_ms: now, subscriber: { entitlements: {}, subscriptions: {} } }).until_at, null);
});
test('the free Test Store gives nothing unless testing is on', () => {
  assert.equal(planOf(info({ store: 'test_store' })).until_at, null);
  assert.ok(planOf(info({ store: 'test_store' }), true).until_at);
});
test('an event names accounts, and only real ones', () => {
  const [a, b] = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222'];
  assert.deepEqual(accounts({ app_user_id: a }), [a]);
  assert.deepEqual(accounts({ transferred_from: ['$RCAnonymousID:x', a], transferred_to: [b, a] }), [a, b]);
  assert.deepEqual(accounts({ app_user_id: '../offerings' }), []);
  assert.deepEqual(accounts(undefined), []);
});
