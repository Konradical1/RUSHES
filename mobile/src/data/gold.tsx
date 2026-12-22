import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { File } from 'expo-file-system';
import { router } from 'expo-router';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Alert, AppState } from 'react-native';
import { call, supabase } from '@/lib/supabase';
import { success } from '@/lib/feedback';
import { useStore } from './store';

export const goldBuild =
  __DEV__ || Constants.expoConfig?.extra?.goldPreview === true || process.env.EXPO_PUBLIC_GOLD_PREVIEW === '1';
export type Player = {
  id: string;
  username: string;
  color: string;
  gold: boolean;
  today: number;
  week: number;
  month: number;
  days: number;
  shots: number;
  best: number;
};
export type CrewArt = { art: string; cover: string | null };
export type Listing = CrewArt & {
  id: string;
  name: string;
  players: number;
  /** Members who have a photo in today. */
  today: number;
  public: boolean;
  joined: boolean;
  removed: boolean;
};
export type Crew = CrewArt & {
  public: boolean;
  trophy: string;
  id: string;
  name: string;
  host: string;
  code: string | null;
  members: Player[];
  prompt: string | null;
  /** For its host: today and the six days after it. `auto`: nobody set that day, so one was picked. */
  week: { day: string; prompt: string; auto: boolean }[] | null;
  /** The host's Gold ran out more than a week ago: look, but nothing new. `ends`: when that will be, once it has run out. */
  asleep: boolean;
  ends: string | null;
  /** Your Fourth Shot today was turned down by the safety check. */
  refused: boolean;
  photos: { id: string; uid: string; hearts: number; liked: boolean }[];
  pastCups: { uid: string; score: number; day: string }[];
  wars: (CrewArt & {
    duration: number;
    round: number | null;
    finished: boolean;
    starts: string | null;
    lineup: string[];
    other: string;
    id: string;
    name: string;
    incoming: boolean;
    accepted: boolean;
    ours: number;
    theirs: number | null;
  })[];
};
type Membership = {
  day: string;
  paid: boolean;
  until: string | null;
  /** Bought in a store, and running. */
  plan: { product: string; store: string; renews: boolean; until: string } | null;
  badge: boolean;
  incognito: boolean;
  freeMotion: boolean;
  ticket: boolean;
  trial: boolean;
  crews: Crew[];
  rivals: Player[];
  self?: Player;
  weekScores: number[];
  ratings: { slot: number; stars: number; n: number }[];
  reports: { slot: number; count: number; average: number | null }[];
  motions: string[];
  challenges: { sender: string; target: string; username: string; slot: number; mine: number | null; theirs: number | null }[];
};
const empty: Membership = {
  day: '',
  paid: false,
  plan: null,
  badge: false,
  incognito: false,
  until: null,
  trial: false,
  ticket: false,
  freeMotion: false,
  weekScores: [],
  ratings: [],
  crews: [],
  rivals: [],
  reports: [],
  challenges: [],
  motions: [],
};
type ViewName = 'gold' | 'create' | 'join' | 'stats' | 'rivals' | 'identity' | 'ticket' | 'challenge' | 'motion' | 'offer';
type Gold = {
  data: Membership;
  enabled: boolean;
  loading: boolean;
  failed: boolean;
  paid: boolean;
  selected: string;
  selectCrew: (id: string) => void;
  reload: () => Promise<void>;
  open: (view?: ViewName, target?: string) => void;
  act: (op: string, args?: object) => Promise<boolean>;
  post: (uri: string, target: { crew: string } | { entry: string }) => Promise<boolean>;
};
const Context = createContext<Gold | null>(null);
export const useGold = () => useContext(Context)!;
const reasons: Record<string, string> = {
  day_closed: 'Today’s contest has closed. Choose a seven-day War to start tomorrow.',
  already_matched: 'This matchup already exists. Check Crew Wars.',
  match_closed: 'This challenge has already ended or changed.',
  slow_down: 'Too many code attempts. Try again in ten minutes.',
  code_required: 'Ask the host for a fresh invite code.',
  host_only: 'Only the host can do that.',
  bad_trophy: 'Choose a different trophy name.',
  war_limit: 'You can challenge eight Crews per day.',
  bad_art: 'Choose a new photo and try again.',
  no_crew: 'Check the Crew code with the host.',
  crew_full: 'This Crew already has 24 members.',
  crew_limit: 'You can host up to three Crews.',
  prompt_locked: 'Someone has already started today’s shot. You can still change the days ahead.',
  bad_prompt: 'Try different wording, between 3 and 100 characters.',
  bad_name: 'Try another name, between 2 and 30 characters.',
  gold_required: 'This needs an active Gold membership.',
  weekly_limit: 'You’ve used your free Motion Shot for this week.',
  ticket_used: 'Your next ticket arrives next month.',
  already_gold: 'Your friend already has Gold.',
  friend_required: 'Pick a current friend.',
  no_entry: 'The still has to be accepted first.',
  bad_size: 'Choose a smaller file.',
  daily_limit: 'You’ve reached today’s upload limit.',
  trial_used: 'This account has used its free days.',
  store_only: 'Choose a plan to get Gold.',
  bad_day: 'That day has passed. Pick another.',
  crew_asleep: 'This Crew is read-only until its host has Gold again.',
  no_consent: 'Turn on Photos to AI in Profile first. Every Crew photo gets a safety check.',
};
async function request(op: string, args: object) {
  const { data, error } = await supabase.rpc(['duel', 'accept', 'decline'].includes(op) ? 'crew_match_v1' : 'gold_action_v2', {
    op,
    args,
  });
  if (error) throw new Error(error.message);
  if (data?.error) throw new Error(data.error);
  return data as { crew?: string; file?: string };
}
export async function directory(term: string, skip_count: number, for_war?: string) {
  const { data, error } = await supabase.rpc('crew_search_v1', { term, skip_count, for_war: for_war ?? null });
  if (error) throw new Error(error.message);
  return data as Listing[];
}
async function upload(uri: string, id: string) {
  const file = new File(uri);
  const put = await call<{ url: string; headers: Record<string, string> }>('gold-media', { ids: [id], bytes: file.size });
  const result = await file.upload(put.url, { httpMethod: 'PUT', headers: put.headers, sessionType: 'foreground' });
  if (result.status < 200 || result.status > 299) throw new Error();
}
export async function uploadCover(uri: string) {
  const { file } = await request('stage_cover', {});
  if (!file) throw new Error();
  await upload(uri, file);
  return file;
}
/** Reports a Fourth Shot, a friend's Motion clip (its entry) or a Crew. It is gone for you at once. */
export async function reportGold(kind: 'photo' | 'motion' | 'crew', target: string, reason: string) {
  const { error } = await supabase.rpc('report_gold', { kind, target, reason });
  if (error) throw new Error(error.message);
}
// What these owe other people as a push is waiting on the server with the action itself; this only sends it off.
const TELLS = new Set(['challenge', 'duel', 'accept', 'publish']);
const tell = (op: string) => void (TELLS.has(op) && call('push/gold', {}).catch(() => {}));
export const mediaLinks = (ids: string[]) => call<Record<string, string>>('gold-media', { ids });
function explain(e: unknown) {
  const code = e instanceof Error ? e.message : '';
  Alert.alert('Couldn’t finish', reasons[code] ?? 'Check your connection and try again.');
}
export function GoldProvider({ children }: { children: ReactNode }) {
  const { me, session } = useStore();
  const uid = session && me.onboarded ? me.id : '';
  return (
    <MembershipProvider key={uid} uid={uid}>
      {children}
    </MembershipProvider>
  );
}
function MembershipProvider({ uid, children }: { uid: string; children: ReactNode }) {
  const enabled = !!uid && goldBuild;
  const [state, setState] = useState<Membership | null>(null);
  const [failed, setFailed] = useState(false);
  const [selected, setSelected] = useState('');
  const selectionKey = 'rushes:activeCrew:' + uid;
  useEffect(() => {
    if (!enabled) return;
    void AsyncStorage.getItem(selectionKey)
      .then((id) => {
        if (id) setSelected((current) => current || id);
      })
      .catch(() => {});
  }, [selectionKey, enabled]);
  const selectCrew = (id: string) => {
    setSelected(id);
    void AsyncStorage.setItem(selectionKey, id).catch(() => {});
  };
  const seq = useRef(0);
  const data = state ?? empty;
  const reload = useCallback(async () => {
    if (!enabled) return;
    const n = ++seq.current;
    try {
      const result = await supabase.rpc('gold_state_v2');
      if (result.error || !result.data) throw new Error();
      if (n !== seq.current) return;
      setState({ ...empty, ...result.data });
      setFailed(false);
    } catch {
      if (n === seq.current) setFailed(true);
    }
  }, [enabled]);
  useEffect(() => {
    if (!enabled) return;
    void reload();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void reload();
    });
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') void reload();
    }, 300000);
    return () => {
      seq.current++;
      sub.remove();
      clearInterval(timer);
    };
  }, [enabled, reload]);
  const act = async (op: string, args: object = {}) => {
    try {
      const result = await request(op, args);
      tell(op);
      if (result.crew) selectCrew(result.crew);
      await reload();
      success();
      return true;
    } catch (e) {
      explain(e);
      return false;
    }
  };
  const post: Gold['post'] = async (uri, target) => {
    try {
      const { file: id } = await request('prepare', target);
      if (!id) throw new Error();
      await upload(uri, id);
      await request('publish', { file: id });
      tell('publish');
      await reload();
      success();
      return true;
    } catch (e) {
      explain(e);
      return false;
    }
  };
  return (
    <Context.Provider
      value={{
        enabled,
        data,
        loading: enabled && !state && !failed,
        failed,
        paid: data.paid,
        reload,
        selected,
        selectCrew,
        act,
        post,
        open: (view = 'gold', target = '') => router.push({ pathname: '/gold', params: { view, target } }),
      }}
    >
      {children}
    </Context.Provider>
  );
}
