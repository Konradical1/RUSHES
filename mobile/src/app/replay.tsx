import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DailyReplay } from '@/components/replay/DailyReplay';
import { SymbolView } from '@/components/Symbol';
import { Button, Press, Text } from '@/components/ui';
import { dateLabel, forgetReplay, keptReplay, latestDay, loadReplay, type Replay } from '@/data/replay';
import { DEV_TOOLS, useStore } from '@/data/store';
import { replayDay } from '@/lib/contest';
import { space, useTheme } from '@/theme';

const close = () => router.canGoBack() ? router.back() : router.replace('/board');
const monthDay = (day: string) => dateLabel(day).replace(/, \d+$/, ''); // "Dec 17"

// A notification opens its own day; the Board's button (no day) the latest final board, whether you were on it or not.
export default function ReplayRoute() {
  const { day } = useLocalSearchParams<{ day?: string }>();
  const { me } = useStore();
  const pretend = DEV_TOOLS && !!me.devContest;
  const requested = replayDay(day) ?? latestDay(pretend);
  return <Load key={JSON.stringify([me.id, requested, pretend])} initial={requested} pretend={pretend} />;
}

function Load({ initial, pretend }: { initial: string; pretend: boolean }) {
  const { colors } = useTheme();
  const safe = useSafeAreaInsets();
  const { me } = useStore();
  const [day, setDay] = useState(initial);
  const [attempt, retry] = useState(0);
  const [state, set] = useState<Replay | 'loading' | 'pending' | 'error'>(() => keptReplay(initial, me.id, pretend) ?? 'loading');
  // What was kept shows at once and stays; the server is asked again behind it, for the next time.
  useEffect(() => {
    let active = true;
    const had = keptReplay(day, me.id, pretend);
    set(had ?? 'loading');
    loadReplay(day, me.id, me.username, pretend).then(
      data => { if (active && !had) set(data); },
      e => { if (active && !had) set(e?.message === 'pending' ? 'pending' : 'error'); },
    );
    return () => { active = false; };
  }, [day, me.id, me.username, pretend, attempt]);

  const refresh = () => { forgetReplay(day, me.id, pretend); retry(n => n + 1); };
  if (typeof state !== 'string' && state.shots.length) {
    return <DailyReplay key={state.day + attempt} replay={state} username={me.username} close={close} changeDay={setDay} retry={refresh} />;
  }
  const older = typeof state !== 'string' ? state.older : null;
  return (
    <View style={[s.wait, { backgroundColor: colors.bg, paddingTop: safe.top + space.s }]}>
      <Press style={s.close} onPress={close} accessibilityLabel="Close replay">
        <SymbolView name="xmark" size={19} weight="semibold" tintColor={colors.text} />
      </Press>
      <View style={s.body}>
        <Text variant="label" color="textMuted">{dateLabel(day).toUpperCase()}</Text>
        <Text variant="heading">Daily Replay</Text>
        {state === 'loading' ? <ActivityIndicator accessibilityLabel="Getting your results" color={colors.accentText} /> : (
          <>
            <Text style={s.center} color="textMuted">
              {state === 'pending' ? 'The board closes at 9 PM New York time.'
                : state === 'error' ? 'Couldn’t load your results. Check your connection and try again.'
                : `You had no photos on the ${monthDay(day)} board.`
                  + (older ? '' : ' Your first replay will be here when you finish a day with a ranked photo.')}
            </Text>
            {typeof state === 'string' && <Button title="Try again" onPress={refresh} />}
            {older && <Button title={`See your ${monthDay(older)} replay`} onPress={() => setDay(older)} />}
          </>
        )}
        <Button title="Go to board" variant="quiet" onPress={() => router.dismissTo('/board')} />
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  wait: { flex: 1, paddingHorizontal: space.side },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginLeft: -space.s },
  body: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: space.l, paddingBottom: space.xxl },
  center: { textAlign: 'center' },
});
