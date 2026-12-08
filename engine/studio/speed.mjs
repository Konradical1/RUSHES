// The Studio's speed tab: how long every real make took, phase by phase, from the phone's tap to the reel being ready. Read from jobs:
// phone (the app's own report, supabase 20261204000000_testflight.sql) and report.stages (the worker's laps and the engine's stages,
// engine/worker/lib.mjs handleJob). Nothing new is recorded for it; the numbers only go as far as this local page.

// The stacked phases, in the order they happen. Worker laps (claim, download, prep, engine, report, upload) add up to worker_ms, and the
// engine's own stages fill engine_ms; what they leave over goes to `rest`, so each make's segments add up to its whole time.
export const PHASES = [
  ['phone', 'Phone (ready + send)'], ['queue', 'Wait in line'], ['download', 'Download'], ['ingest', 'Ingest'],
  ['describe', 'Describe'], ['story', 'Story'], ['voice', 'Voice'], ['rest', 'Cut, render + rest'],
];

const ms = (a, b) => (a && b ? new Date(b) - new Date(a) : null);
const num = v => (Number.isFinite(v) ? v : 0);

// One job row ({ id, status, genre, user_id, created_at, finished_at, phone, stages, wclaimed }) as the page shows it. Clocks: created_at
// and finished_at are the database's, wclaimed the worker's, phone times are ms from the tap. A make the phone never reported (the Studio,
// older builds) has no phone or queue part.
export function rowOf(j) {
  const p = j.phone, s = j.stages ?? {};
  const tap = p && j.created_at ? new Date(new Date(j.created_at) - num(p.created_ms)) : null;
  const sealed = tap && Number.isFinite(p.total_ms) ? new Date(+tap + p.total_ms) : null;
  const phone = p && Number.isFinite(p.total_ms) ? p.total_ms : 0;
  const queue = sealed && j.wclaimed ? Math.max(0, ms(sealed, j.wclaimed)) : 0; // ponytail: the Dell's clock against the database's; clamped
  const eng = { ingest: num(s.ingest_ms), describe: num(s.describe_ms), story: num(s.story_ms), voice: num(s.voice_ms) };
  const parts = { phone, queue, download: num(s.download_ms), ...eng };
  parts.rest = Math.max(0, num(s.worker_ms) - parts.download - Object.values(eng).reduce((a, b) => a + b, 0));

  const items = p?.items ?? [];
  const sent = items.filter(i => i.outcome === 'sent' && Number.isFinite(i.upload_ms) && i.upload_ms > 0);
  const bytes = sent.reduce((a, i) => a + num(i.export?.bytes_out ?? i.bytes_in), 0), upMs = sent.reduce((a, i) => a + i.upload_ms, 0);
  return {
    id: j.id, status: j.status, genre: j.genre, user: j.user_id, at: j.created_at,
    timed: Number.isFinite(s.worker_ms), // the worker wrote its laps (jobs before 2026-12-04 did not)
    total: Object.values(parts).reduce((a, b) => a + b, 0), parts,
    wall: tap && j.finished_at ? ms(tap, j.finished_at) : null, // the tap to finish_job, on the database's clock
    phone: p ? {
      app: p.app ?? null, items: items.length, sent: sent.length, icloud: items.filter(i => i.cloud).length,
      first_upload_ms: p.first_upload_ms ?? null, export_ms: items.reduce((a, i) => a + num(i.export?.ms), 0),
      // per-connection rate: bytes over the time each upload took, added up (uploads run side by side, so the pipe is faster than this)
      mb: +(bytes / 1e6).toFixed(1), mbps: upMs ? +((bytes * 8) / upMs / 1000).toFixed(1) : null, away_ms: p.away?.ms ?? 0, error: p.error ?? null,
    } : null,
    server: { download_mb: s.download_mb ?? null, claim_ms: s.claim_ms ?? null, prep_ms: s.prep_ms ?? null, startup_ms: s.startup_ms ?? null,
      cut_ms: s.cut_ms ?? null, render_ms: s.render_ms ?? null, upload_ms: s.upload_ms ?? null },
  };
}

// Nearest-rank percentile (0.5 median, 0.9 p90); null with no values.
export function pct(values, q) {
  const v = values.filter(Number.isFinite).sort((a, b) => a - b);
  return v.length ? v[Math.min(v.length - 1, Math.max(0, Math.ceil(q * v.length) - 1))] : null;
}
