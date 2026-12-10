// Whether a bearer token is this project's service key, in either form: the legacy service_role JWT or one of the named
// secret keys (sb_secret_...). The Dell worker, seed-house.mjs and the dashboard's Database Webhooks hold one. Compared
// directly (sha-256 digests through timingSafeEqual, so the timing says nothing about how much of a guess matched):
// no table's grants decide who counts as the service role.
import { createHash, timingSafeEqual } from 'node:crypto';

const env = (name: string) => Deno.env.get(name) ?? '';
const digest = (s: string) => createHash('sha256').update(s).digest();
const KEYS = [env('SUPABASE_SERVICE_ROLE_KEY'), ...Object.values(JSON.parse(env('SUPABASE_SECRET_KEYS') || '{}'))]
  .filter((k): k is string => typeof k === 'string' && k.length > 0)
  .map(digest);

export const isService = (token: string | null | undefined) => !!token && KEYS.some((k) => timingSafeEqual(k, digest(token)));
