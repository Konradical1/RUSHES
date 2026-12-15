// GET /api/shots: the list of the day's three (public.shots) and which row is live today. POST: change one coming day's words.
// For the one signed-in person (lib/session.mjs). The rules are the Studio's shots page's (engine/studio/server.mjs): the day that
// is live is locked, and a shot whose words change loses its rule, so the phone no longer matches it from the camera roll by itself.
import { valid } from '../lib/session.mjs';
import { nyDay, rowOf, SLOTS } from '../lib/stats.mjs';

// What a save changes: [200, the columns to write] or [status, { error }]. Pure: lib/stats.test.mjs.
export function change(rows, b, now) {
  const words = Object.fromEntries(SLOTS.map(k => [k, String(b?.[k] ?? '').replace(/\s+/g, ' ').trim()]));
  if (!Number.isInteger(b?.n) || SLOTS.some(k => !words[k] || words[k].length > 40)) return [400, { error: 'Each shot needs 1 to 40 characters.' }];
  const was = rows.find(r => r.n === b.n);
  if (!was) return [404, { error: 'No such day.' }];
  if (b.n === rowOf(nyDay(now), rows.length)) return [409, { error: 'Today is live and can no longer be changed.' }];
  return [200, Object.fromEntries(SLOTS.flatMap(k => (words[k] === was[k] ? [] : [[k, words[k]], [`${k}_rule`, null]])))];
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  if (!valid(req.headers.cookie, process.env.SESSION_SECRET)) return res.status(401).json({ error: 'signed_out' });
  const base = String(process.env.SUPABASE_URL ?? '').replace(/\/+$/, ''), key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const db = async (query, patch) => {
    const r = await fetch(`${base}/rest/v1/shots?${query}`, { method: patch ? 'PATCH' : 'GET', body: patch && JSON.stringify(patch),
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'content-type': 'application/json', Prefer: 'return=representation' } });
    if (!r.ok) throw new Error(`shots: ${r.status}`);
    return r.json();
  };
  try {
    const now = Date.now(), rows = await db('select=n,thing,place,moment&order=n');
    if (req.method === 'GET') return res.status(200).json({ rows, day: nyDay(now), today: rowOf(nyDay(now), rows.length) });
    if (req.method !== 'POST') return res.status(405).json({ error: 'GET or POST' });
    const [status, out] = change(rows, req.body, now);
    if (status !== 200) return res.status(status).json(out);
    if (Object.keys(out).length && !(await db(`n=eq.${req.body.n}`, out)).length) throw new Error('nothing was written');
    return res.status(200).json({ ok: true });
  } catch (e) { return res.status(500).json({ error: String(e.message ?? e) }); }
}
