// The stats page's numbers: who signed up, who came back, and above all who took the day's three shots (a thing, a place, a moment),
// read live from Supabase with the service role. Nothing new is recorded for it.
// A day is the contest's day everywhere: New York's date (supabase private.contest_day).
// Left out of every number: the house players (profiles.house) and test accounts (@example.com).
// "Active" on a day: the database saw the person do something then (open the app, sign in, shoot, vote, make a reel, post, comment,
// nudge, add a friend). "Shot": an entry that was not refused.

const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' });
export const nyDay = t => fmt.format(new Date(t));
const plus = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
export const SLOTS = ['thing', 'place', 'moment']; // entries.slot 0, 1, 2
// The list row a day shows: days since 2026-01-01, going round (engine/studio/server.mjs shotToday).
export const rowOf = (day, count) => { const n = Math.round((Date.parse(day) - Date.UTC(2026, 0, 1)) / 864e5); return ((n % count) + count) % count; };

const sum = a => a.reduce((x, y) => x + (Number(y) || 0), 0);
const pct = (a, b) => (b ? Math.round(a / b * 100) : null);
const median = a => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
// day -> the set of people on it
const setsBy = (rows, dayOf, who) => { const m = new Map(); for (const r of rows) { const d = dayOf(r); if (!m.has(d)) m.set(d, new Set()); m.get(d).add(who(r)); } return m; };
const size = (m, d) => m.get(d)?.size ?? 0;

// The numbers, from plain rows. Pure: lib/stats.test.mjs.
export function statsOf({ auth = [], profiles = [], priv = [], entries = [], votes = [], shots = [], jobs = [], tokens = [], friends = [],
  comments = [], nudges = [], reels = [], now = Date.now(), span = 14 }) {
  const house = new Set(profiles.filter(p => p.house).map(p => p.id));
  const test = new Set(auth.filter(u => /@example\.com$/i.test(u.email ?? '')).map(u => u.id));
  const real = id => !!id && !house.has(id) && !test.has(id);
  const people = auth.filter(u => real(u.id));
  const names = new Map(profiles.map(p => [p.id, p.username]));

  const today = nyDay(now), days = Array.from({ length: span }, (_, i) => plus(today, i - span + 1)), yday = days.at(-2);
  const week = new Set(days.slice(-7));

  const E = entries.filter(e => real(e.user_id)), shot = E.filter(e => e.status !== 'refused');
  const V = votes.filter(v => real(v.voter) && (!v.duel || v.stars === 5)); // a duel is two rows: the winner's counts as the vote
  const J = jobs.filter(j => real(j.user_id));

  const acts = [
    ...people.map(u => [u.id, u.last_sign_in_at]), ...tokens.map(t => [t.user_id, t.updated_at]), ...J.map(j => [j.user_id, j.created_at]),
    ...E.map(e => [e.user_id, e.created_at]), ...V.map(v => [v.voter, v.created_at]), ...reels.map(r => [r.user_id, r.posted_at]),
    ...comments.map(c => [c.user_id, c.created_at]), ...nudges.map(n => [n.from_user, n.at]), ...friends.map(f => [f.requested_by, f.created_at]),
  ].filter(([u, t]) => real(u) && t);
  const active = setsBy(acts, a => nyDay(a[1]), a => a[0]);
  const lastSeen = new Map();
  for (const [u, t] of acts) if (!lastSeen.has(u) || new Date(t) > new Date(lastSeen.get(u))) lastSeen.set(u, t);

  // day -> person -> shots that day
  const perDay = new Map();
  for (const e of shot) { if (!perDay.has(e.day)) perDay.set(e.day, new Map()); const m = perDay.get(e.day); m.set(e.user_id, (m.get(e.user_id) ?? 0) + 1); }
  const shooters = d => perDay.get(d)?.size ?? 0;
  const withN = (d, n) => [...(perDay.get(d)?.values() ?? [])].filter(c => c >= n).length;
  const voters = setsBy(V, v => v.day, v => v.voter);
  const votesOn = d => V.filter(v => v.day === d).length;

  let total = people.filter(u => nyDay(u.created_at) < days[0]).length;
  const totals = days.map(d => (total += people.filter(u => nyDay(u.created_at) === d).length));
  const activeWeek = new Set(acts.filter(a => week.has(nyDay(a[1]))).map(a => a[0])).size;

  const head = [
    { label: 'Users', value: people.length, note: `+${people.filter(u => week.has(nyDay(u.created_at))).length} this week`, series: totals },
    { label: 'Active today', value: size(active, today), note: `${size(active, yday)} yesterday · ${activeWeek} this week`, series: days.map(d => size(active, d)) },
    { label: 'Shot today', value: shooters(today), note: `${pct(shooters(today), size(active, today)) ?? 0}% of active · ${shooters(yday)} yesterday`, series: days.map(shooters) },
    { label: 'All three today', value: withN(today, 3), note: `${pct(withN(today, 3), shooters(today)) ?? 0}% of who shot · ${withN(yday, 3)} yesterday`, series: days.map(d => withN(d, 3)) },
    { label: 'Votes today', value: votesOn(today), note: `by ${size(voters, today)} ${size(voters, today) === 1 ? 'person' : 'people'} · ${votesOn(yday)} yesterday`, series: days.map(votesOn) },
  ];

  const words = d => (shots.length ? shots.find(s => s.n === rowOf(d, shots.length)) ?? null : null);
  const shootingDays = sum([...perDay.values()].map(m => m.size)); // person-days with a shot
  const bySlot = SLOTS.map((_, slot) => setsBy(shot.filter(e => e.slot === slot), e => e.day, e => e.user_id));
  const slots = SLOTS.map((name, slot) => {
    const mine = E.filter(e => e.slot === slot), ok = mine.filter(e => e.status !== 'refused'), scored = ok.filter(e => e.status === 'scored');
    const by = bySlot[slot], starsN = sum(scored.map(e => e.stars_n)), no = mine.filter(e => e.status === 'refused');
    return {
      name, word: words(today)?.[name] ?? null, today: size(by, today), yesterday: size(by, yday), share: pct(size(by, today), size(active, today)),
      series: days.map(d => size(by, d)), shots: ok.length,
      kept: pct(sum([...by.values()].map(s => s.size)), shootingDays), // of the days someone shot at all, how often this one was among them
      ai: scored.length ? Math.round(sum(scored.map(e => e.ai)) / scored.length) : null, // of 400
      stars: starsN ? Math.round(sum(scored.map(e => e.stars_sum)) / starsN * 10) / 10 : null,
      retaken: ok.filter(e => e.swaps > 0).length,
      refused: { face: no.filter(e => e.refused === 'face').length, unsafe: no.filter(e => e.refused === 'unsafe').length, not_a_photo: no.filter(e => e.refused === 'not_a_photo').length },
    };
  });

  // The last 7 days, in person-days: of the times someone was active, how far they got.
  const wk = [...week];
  const funnel = { active: sum(wk.map(d => size(active, d))), one: sum(wk.map(d => withN(d, 1))), two: sum(wk.map(d => withN(d, 2))), three: sum(wk.map(d => withN(d, 3))) };

  const first = shot.map(e => e.day).sort()[0];
  const prompts = days.filter(d => first && d >= first).reverse().map(d => ({
    day: d, words: SLOTS.map(s => words(d)?.[s] ?? null), counts: bySlot.map(by => size(by, d)), people: shooters(d), active: size(active, d),
  }));

  const votedAndShot = sum(wk.map(d => [...(voters.get(d) ?? [])].filter(u => perDay.get(d)?.has(u)).length));
  const voting = {
    voters: days.map(d => size(voters, d)), votes: days.map(votesOn), weekVotes: sum(wk.map(votesOn)),
    share: pct(votedAndShot, funnel.one), // of the people who shot, how many also voted (7 days)
    look: (m => (m == null ? null : Math.round(m / 100) / 10))(median(V.filter(v => week.has(v.day)).map(v => v.look_ms))), // seconds on a photo
  };

  const invites = {
    used: priv.filter(p => real(p.id) && p.invited_by).length,
    top: profiles.filter(p => real(p.id) && p.invites > 0).sort((a, b) => b.invites - a.invites).slice(0, 5).map(p => ({ name: p.username, n: p.invites })),
  };

  const streak = u => { let n = 0; for (let d = perDay.get(today)?.has(u) ? today : yday; perDay.get(d)?.has(u); d = plus(d, -1)) n++; return n; };
  const count = (rows, who) => { const m = new Map(); for (const r of rows) m.set(who(r), (m.get(who(r)) ?? 0) + 1); return m; };
  const shotsWeek = count(shot.filter(e => week.has(e.day)), e => e.user_id), votesWeek = count(V.filter(v => week.has(v.day)), v => v.voter), made = count(J, j => j.user_id);
  const list = people.map(u => ({
    name: names.get(u.id) ?? null, joined: u.created_at, via: u.app_metadata?.provider ?? null, lastSeen: lastSeen.get(u.id) ?? null,
    shots: shotsWeek.get(u.id) ?? 0, votes: votesWeek.get(u.id) ?? 0, streak: streak(u.id), reels: made.get(u.id) ?? 0,
  })).sort((a, b) => String(b.lastSeen ?? '').localeCompare(String(a.lastSeen ?? '')));

  const done = J.filter(j => j.status === 'done'), failed = J.filter(j => j.status === 'failed'), usd = a => Math.round(sum(a.map(j => j.usd)) * 100) / 100;
  const reel = {
    total: J.length, today: J.filter(j => nyDay(j.created_at) === today).length, week: J.filter(j => week.has(nyDay(j.created_at))).length,
    finished: pct(done.length, done.length + failed.length), failed: failed.length,
    usdToday: usd(J.filter(j => nyDay(j.created_at) === today)), usdWeek: usd(J.filter(j => week.has(nyDay(j.created_at)))), usdTotal: usd(J),
    seconds: (m => (m == null ? null : Math.round(m / 1000)))(median(done.filter(j => j.finished_at).map(j => new Date(j.finished_at) - new Date(j.created_at)))),
  };

  return { day: today, days, head, slots, funnel, prompts, voting, invites, people: list, reels: reel, left: { house: house.size, tests: [...test].filter(id => !house.has(id)).length } };
}

// Everything the page needs, read side by side. soft: a table that fails counts as empty and is named in `errors` (never a key).
export async function load(env, { fetch: f = fetch, now = Date.now() } = {}) {
  const base = String(env.SUPABASE_URL ?? '').replace(/\/+$/, ''), key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!base || !key) throw new Error('SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY not set');
  const headers = { apikey: key, Authorization: `Bearer ${key}` }, errors = [];
  // PostgREST hands out 1000 rows a call: page until a short one. Every query names an order, so pages do not overlap.
  const rest = async (table, query) => {
    for (let out = [], o = 0; ; o += 1000) {
      const res = await f(`${base}/rest/v1/${table}?${query}&limit=1000&offset=${o}`, { headers });
      if (!res.ok) throw new Error(`${table}: ${res.status}`);
      const rows = await res.json(); out.push(...rows);
      if (rows.length < 1000) return out;
    }
  };
  const users = async () => {
    for (let out = [], page = 1; ; page++) {
      const res = await f(`${base}/auth/v1/admin/users?page=${page}&per_page=1000`, { headers });
      if (!res.ok) throw new Error(`auth users: ${res.status}`);
      const list = (await res.json()).users ?? []; out.push(...list);
      if (list.length < 1000) return out.map(u => ({ id: u.id, email: u.email, created_at: u.created_at, last_sign_in_at: u.last_sign_in_at, app_metadata: { provider: u.app_metadata?.provider } }));
    }
  };
  const soft = p => p.catch(e => { errors.push(String(e.message ?? e)); return []; });
  const since = plus(nyDay(now), -60); // ponytail: shots and votes of the last 60 days; all-time numbers would need sums kept in the database
  const [auth, profiles, priv, entries, votes, shots, jobs, tokens, friends, comments, nudges, reels] = await Promise.all([
    soft(users()),
    soft(rest('profiles', 'select=id,username,house,invites&order=id')),
    soft(rest('profile_private', 'select=id,invited_by&invited_by=not.is.null&order=id')),
    soft(rest('entries', `select=user_id,day,slot,swaps,status,refused,ai,stars_sum,stars_n,created_at&day=gte.${since}&order=created_at`)),
    soft(rest('votes', `select=voter,day,stars,duel,look_ms,created_at&day=gte.${since}&order=id`)),
    soft(rest('shots', 'select=n,thing,place,moment&order=n')),
    soft(rest('jobs', 'select=user_id,status,usd,created_at,finished_at&order=created_at')),
    soft(rest('push_tokens', 'select=user_id,updated_at&order=user_id')),
    soft(rest('friendships', 'select=requested_by,created_at&order=created_at')),
    soft(rest('comments', 'select=user_id,created_at&order=created_at')),
    soft(rest('nudges', 'select=from_user,at&order=at')),
    soft(rest('reels', 'select=user_id,posted_at&posted_at=not.is.null&order=posted_at')),
  ]);
  return { ...statsOf({ auth, profiles, priv, entries, votes, shots, jobs, tokens, friends, comments, nudges, reels, now }), errors, at: new Date(now).toISOString() };
}
