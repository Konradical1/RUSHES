// GET /api/stats: every number the page shows, for the one signed-in person (lib/session.mjs). The database key stays here.
import { valid } from '../lib/session.mjs';
import { load } from '../lib/stats.mjs';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  if (!valid(req.headers.cookie, process.env.SESSION_SECRET)) return res.status(401).json({ error: 'signed_out' });
  try { return res.status(200).json(await load(process.env)); } catch (e) { return res.status(500).json({ error: String(e.message ?? e) }); }
}
