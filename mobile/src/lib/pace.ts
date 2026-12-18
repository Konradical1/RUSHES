// How the making screen paces its steps. Pure, so `node --test` can check it.
//
// The phone knows the upload count exactly. After that the server says little: today it reports stage 'ingest' for
// the whole run and the rest (describe to render, then upload) in a burst at the very end. So the server's part is
// estimated: its five scenes share the expected time (less the upload at the end) evenly, and the estimate is the
// median of the last runs this phone watched, so it follows a server that gets slower or faster. What the server does
// report is a floor (a scene can be pulled forward by it) and a ceiling ('almost' waits for the upload stage, 'ready'
// for done). The scene on screen walks toward that one step at a time and never back, so a fast reel still shows every
// step, briefly, and a slow one holds on cutting until the truth moves on. A newer worker sets each stage as it starts;
// with `real` (rules.ts REAL_STAGE) such a stage is what the screen walks to, in place of the estimate.
import type { Job } from '@/data/types';

export type Scene = 'sending' | 'listening' | 'looking' | 'writing' | 'recording' | 'cutting' | 'almost' | 'ready' | 'failed';
/** The seven steps, in the server's real order (it listens before it looks). */
export const STEPS = ['sending', 'listening', 'looking', 'writing', 'recording', 'cutting', 'almost'] as const satisfies readonly Scene[];
/** The five the estimate spreads the server's time over. */
export const SERVER = ['listening', 'looking', 'writing', 'recording', 'cutting'] as const satisfies readonly Scene[];
const ORDER: readonly Scene[] = [...STEPS, 'ready'];

/** The least time a scene stays up before the next one, so each can be read. */
export const DWELL = 3000;
/** Shorter when the truth is two or more scenes ahead (a reported stage pulled it forward). */
export const CATCH_UP = 2000;
/** Once the reel is done, the scenes still to show share about this long, each between FLASH_MIN and FLASH_MAX. */
export const FINISH_MS = 5000;
export const FLASH_MIN = 700;
export const FLASH_MAX = 1200;
/** The server's part with no history yet, and the bounds on any estimate. */
export const EXPECT_MS = 120_000;
export const EXPECT_MIN = 30_000;
export const EXPECT_MAX = 300_000;
/** The worker's last stage (the upload 'almost' covers), left out of the five's shares so they come out even. A guess: today it takes about 3 s. */
export const ALMOST_MS = 3000;
/** The making screen's hand-off from Home's countdown (HANDOFF_PLAY in components/making/rig.ts). Sending's dwell starts after it. */
export const HANDOFF_MS = 2450;

/** The scene each worker stage proves has been reached. An unknown stage (a new engine step) proves nothing. */
export const STAGE_FLOOR: Record<string, Scene> = {
  download: 'listening', ingest: 'listening', describe: 'looking', story: 'writing', voice: 'recording',
  cut: 'cutting', render: 'cutting', upload: 'almost',
};
/**
 * The stages a worker that follows the engine's "@stage" lines reports as each one starts. Seeing one means the stage is
 * live, and then (`real`, lib/rules.ts REAL_STAGE) the screen shows it rather than an estimate. Ingest is not among
 * them: an older worker says ingest for its whole run, so while it does, the estimate still paces the screen.
 */
const LIVE = new Set(['describe', 'story', 'voice', 'cut', 'render']);

/**
 * What is on screen: the scene, since when, when 'running' was first seen (the estimate runs from there), when the five
 * server scenes' shares start (then too, or later if the screen was still on sending), and once the job is done the
 * time each remaining scene gets (fixed then, so the steps flash by evenly).
 */
export type Pace = { scene: Scene; since: number; runAt: number | null; from: number | null; flash: number | null };

const rank = (s: Scene) => ORDER.indexOf(s);
const later = (a: Scene, b: Scene) => (rank(a) >= rank(b) ? a : b);
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** Where the truth and the estimate say the display should be now; with `real`, a live stage alone says it. */
export function target(job: Job, runAt: number | null, from: number | null, now: number, expectMs: number, real = false): Scene {
  switch (job.status) {
    case 'failed':
    case 'canceled':
      return 'failed';
    case 'done':
      return 'ready';
    case 'uploading':
      return 'sending';
    case 'queued':
      return 'listening'; // waiting its turn: the estimate has not started
  }
  // A live stage is where the server is: a slow story holds the screen on writing, a quick one moves it on.
  if (real && LIVE.has(job.stage ?? '')) return STAGE_FLOOR[job.stage!];
  // Running: what is left of the estimate (less the upload at the end) is shared evenly by the five from when their
  // shares start, and the time since then picks one, never past 'cutting' on time alone.
  const begun = from ?? now;
  const slice = Math.max(1, ((runAt ?? begun) + expectMs - Math.min(ALMOST_MS, expectMs / 2) - begun) / SERVER.length);
  const timed = SERVER[Math.min(SERVER.length - 1, Math.floor(Math.max(0, now - begun) / slice))];
  return later(timed, STAGE_FLOOR[job.stage ?? ''] ?? 'listening');
}

/**
 * The next pace: one scene toward the target once the current one has had its dwell, never backward. Returns the
 * same object when nothing changed, so a caller can skip a render.
 */
export function advance(pace: Pace, job: Job, now: number, expectMs: number, real = false): Pace {
  const runAt = pace.runAt ?? (job.status === 'running' ? now : null);
  // A fast upload can leave the screen on sending (its dwell, the hand-off) after the run has begun: listening's share
  // starts when it shows, so it is not the one cut short.
  const from = pace.from ?? (runAt !== null && pace.scene !== 'sending' ? now : null);
  const goal = target(job, runAt, from, now, expectMs, real);
  // Counted from the scene on screen when done is first seen: it and every one after it, up to ready.
  const flash = pace.flash ?? (job.status === 'done' ? clamp(FINISH_MS / (rank('ready') - rank(pace.scene)), FLASH_MIN, FLASH_MAX) : null);
  let { scene, since } = pace;
  if (goal === 'failed' && scene !== 'failed') {
    scene = 'failed';
    since = now;
  } else if (scene !== 'failed' && rank(goal) > rank(scene)) {
    const dwell = flash ?? (rank(goal) - rank(scene) >= 2 ? CATCH_UP : DWELL);
    if (now - since >= dwell) {
      scene = ORDER[rank(scene) + 1];
      since = now;
    }
  }
  if (scene === pace.scene && runAt === pace.runAt && from === pace.from && flash === pace.flash) return pace;
  return { scene, since, runAt, from, flash };
}

/**
 * Where a screen that opens now begins: at the target, without replaying steps nobody watched. `fresh` only when the
 * make has only just started (still uploading, nothing sent), so the screen can play the hand-off; sending's dwell
 * then counts from the hand-off's end, so a fast upload still gets its full time on screen.
 */
export function start(job: Job, now: number, expectMs: number, real = false): { pace: Pace; fresh: boolean } {
  const runAt = job.status === 'running' ? now : null;
  const fresh = job.status === 'uploading' && job.sent === 0;
  return {
    pace: { scene: target(job, runAt, runAt, now, expectMs, real), since: fresh ? now + HANDOFF_MS : now, runAt, from: runAt, flash: null },
    fresh,
  };
}

/** How long the server's part is expected to take: the median of the last five runs, within bounds. A dev job's own wins. */
export function expect(history: readonly number[], job?: Job | null): number {
  if (job?.expectMs) return job.expectMs;
  const last = history.slice(-5).sort((a, b) => a - b);
  if (!last.length) return EXPECT_MS;
  const mid = Math.floor(last.length / 2);
  const median = last.length % 2 ? last[mid] : (last[mid - 1] + last[mid]) / 2;
  return clamp(median, EXPECT_MIN, EXPECT_MAX);
}

const WORDS: Record<Scene, string> = {
  sending: 'getting your clips ready.', listening: 'listening to what was said.', looking: 'looking at your day.',
  writing: 'writing the script.', recording: 'recording the voice.', cutting: 'putting it together.', almost: 'almost there.',
  ready: 'your reel is ready.', failed: "this reel couldn't be made.", // Try again is right under it
};

/** Queued this long, a reel is no longer said to be on its way soon. */
export const SLOW_QUEUE_MS = 180_000;

/** Waiting longer than it should: queued for SLOW_QUEUE_MS since `queuedAt`, or running past the longest estimate since `runAt`. */
export const slow = (job: Job, queuedAt: number | null, runAt: number | null, now: number) =>
  (job.status === 'queued' && queuedAt !== null && now - queuedAt >= SLOW_QUEUE_MS) ||
  (job.status === 'running' && runAt !== null && now - runAt >= EXPECT_MAX);

/**
 * The line for a scene, in the app's voice. Sending counts the real uploads once the job has its items (until then the
 * phone is getting them ready: a clip is exported to suit the reel, which takes a while for a long one); failed gives
 * the job's own reason.
 */
export function words(scene: Scene, job: Job | null): string {
  if (scene === 'sending' && job?.total) return `sending ${job.sent} of ${job.total}.`;
  if (scene === 'sending' && job?.ready) return `${job.ready.done} of ${job.ready.of} clips ready.`;
  if (scene === 'listening' && job?.status === 'queued') return 'waiting its turn.';
  if (scene === 'failed' && job?.error) return job.error;
  return WORDS[scene];
}

/**
 * Whether the app has to stay open for the clips to reach the server. iOS stops a clip's export when the app is left,
 * but once they are all ready (total set) its background session sends them without the app. Android's uploads run
 * in RUSHES's own process, which Android freezes or ends soon after it is left: there it is the whole upload.
 */
export const keepOpen = (job: Job | null, android = false) => job?.status === 'uploading' && (!job.total || android);

/**
 * The small line under it: keep the app open while it has to be (keepOpen), then that you can leave, as the server
 * goes on without the app. While the reel waits its turn, how many are ahead of it; once it has waited too long
 * (`late`, from slow()), only that it is taking longer. A reel made on the phone stops when the app leaves the
 * screen, all the way through.
 */
export function note(scene: Scene, job: Job | null, late = false, android = false): string {
  if (scene === 'ready' || scene === 'failed' || !job) return '';
  if (job.local) return 'Keep RUSHES open. Your phone is making it.';
  if (job.status === 'uploading') {
    if (!job.total) return 'long videos take a while. keep RUSHES open.';
    return keepOpen(job, android) ? 'keep RUSHES open. your clips are sending.' : 'you can leave. your clips keep sending.';
  }
  if (late) return 'taking longer than usual.';
  const ahead = job.position ?? 0; // poll() fills it only while queued
  return ahead > 0 ? `${ahead} ${ahead === 1 ? 'reel' : 'reels'} ahead of yours. you can leave the app.` : "won't take long. you can leave the app.";
}

/** What the phone left out of the reel and why, e.g. "2 left out: 1 didn't download from iCloud, 1 didn't fit."; '' when nothing was. */
export function leftOut(job: Job | null): string {
  const { cloud = 0, big = 0, failed = 0 } = job?.skipped ?? {};
  const why = [cloud && `${cloud} didn't download from iCloud`, big && `${big} didn't fit`, failed && `${failed} couldn't be read`].filter(Boolean);
  return why.length ? `${cloud + big + failed} left out: ${why.join(', ')}.` : '';
}

/** 1 to 7 for the steps; ready and failed report 7. */
export const stepOf = (scene: Scene) => Math.min(STEPS.length, rank(scene) + 1 || STEPS.length);
