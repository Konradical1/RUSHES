import Animated from 'react-native-reanimated';
import { PullMascot, usePull } from '@/components/Pull';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useCallback } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GhostRows } from '@/components/Ghost';
import { Button, Press, Text } from '@/components/ui';
import { Awards, CrewWars, Trophy } from '@/components/gold/CrewCompetition';
import { kit, pageTitles, visit, type CrewView } from '@/components/gold/CrewKit';
import { CrewList, Directory, EditCrew, Members } from '@/components/gold/CrewSetup';
import { CrewPhoto, Editor, FourthShot, Plan } from '@/components/gold/FourthShot';
import { ui } from '@/components/gold/Shared';
import { useGold } from '@/data/gold';
import { useStore } from '@/data/store';
import { fonts, space, useTheme } from '@/theme';

export default function CrewScreen() {
  const params = useLocalSearchParams<{ view: CrewView; id: string; photo: string }>();
  const view = Object.hasOwn(pageTitles, params.view) ? params.view : 'list';
  const { me } = useStore();
  const { data, paid, open, enabled, loading, failed, reload, selected } = useGold();
  const { colors } = useTheme();
  const safe = useSafeAreaInsets();
  const pulling = usePull(reload);
  const crew = data.crews.find((c) => c.id === (params.id || selected)) ?? (!params.id ? data.crews[0] : undefined);
  const host = crew?.host === me.id;
  const ownerOnly = ['settings', 'plan', 'editor', 'opponent'].includes(view);
  const back = () => (router.canGoBack() ? router.back() : router.replace('/board'));
  useFocusEffect(
    useCallback(() => {
      if (view !== 'wars' && view !== 'members' && view !== 'fourth') return;
      void reload();
      const timer = setInterval(() => void reload(), 30000);
      return () => clearInterval(timer);
    }, [view, reload]),
  );
  const body = () => {
    if (!enabled) return <Button title="Back to RUSHES" onPress={back} />;
    if (loading) return <GhostRows label="Loading Crew" />;
    if (view === 'list') return <CrewList active={crew ?? data.crews[0]} />;
    if (view === 'search') return <Directory />;
    if (!crew) return <Text>This Crew is no longer available.</Text>;
    if (ownerOnly && !host) return <Text>Only this Crew’s host can make changes.</Text>;
    if (ownerOnly && !paid) return <Button title="Unlock with Gold" onPress={() => open('offer')} />;
    switch (view) {
      case 'settings':
        return <EditCrew crew={crew} />;
      case 'members':
        return <Members crew={crew} />;
      case 'wars':
        return <CrewWars crew={crew} />;
      case 'opponent':
        return <Directory opponent={crew} />;
      case 'trophy':
        return <Trophy crew={crew} />;
      case 'awards':
        return <Awards crew={crew} />;
      case 'fourth':
        return <FourthShot crew={crew} />;
      case 'editor':
        return <Editor key={params.photo} crew={crew} day={params.photo} />;
      case 'plan':
        return <Plan crew={crew} />;
      case 'photo':
        return <CrewPhoto crew={crew} id={params.photo} />;
    }
  };
  const search = view === 'list' && !!crew;
  const edit = view === 'fourth' && host;
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: safe.top }}>
      <View style={[ui.row, kit.header]}>
        <Press
          style={[ui.hit, { backgroundColor: colors.fill, borderWidth: 1, borderColor: colors.line }]}
          accessibilityLabel="Back"
          onPress={back}
        >
          <SymbolView name="chevron.left" weight="semibold" size={21} tintColor={colors.text} />
        </Press>
        <Text
          variant="button"
          numberOfLines={1}
          style={{ fontFamily: fonts.title, fontSize: 18, textAlign: 'center', flex: 1 }}
        >
          {(view === 'wars' || view === 'awards') && crew ? crew.name : pageTitles[view]}
        </Text>
        {edit || search ? (
          <Press
            style={ui.hit}
            accessibilityLabel={edit ? 'Plan the week' : 'Find a Crew'}
            onPress={() => (edit ? visit('plan', crew?.id) : visit('search'))}
          >
            <SymbolView name={edit ? 'calendar' : 'magnifyingglass'} weight="semibold" size={21} tintColor={colors.text} />
          </Press>
        ) : (
          <View style={ui.hit} />
        )}
      </View>
      <View style={{ flex: 1, overflow: 'hidden' }}>
      <Animated.ScrollView alwaysBounceVertical scrollEventThrottle={16} onScroll={pulling.onScroll} style={[{ flex: 1 }, pulling.held]}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ padding: space.side, paddingBottom: safe.bottom + 28, gap: 18 }}
      >
        {failed && <Button title="Couldn’t refresh. Retry" variant="grey" onPress={reload} />}
        {body()}
      </Animated.ScrollView>
      <PullMascot {...pulling} top={0} />
      </View>
    </View>
  );
}
