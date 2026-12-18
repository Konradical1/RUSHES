import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useHeaderHeight } from 'expo-router/build/react-navigation/elements/index';
import { useEffect, useState } from 'react';
import { Alert, Modal, Platform, ScrollView, Share, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { Viewer, type Opened } from '@/components/board/Viewer';
import { Grain } from '@/components/film';
import { BestPhotos, BigPhoto, cancelRequest, ErrorLine, nudgeText, ProfileTop, ReelsWall, Status, TodayShots } from '@/components/friends/pieces';
import { reportOrBlock } from '@/components/home/moderation';
import { PullMascot, usePull } from '@/components/Pull';
import { Ringed } from '@/components/home/Shots';
import { showSheet } from '@/components/Sheet';
import { SymbolView } from '@/components/Symbol';
import { Button, Press, Text, Wave } from '@/components/ui';
import { KINDS, useBestShots, useContest, useDayShots } from '@/data/contest';
import { useReels, useStore } from '@/data/store';
import { success } from '@/lib/feedback';
import { countBits } from '@/lib/shots';
import { dark, space, useTheme } from '@/theme';

export default function UserPage() {
  // Friends and search pass the name (and how you relate) along, so a stranger's page has them too.
  const { id, username, relation } = useLocalSearchParams<{ id: string; username?: string; relation?: string }>();
  const router = useRouter();
  const { colors } = useTheme();
  const {
    me, user, friends, requests, sent, loaded, error, sendRequest, acceptRequest, ignoreRequest, removeFriend, muted, setMuted, block, report, refresh,
    loadUser, nudge,
  } = useStore();
  const reels = useReels(true); // a muted friend's reels still show here
  // The store's list once it is in (it changes the moment you tap, and back if the server refuses); search's word before.
  const asked = sent.includes(id) || (!loaded && relation === 'requested');
  const [looked, setLooked] = useState(false); // the server was asked for someone the app had not loaded
  const u = user(id);
  const name = u?.username ?? username;
  const pulling = usePull(() => Promise.all([refresh(), loadUser(id)]));
  // The header's room as padding, not iOS's automatic inset: the pull reads the offset, and that inset read as a page
  // already pulled down, so the logo sat at the top of the screen under the island. Android's header is not over the
  // page but above it: no room to keep there.
  const headerHeight = useHeaderHeight();
  const header = Platform.OS === 'ios' ? headerHeight : 0;
  const today = useDayShots(id); // their three today
  const { words } = useContest();
  const [opened, setOpened] = useState<Opened | null>(null); // one of today's three or a best photo, big
  const [nudged, setNudged] = useState(false);

  // Someone met in search or suggestions, or opened from a link: their card, streak and all, once the app has loaded.
  const known = !!u;
  useEffect(() => {
    if (known || !loaded) return;
    loadUser(id).finally(() => setLooked(true));
  }, [id, loaded]);

  const trophies = useBestShots(id); // above the early return: a hook after it crashed when the name arrived late
  if (!name) {
    return (
      <ScrollView contentInsetAdjustmentBehavior="automatic" style={{ backgroundColor: colors.bg }} contentContainerStyle={s.content}>
        {!looked && !error ? (
          <Text color="textMuted" style={s.wall}>Getting their page…</Text>
        ) : (
          <>
            <Text variant="hero" accessibilityRole="header" style={s.photo}>Nobody Here</Text>
            <Text color="textMuted" style={s.gone}>This account is gone, or you can't see it.</Text>
          </>
        )}
      </ScrollView>
    );
  }

  const isMe = id === me.id;
  const isFriend = friends.some((f) => f.id === id);
  const asksYou = requests.some((r) => r.id === id);
  const theirs = reels.filter((r) => r.userId === id); // the server only sends what you may see
  const loading = !loaded && !error;

  const reportBlock = () =>
    reportOrBlock(
      'user',
      name,
      () => {
        block(id);
        router.back();
      },
      (reason) => report({ userId: id, reason }),
    );

  const isMuted = muted.includes(id);
  const mute = () =>
    isMuted
      ? setMuted(id, false)
      : Alert.alert(`Mute ${name}?`, "Their reels won't show on Home. They won't know, and you can still see them here.", [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Mute', onPress: () => setMuted(id, true) },
        ]);
  // A friend's page also has Mute, ahead of the report sheet that reels and comments share.
  const more = () =>
    isFriend
      ? showSheet(
          { title: name, options: [isMuted ? `Unmute ${name}` : `Mute ${name}`, 'Report or block', 'Cancel'], cancelButtonIndex: 2 },
          (i) => (i === 0 ? mute() : i === 1 ? reportBlock() : undefined),
        )
      : reportBlock();

  // As on Friends: a push, or for one who gets no pushes the share sheet; un-nudged if that is closed without sending
  // (on iOS: Android's sheet always answers shared).
  const nudgeThem = async () => {
    setNudged(true);
    const sent = await nudge(id);
    if (sent === null) return setNudged(false);
    if (sent === 0 && (await Share.share({ message: nudgeText(name) }).catch(() => null))?.action !== Share.sharedAction) setNudged(false);
  };
  const canNudge = isFriend && !u?.house && countBits(u?.shotsToday ?? 0) < 3;

  const unfriend = () =>
    Alert.alert(`Remove ${name}?`, "You won't see each other's reels anymore.", [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => removeFriend(id) },
    ]);

  // A house player is run by RUSHES and never answers a friend request, so it gets none.
  const action = isMe || u?.house ? null : isFriend ? (
    <Button variant="quiet" title="Remove friend" onPress={unfriend} style={s.quiet} />
  ) : asksYou ? (
    <View style={s.row}>
      <Button
        title={`Accept ${name}`}
        onPress={() => {
          success();
          acceptRequest(id);
        }}
      />
      <Button variant="quiet" title="Ignore" accessibilityHint={`Turns down ${name}'s friend request`} onPress={() => ignoreRequest(id)} />
    </View>
  ) : asked ? (
    <Button
      variant="quiet"
      title="Requested"
      accessibilityHint="Asks to cancel your friend request"
      onPress={() => cancelRequest(name, () => removeFriend(id))}
      style={s.quiet}
    />
  ) : (
    <Button title="Add friend" onPress={() => sendRequest(id)} />
  );

  return (
    // A fragment: the scroll view stays the screen's first child, and the grain lies over the whole screen.
    <>
      <Animated.ScrollView
        contentInsetAdjustmentBehavior="never"
        onScroll={pulling.onScroll}
        refreshControl={pulling.refreshControl}
        style={[{ backgroundColor: colors.bg }, pulling.held]}
        contentContainerStyle={[s.content, { paddingTop: header }]}
      >
        {!isMe && (Platform.OS === 'ios' ? (
          <Stack.Toolbar placement="right">
            <Stack.Toolbar.Button icon="ellipsis" accessibilityLabel={isFriend ? 'More' : 'Report or block'} onPress={more} />
          </Stack.Toolbar>
        ) : (
          // Android's toolbar buttons take a picture, not a symbol name: our own button in the header instead.
          <Stack.Screen
            options={{
              headerRight: () => (
                <Press onPress={more} accessibilityLabel={isFriend ? 'More' : 'Report or block'} style={s.more}>
                  <SymbolView name="ellipsis" size={24} tintColor={colors.text} />
                </Press>
              ),
            }}
          />
        ))}
        <ProfileTop
          photo={
            <BigPhoto user={{ id, username: name, color: u?.color ?? dark.textMuted }}>
              <Ringed user={{ id, username: name, color: u?.color ?? dark.textMuted }} bits={u?.shotsToday ?? 0} size={72} />
            </BigPhoto>
          }
          user={id}
          name={name}
          streak={u?.streak ?? 0}
          points={u?.points ?? 0}
          house={!!u?.house}
          badges={u?.badges}
          trophies={trophies}
        />
        <ErrorLine style={s.error} />
        {!isMe && (
          <TodayShots
            shots={today}
            words={words}
            onOpen={(i, from) => {
              const x = today[i];
              if (typeof x === 'object') setOpened({ row: x.row, rows: [x.row], from, label: `${KINDS[i]}: ${words[i]}` });
            }}
          />
        )}
        {canNudge && (
          <View style={s.action}>
            {nudged ? (
              <Status label={`${name} was nudged`}>Nudged</Status>
            ) : (
              <Button variant="quiet" title={`Nudge ${name}`} accessibilityHint="Asks them to shoot today's three" onPress={nudgeThem} style={s.quiet} after={<Wave />} />
            )}
          </View>
        )}
        <BestPhotos
          trophies={trophies}
          mine={isMe}
          who={{ userId: id, username: name, color: u?.color ?? dark.textMuted, house: !!u?.house, badges: u?.badges }}
          onOpen={setOpened}
        />
        {action && <View style={s.action}>{action}</View>}
        <View style={s.wall}>
          {theirs.length ? (
            <ReelsWall reels={theirs} />
          ) : (
            <Text color="textMuted">
              {loading ? 'Getting their reels…'
                : u?.house ? 'House players enter every day, so the board is never empty. Their photos are made by AI. No reels.'
                : isFriend || isMe ? 'No reels in the last two weeks.' : "You'll see their reels once you're friends."}
            </Text>
          )}
        </View>
      </Animated.ScrollView>
      <Grain />
      {/* Pull down to refresh: the logo, in the gap the pull opens under the header. */}
      <PullMascot {...pulling} top={header} />
      {/* In a modal: over the page's own header, whose back and "…" would cover the viewer's. */}
      {opened && (
        <Modal visible transparent animationType="none" onRequestClose={() => setOpened(null)}>
          <Viewer opened={opened} onClosed={(changed) => { setOpened(null); if (changed) router.back(); }} />
        </Modal>
      )}
    </>
  );
}

const s = StyleSheet.create({
  content: { paddingHorizontal: space.side, paddingBottom: space.xxl },
  photo: { marginTop: space.l },
  error: { marginTop: space.l },
  action: { marginTop: space.l, alignItems: 'flex-start' },
  quiet: { paddingHorizontal: 0 },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.s },
  wall: { marginTop: space.xl },
  gone: { marginTop: space.s },
  more: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
});
