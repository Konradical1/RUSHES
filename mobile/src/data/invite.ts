// Your invite: the code friends join with, how many have, who invited you, and entering someone's code
// (20261213000000_invites.sql). Kept for the session, so the Friends tab and the invite page show the same thing.
import { useEffect, useSyncExternalStore } from 'react';

import { configured, supabase } from '@/lib/supabase';
import { useStore } from './store';

export type Invite = { code: string; invites: number; invitedBy: string | null; canRedeem: boolean };
type State = { who: string; invite: Invite | null; failed: boolean };

let state: State = { who: '', invite: null, failed: false };
const listeners = new Set<() => void>();
const set = (next: State) => {
  state = next;
  listeners.forEach((fn) => fn());
};

async function load(who: string) {
  if (!who || !configured) return;
  const { data, error } = await supabase.rpc('my_invite');
  if (state.who !== who) return;
  const r = data?.[0];
  if (r) return set({ who, invite: { code: r.code, invites: r.invites ?? 0, invitedBy: r.invited_by ?? null, canRedeem: !!r.can_redeem }, failed: false });
  // A dev build on a server without invites: a pretend one, so the page can be looked at.
  if (__DEV__ && error?.code === 'PGRST202') return set({ who, invite: { code: 'RUSH42', invites: 1, invitedBy: null, canRedeem: true }, failed: false });
  set({ ...state, failed: true });
}

const REFUSED: Record<string, string> = {
  bad_code: "That code or username isn't one we know. Check it and try again.",
  own_code: "That's you, or someone you invited.",
  too_late: 'A code can be entered in your first two weeks.',
  already_invited: 'You have already entered a code.',
};

export function useInvite() {
  const { me, refresh } = useStore();
  const s = useSyncExternalStore(
    (fn) => (listeners.add(fn), () => void listeners.delete(fn)),
    () => state,
  );
  useEffect(() => {
    if (state.who === me.id) return;
    set({ who: me.id, invite: null, failed: false });
    void load(me.id);
  }, [me.id]);
  return {
    invite: s.who === me.id ? s.invite : null,
    failed: s.failed,
    reload: () => load(me.id),
    /** Enters a friend's code. The inviter's name, or the words for why not. */
    redeem: async (code: string): Promise<{ ok: true; name: string } | { ok: false; words: string }> => {
      const { data, error } = await supabase.rpc('redeem_invite', { code });
      if (error) void load(me.id); // refused as too late or already entered: the field goes
      if (error) return { ok: false, words: Object.entries(REFUSED).find(([k]) => error.message.includes(k))?.[1] ?? "Couldn't check the code. Check your connection and try again." };
      await Promise.all([load(me.id), refresh()]); // the new friend is in the list at once
      return { ok: true, name: String(data ?? 'your friend') };
    },
  };
}
