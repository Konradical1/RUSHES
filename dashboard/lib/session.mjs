// The stats page's session: one cookie, `s=<expiry ms>.<HMAC of the expiry>`, made after the email code checks out (api/auth.js)
// and read by api/stats.js. Nothing about the person is in it: only one address can ever get one.
import { createHmac, timingSafeEqual } from 'node:crypto';

const mac = (secret, exp) => createHmac('sha256', secret).update(String(exp)).digest('base64url');

export const mint = (secret, now = Date.now(), days = 30) => { const exp = now + days * 864e5; return `${exp}.${mac(secret, exp)}`; };

export function valid(cookieHeader, secret, now = Date.now()) {
  const m = /(?:^|;\s*)s=(\d+)\.([\w-]+)/.exec(cookieHeader ?? '');
  if (!m || !secret) return false;
  const want = Buffer.from(mac(secret, m[1])), got = Buffer.from(m[2]);
  return want.length === got.length && timingSafeEqual(want, got) && Number(m[1]) > now;
}

export const cookie = (value, maxAge) => `s=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
