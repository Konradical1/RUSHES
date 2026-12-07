// The SharedCut end of studio/sharedcut.mjs. It runs ON THE MACHINE THAT HOSTS SharedCut (the Dell), which copies it there
// on every export, and only calls SharedCut's loopback HTTP API and its own scripts; it never changes SharedCut itself.
// The session cookie (~/sharedcut-agent/cookie.txt, from SharedCut's scripts/agent/agent-session.mjs) never leaves that machine.
//
//   node sharedcut-dell.mjs mint <email>                  a 30-day agent session, when there is none
//   node sharedcut-dell.mjs export <dir>                  <dir>/edit.json + <dir>/media -> project in the private folder
//   node sharedcut-dell.mjs state <projectId>             the project's master timeline as JSON (read-back)
//   node sharedcut-dell.mjs move <projectId> <id> <sec>   nudge one exported clip (tests)
//
// stdout is one JSON line; everything else (the scripts' progress) goes to stderr. SHAREDCUT_REPO: SharedCut's folder (C:\SharedCut).
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const repo = resolve(process.env.SHAREDCUT_REPO ?? 'C:/SharedCut');
const FOLDER = 'RUSHES reels';
const { agentCookie, patchState } = await import(pathToFileURL(join(repo, 'scripts', 'state-patch.mjs')).href);
const server = (process.env.FRAME_LINE_URL ?? 'http://127.0.0.1:4310').replace(/\/$/, '');
const done = value => { process.stdout.write(JSON.stringify(value) + '\n'); process.exit(0); };
const fail = (message, code = 1) => { process.stdout.write(JSON.stringify({ error: message }) + '\n'); process.exit(code); };
process.on('unhandledRejection', e => fail(e?.message ?? String(e)));

const call = async (path, init = {}) => {
  const response = await fetch(server + path, { ...init, headers: { ...(init.body ? { 'content-type': 'application/json' } : {}), cookie: agentCookie() } });
  const text = await response.text();
  if (!response.ok) { const error = new Error(`${path} -> ${response.status} ${text.slice(0, 300)}`); error.status = response.status; throw error; }
  return text ? JSON.parse(text) : null;
};
const script = (...args) => {
  const r = spawnSync(process.execPath, args, { cwd: repo, stdio: ['ignore', 2, 2] });
  if (r.status !== 0) throw new Error(`${args.find(a => a.startsWith('scripts/'))} exited ${r.status}`);
};
// The two-step library change the dashboard makes: preview (gives the revision), then commit with it.
const library = async change => {
  const { preview } = await call('/api/library', { method: 'POST', body: JSON.stringify({ ...change, preview: true }) });
  return call('/api/library', { method: 'POST', body: JSON.stringify({ ...change, revision: preview.revision }) });
};
const me = async () => (await call('/api/auth/me').catch(() => null))?.user ?? null;
const prefixOf = timelineId => `bt-${createHash('sha1').update(timelineId).digest('hex').slice(0, 10)}-`; // build-timeline.mjs's clip ids

const [cmd, ...args] = process.argv.slice(2);
if (cmd === 'mint') {
  if (!agentCookie() || !(await me())) script('scripts/agent/agent-session.mjs', args[0], '30');
  done({ ok: Boolean(await me()) });
}
const user = await me();
if (!user) fail('NO_SESSION', 3);

if (cmd === 'export') {
  const dir = resolve(args[0]), edit = JSON.parse(readFileSync(join(dir, 'edit.json'), 'utf8')), name = edit.project;
  script('scripts/import-folder.mjs', '--name', name, join(dir, 'media'));
  script('--experimental-strip-types', '--no-warnings', 'scripts/build-timeline.mjs', join(dir, 'edit.json'));
  let { state } = await call('/api/state');
  const project = state.projects.find(p => p.name === name);
  if (!project) fail(`project "${name}" did not appear`);
  // import-folder.mjs makes the timeline at least 60 s; the reel's own length keeps a render from running on in black.
  const end = Math.max(...[...edit.clips, ...(edit.text ?? [])].map(c => c.start + c.duration));
  await patchState(call, s => {
    const t = s.timelines.find(t => t.projectId === project.id);
    return Math.abs(t.duration - end) > 0.001 ? { timelines: { upsert: [{ ...t, duration: end }], remove: [] } } : null;
  });

  let view = await call('/api/library');
  let folder = view.folders.find(f => f.name === FOLDER && f.ownerId === user.id && !f.parentId);
  if (!folder) {
    const made = await library({ action: 'create', parentId: null, name: FOLDER, shared: false, classRole: 'Editor', members: [] });
    view = made; folder = made.folders.find(f => f.id === made.id);
  }
  if (view.locations[project.id] !== folder.id) view = await library({ action: 'move', kind: 'project', id: project.id, parentId: folder.id });
  folder = view.folders.find(f => f.id === folder.id);
  const others = folder.effectiveMembers.filter(m => m.userId !== user.id);
  const private_ = !folder.shared && !folder.classShared && !folder.members.length && !others.length && view.locations[project.id] === folder.id
    && !project.shared && project.members.every(m => m.userId === user.id);

  // Wait (up to 5 min) for the uploads to finish preparing, so the editor opens on playable media.
  const until = Date.now() + 300_000;
  let media;
  for (;;) {
    media = state.media.filter(m => m.projectId === project.id);
    if (media.every(m => ['ready', 'failed'].includes(m.status)) || Date.now() > until) break;
    await new Promise(r => setTimeout(r, 2000));
    ({ state } = await call('/api/state'));
  }
  done({ projectId: project.id, projectName: project.name, folderId: folder.id, private: private_,
    media: { total: media.length, ready: media.filter(m => m.status === 'ready').length, failed: media.filter(m => m.status === 'failed').map(m => m.name) } });
}

const { state } = await call('/api/state');
const project = state.projects.find(p => p.id === args[0]);
if (!project) fail(`no project ${args[0]}`);
const timeline = state.timelines.find(t => t.projectId === project.id); // the master: build-timeline.mjs writes the first one
const prefix = prefixOf(timeline.id);

if (cmd === 'state') {
  const tracks = state.tracks.filter(t => t.timelineId === timeline.id).map(({ id, name, kind, number, gain, muted }) => ({ id, name, kind, number, gain, muted }));
  const clips = state.clips.filter(c => c.timelineId === timeline.id).map(({ id, trackId, mediaId, name, start, duration, sourceIn, disabled, properties, keyframes, effects }) =>
    ({ id, base: id.startsWith(prefix) ? id.slice(prefix.length) : null, trackId, mediaId, name, start, duration, sourceIn, disabled, properties, keyframes: keyframes ?? null, effects: (effects ?? []).length }));
  const media = state.media.filter(m => m.projectId === project.id).map(({ id, name, kind, status, duration }) => ({ id, name, kind, status, duration }));
  done({ project: { id: project.id, name: project.name }, timeline: { id: timeline.id, duration: timeline.duration }, tracks, clips, media });
}

if (cmd === 'move') {
  const [, base, by] = args;
  let moved;
  await patchState(call, s => {
    const clip = s.clips.find(c => c.id === prefix + base);
    if (!clip) throw new Error(`no clip ${base}`);
    moved = { ...clip, start: Math.max(0, clip.start + Number(by)) };
    return { clips: { upsert: [moved], remove: [] } };
  });
  done({ id: base, start: moved.start });
}
fail(`unknown command ${cmd}`);
