// The Studio's growth tab: who signed up, who came back, who made reels, read live from Supabase with the service role. Nothing new is
// recorded for it. "Active" means the person did something the database saw that day: signed in, made a reel, posted, commented,
// nudged, added a friend, or the app saved its push token (each launch). Test accounts (@example.com) are left out.
// Days are this Mac's days.

const day = t => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

// Everything the page needs from the tables, read side by side. soft: a table that fails (not granted, not migrated) counts as empty.
export async function load({ db, users }) {
  const errors = [], soft = p => p.catch(e => { errors.push(String(e.message ?? e)); return []; });
  const [auth, profiles, jobs, reels, comments, nudges, tokens, friends, likes] = await Promise.all([
    soft(users()),
    soft(db('profiles', 'select=id,username,created_at')),
    soft(db('jobs', 'select=user_id,genre,status,kind,usd,created_at&order=created_at.desc&limit=20000')), // ponytail: newest 20k jobs; page past that
    soft(db('reels', 'select=user_id,genre,posted_at,created_at')),
    soft(db('comments', 'select=user_id,created_at')),
    soft(db('nudges', 'select=from_user,at')),
    soft(db('push_tokens', 'select=user_id,updated_at')),
    soft(db('friendships', 'select=requested_by,status,created_at')),
    soft(db('likes', 'select=user_id')),
  ]);
  return { ...growthOf({ auth, profiles, jobs, reels, comments, nudges, tokens, friends, likes }), errors };
}

// The numbers, from plain rows. Pure: studio/test.mjs.
export function growthOf({ auth = [], profiles = [], jobs = [], reels = [], comments = [], nudges = [], tokens = [], friends = [], likes = [], now = Date.now() }) {
  const test = new Set(auth.filter(u => /@example\.com$/i.test(u.email ?? '')).map(u => u.id));
  const real = x => x && !test.has(x);
  const people = auth.filter(u => real(u.id));
  const names = new Map(profiles.map(p => [p.id, p.username]));

  // who did something, when: [user, time]
  const acts = [
    ...people.map(u => [u.id, u.last_sign_in_at]), ...jobs.map(j => [j.user_id, j.created_at]), ...reels.map(r => [r.user_id, r.posted_at]),
    ...comments.map(c => [c.user_id, c.created_at]), ...nudges.map(n => [n.from_user, n.at]),
    ...tokens.map(t => [t.user_id, t.updated_at]), ...friends.map(f => [f.requested_by, f.created_at]),
  ].filter(([u, t]) => real(u) && t);
  const lastSeen = new Map();
  for (const [u, t] of acts) if (!lastSeen.has(u) || new Date(t) > new Date(lastSeen.get(u))) lastSeen.set(u, t);

  const today = day(now), daysBack = n => day(now - n * 864e5);
  const within = (t, n) => t && day(t) > daysBack(n); // the last n days, today included
  const activeIn = n => new Set(acts.filter(([, t]) => within(t, n)).map(([u]) => u)).size;
  const realJobs = jobs.filter(j => real(j.user_id)), realReels = reels.filter(r => real(r.user_id));
  const makers = n => new Set(realJobs.filter(j => within(j.created_at, n)).map(j => j.user_id)).size;
  const sum = a => +a.reduce((x, j) => x + (Number(j.usd) || 0), 0).toFixed(2);

  // the last 30 days, oldest first
  const series = Array.from({ length: 30 }, (_, i) => daysBack(29 - i)).map(d => ({
    day: d,
    joined: people.filter(u => day(u.created_at) === d).length,
    active: new Set(acts.filter(([, t]) => day(t) === d).map(([u]) => u)).size,
    makes: realJobs.filter(j => day(j.created_at) === d).length,
    makers: new Set(realJobs.filter(j => day(j.created_at) === d).map(j => j.user_id)).size,
  }));
  let total = people.filter(u => day(u.created_at) < series[0].day).length;
  for (const s of series) s.total = total += s.joined;

  const styles = {};
  for (const j of realJobs.filter(j => within(j.created_at, 7))) styles[j.genre] = (styles[j.genre] ?? 0) + 1;
  const madeBy = new Map();
  for (const j of realJobs) madeBy.set(j.user_id, (madeBy.get(j.user_id) ?? 0) + 1);
  const done = realJobs.filter(j => j.status === 'done').length, failed = realJobs.filter(j => j.status === 'failed').length;

  return {
    today,
    users: {
      total: people.length, onboarded: people.filter(u => names.has(u.id)).length,
      today: people.filter(u => day(u.created_at) === today).length, week: people.filter(u => within(u.created_at, 7)).length,
      tests: test.size,
    },
    active: { today: activeIn(1), week: activeIn(7), month: activeIn(30) },
    makes: {
      total: realJobs.length, today: realJobs.filter(j => within(j.created_at, 1)).length, week: realJobs.filter(j => within(j.created_at, 7)).length,
      makersToday: makers(1), makersWeek: makers(7), everMade: madeBy.size,
      done, failed, successRate: done + failed ? Math.round(done / (done + failed) * 100) : null,
      usdToday: sum(realJobs.filter(j => within(j.created_at, 1))), usdWeek: sum(realJobs.filter(j => within(j.created_at, 7))), usdTotal: sum(realJobs),
    },
    social: {
      reels: realReels.length, posted: realReels.filter(r => r.posted_at).length, postedToday: realReels.filter(r => within(r.posted_at, 1)).length,
      likes: likes.filter(l => real(l.user_id)).length, comments: comments.filter(c => real(c.user_id)).length,
      friendships: friends.filter(f => f.status === 'accepted' && real(f.requested_by)).length,
    },
    series,
    styles: Object.entries(styles).sort((a, b) => b[1] - a[1]),
    people: people.map(u => ({
      name: names.get(u.id) ?? null, joined: u.created_at, via: u.app_metadata?.provider ?? null,
      lastSeen: lastSeen.get(u.id) ?? null, makes: madeBy.get(u.id) ?? 0,
    })).sort((a, b) => String(b.lastSeen ?? '').localeCompare(String(a.lastSeen ?? ''))),
  };
}
