// RUSHES Gold bought in a store. RevenueCat keeps the receipts; this copies what it says now into the database.
//   POST /gold-store/sync   the signed-in person, right after buying or restoring -> {until, renews}
//   POST /gold-store        RevenueCat's webhook (a renewal, a refund, a failed card, a purchase moved between accounts)
// Neither is believed about the purchase itself: whoever calls only says whose to look up, and the answer comes from
// RevenueCat. So a made-up webhook changes nothing. With REVENUECAT_WEBHOOK_AUTH set, the webhook must carry it as well.
// Secrets: REVENUECAT_KEY (a public SDK key is enough to read a customer), REVENUECAT_TEST_STORE=1 only while testing.
import { createClient } from 'npm:@supabase/supabase-js@2.119.0';
import { accounts, planOf, type Plan } from './plan.ts';

const env = (name: string) => Deno.env.get(name) ?? '';
const ANON_KEY = env('SUPABASE_ANON_KEY') || JSON.parse(env('SUPABASE_PUBLISHABLE_KEYS') || '{}').default;
const SERVICE_KEY = env('SUPABASE_SERVICE_ROLE_KEY') || JSON.parse(env('SUPABASE_SECRET_KEYS') || '{}').default;
const json = (body: unknown, status = 200) => Response.json(body, { status });
const admin = createClient(env('SUPABASE_URL'), SERVICE_KEY, { auth: { persistSession: false } });

async function refresh(who: string): Promise<Plan> {
  const res = await fetch(`https://api.revenuecat.com/v1/subscribers/${who}`, {
    headers: { Authorization: `Bearer ${env('REVENUECAT_KEY')}` }, signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`RevenueCat ${res.status}`);
  const plan = planOf(await res.json(), env('REVENUECAT_TEST_STORE') === '1');
  const { error } = await admin.rpc('save_gold_purchase', { who, ...plan });
  if (error) throw error;
  return plan;
}

Deno.serve(async (req) => {
  try {
    if (req.method !== 'POST') return json({ error: 'not_found' }, 404);
    const auth = req.headers.get('Authorization') ?? '';
    if (new URL(req.url).pathname.endsWith('/sync')) {
      const { data: { user } } = await createClient(env('SUPABASE_URL'), ANON_KEY, { auth: { persistSession: false } }).auth.getUser(auth.replace(/^Bearer /, ''));
      if (!user) return json({ error: 'not_signed_in' }, 401);
      const plan = await refresh(user.id);
      return json({ until: plan.until_at, renews: plan.renews });
    }
    if (env('REVENUECAT_WEBHOOK_AUTH') && auth !== env('REVENUECAT_WEBHOOK_AUTH')) return json({ error: 'not_allowed' }, 401);
    const { event } = await req.json().catch(() => ({}));
    for (const who of accounts(event)) await refresh(who); // a throw answers 500, and RevenueCat tries again
    return json({ ok: true });
  } catch (e) {
    console.error(e);
    return json({ error: 'server_error' }, 500);
  }
});
