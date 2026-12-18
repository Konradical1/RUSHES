import { call, supabase } from '@/lib/supabase';
import { contestDay } from '@/lib/contest';
import { KINDS, type Slot } from './contest';
import * as dev from './contest-dev';
import { shotsOn } from './shots';

export type ReplayShot = {
  id: string; slot: Slot; prompt: string; score: number; rank: number; entrants: number;
  line: string | null; face: boolean; uri: string;
  note?: { title: string; body: string; x?: number; y?: number } | null;
};
export type Replay = {
  day: string; older?: string | null; newer?: string | null;
  rank: number; players: number; total: number; shots: ReplayShot[];
};

export const dateLabel = (day: string) => new Date(day + 'T12:00:00').toLocaleDateString('en-US', {
  month: 'short', day: 'numeric', year: 'numeric',
});

// Only the existing pretend contest uses this branch. Missing RPCs must never fabricate a result.
async function pretendDay(c: dev.Ctx): Promise<Replay | null> {
  const board = await dev.rpc('board', {}, c) as { is_me: boolean; rank: number; score: number }[];
  const me = board.find((r) => r.is_me);
  if (!me) return null;
  const entries = await dev.rpc('my_day', {}, c) as (ReplayShot & { entry_id: string })[];
  return {
    day: c.day, rank: me.rank, players: board.length, total: me.score,
    shots: entries.filter(e => e.rank).map(e => ({ ...e, id: e.entry_id, prompt: c.words[e.slot] })),
  };
}

export async function loadReplay(day: string | undefined, who: string, name: string, pretend: boolean) {
  const today = contestDay(Date.now());
  const ctx = { day: today, name, me: who, color: '', words: shotsOn(today).shots.map(s => s.words) };
  let result: Replay | null;
  if (pretend) {
    result = !day || day === today ? await pretendDay(ctx) : null;
  } else {
    const { data, error } = await supabase.rpc('daily_replay', { requested: day ?? null });
    if (error) throw error;
    if (data?.pending) throw new Error('pending');
    result = data;
  }
  if (!result?.shots.length) return null;
  const args = { entry_ids: result.shots.map(s => s.id) };
  const urls = pretend ? await dev.route('media/entry-urls', args, ctx) as Record<string, string>
    : await call<Record<string, string>>('media/entry-urls', args);
  const shots = result.shots.map(s => {
    if (!urls[s.id]) throw new Error('missing_photo');
    return { ...s, prompt: s.prompt || KINDS[s.slot], uri: urls[s.id] };
  });
  return { ...result, shots };
}
