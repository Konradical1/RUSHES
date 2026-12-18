import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { DailyReplay } from '@/components/replay/DailyReplay';
import { Button, Text } from '@/components/ui';
import { dateLabel, loadReplay, type Replay } from '@/data/replay';
import { DEV_TOOLS, useStore } from '@/data/store';
import { replayDay } from '@/lib/contest';
import { space, useTheme } from '@/theme';

const close = () => router.canGoBack() ? router.back() : router.replace('/board');

export default function ReplayRoute() {
  const { day } = useLocalSearchParams<{ day?: string }>();
  const { me } = useStore();
  const requested = replayDay(day);
  return <Load key={JSON.stringify([me.id, requested, me.devContest])} initial={requested} />;
}

function Load({ initial }: { initial?: string }) {
  const { colors } = useTheme();
  const { me } = useStore();
  const [day, setDay] = useState(initial);
  const [attempt, retry] = useState(0);
  const [state, set] = useState<Replay | 'loading' | 'empty' | 'pending' | 'error'>('loading');
  const pretend = DEV_TOOLS && !!me.devContest;
  useEffect(() => {
    let active = true;
    set('loading');
    loadReplay(day, me.id, me.username, pretend).then(
      data => { if (active) set(data ?? 'empty'); },
      e => { if (active) set(e?.message === 'pending' ? 'pending' : 'error'); },
    );
    return () => { active = false; };
  }, [day, me.id, me.username, pretend, attempt]);

  const refresh = () => retry(n => n + 1);
  if (typeof state !== 'string') {
    return <DailyReplay key={state.day + attempt} replay={state} username={me.username} close={close} changeDay={setDay} retry={refresh} />;
  }
  return (
    <View style={[s.wait, { backgroundColor: colors.bg }]}>
      <Text variant="heading">Daily Replay</Text>
      {state === 'loading' ? <ActivityIndicator accessibilityLabel="Loading results" color={colors.accentText} /> : (
        <>
          <Text style={s.center} color="textMuted">
            {state === 'pending' ? 'The board closes at 9 PM New York time.'
              : state === 'error' ? 'Couldn’t load your results. Check your connection and try again.'
              : day ? `No ranked shots for ${dateLabel(day)}.`
              : 'Your first replay will be here when you finish a day with a ranked photo. The board closes at 9 PM New York time.'}
          </Text>
          {state !== 'empty' && <Button title="Try again" onPress={refresh} />}
          {day && <Button title="Latest replay" variant="grey" onPress={() => setDay(undefined)} />}
        </>
      )}
      <Button title="Go to board" variant="quiet" onPress={() => router.dismissTo('/board')} />
    </View>
  );
}

const s = StyleSheet.create({
  wait: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: space.xl, gap: space.l },
  center: { textAlign: 'center' },
});
