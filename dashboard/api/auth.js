// POST /api/auth { action: 'send' | 'token' | 'out', email, token }: sign in with a link emailed to ALLOWED_EMAIL, and to nobody else.
// Supabase sends the link (its email sign-in; the free mailer's template has no code, only the link) and brings the browser back
// with its own token in the address; `token` trades that for this page's cookie once Supabase says whose it is. None of Supabase's
// tokens are kept.
import { mint, cookie } from '../lib/session.mjs';

const same = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'post_only' });
  const { action, email = '', token = '' } = req.body ?? {};
  const { SUPABASE_URL = '', SUPABASE_SERVICE_ROLE_KEY: key, ALLOWED_EMAIL = '', SESSION_SECRET } = process.env;
  if (action === 'out') { res.setHeader('Set-Cookie', cookie('', 0)); return res.status(200).json({ ok: true }); }
  const auth = `${SUPABASE_URL.replace(/\/+$/, '')}/auth/v1`;

  if (action === 'send') {
    // Any other address gets the same answer and no email: the page never says whose it is, and nobody can spend the email limit.
    if (ALLOWED_EMAIL && same(email, ALLOWED_EMAIL)) {
      const back = `https://${req.headers.host}/`; // must be in Supabase's redirect list, or the link lands on its Site URL
      const r = await fetch(`${auth}/otp?redirect_to=${encodeURIComponent(back)}`, { method: 'POST',
        headers: { apikey: key, Authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify({ email: ALLOWED_EMAIL, create_user: false }) });
      if (!r.ok) return res.status(502).json({ error: 'not_sent', status: r.status });
    }
    return res.status(200).json({ ok: true });
  }
  if (action === 'token') {
    if (!ALLOWED_EMAIL || !SESSION_SECRET || typeof token !== 'string' || !token) return res.status(401).json({ error: 'not_you' });
    const r = await fetch(`${auth}/user`, { headers: { apikey: key, Authorization: `Bearer ${token}` } });
    const user = r.ok ? await r.json().catch(() => null) : null;
    if (!user?.email || !user.email_confirmed_at || !same(user.email, ALLOWED_EMAIL)) return res.status(401).json({ error: 'not_you' });
    res.setHeader('Set-Cookie', cookie(mint(SESSION_SECRET), 30 * 86400));
    return res.status(200).json({ ok: true });
  }
  return res.status(400).json({ error: 'bad_action' });
}
