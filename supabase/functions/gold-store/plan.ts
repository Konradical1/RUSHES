// What RevenueCat says about one person, turned into the row private.gold_purchases keeps. Apart from index.ts so
// node --test can check it without Deno (plan.test.ts, run by supabase/tests). No imports.
export const ENTITLEMENT = 'rushes_gold'; // its identifier in RevenueCat's product catalog

type Sub = { store?: string; refunded_at?: string | null; unsubscribe_detected_at?: string | null };
export type Info = {
  request_date_ms: number;
  subscriber: {
    entitlements: Record<string, { expires_date: string | null; grace_period_expires_date?: string | null; product_identifier: string }>;
    subscriptions: Record<string, Sub>;
  };
};
export type Plan = { until_at: string | null; product: string | null; store: string | null; renews: boolean; as_of: string };

/**
 * Paid until the period ends, or the store's own grace for a failed card if that is later. A refund ends it at once.
 * The Test Store sells for nothing to anyone holding its public key, so it counts only where `testStore` says so.
 */
export function planOf(info: Info, testStore = false): Plan {
  const as_of = new Date(info.request_date_ms).toISOString();
  const none: Plan = { until_at: null, product: null, store: null, renews: false, as_of };
  const e = info.subscriber.entitlements[ENTITLEMENT];
  if (!e?.expires_date) return none; // never bought, or a kind of purchase RUSHES does not sell
  const sub = info.subscriber.subscriptions[e.product_identifier] ?? {};
  if (sub.store === 'test_store' && !testStore) return none;
  const ends = Math.max(Date.parse(e.expires_date), Date.parse(e.grace_period_expires_date ?? '') || 0);
  const until = sub.refunded_at ? Math.min(ends, Date.parse(sub.refunded_at)) : ends;
  return {
    until_at: new Date(until).toISOString(),
    product: e.product_identifier,
    store: sub.store ?? null,
    renews: !sub.refunded_at && !sub.unsubscribe_detected_at,
    as_of,
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The RUSHES accounts a webhook's event is about: the buyer, or both sides of a purchase moved between accounts. */
export function accounts(event: Record<string, unknown> | undefined): string[] {
  const ids = [event?.app_user_id, event?.transferred_from, event?.transferred_to].flat();
  return [...new Set(ids.filter((id): id is string => typeof id === 'string' && UUID.test(id)))].slice(0, 10);
}
