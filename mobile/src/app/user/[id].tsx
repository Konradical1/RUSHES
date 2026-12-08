import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { Grain } from '@/components/film';
import { ErrorLine, NameAndStreak, ReelsWall } from '@/components/friends/pieces';
import { reportOrBlock } from '@/components/home/moderation';
import { PullMascot, usePull } from '@/components/Pull';
import { Avatar, BigWords, Button, Text } from '@/components/ui';
import { useReels, useStore } from '@/data/store';
import { success } from '@/lib/feedback';
import { defaultChannel, space, useTheme } from '@/theme';

export default function UserPage() {
  // Friends and search pass the name (and how you relate) along, so a stranger's page has them too.
  const { id, username, relation } = useLocalSearchParams<{ id: string; username?: string; relation?: string }>();
  const router = useRouter();
  const { colors } = useTheme();
  const { me, user, friends, requests, sent, loaded, error, sendRequest, acceptRequest, removeFriend, block, report, refresh, loadUser } =
    useStore();
  const reels = useReels();
  const [asked, setAsked] = useState(relation === 'requested' || sent.includes(id));
  const [looked, setLooked] = useState(false); // the server was asked for someone the app had not loaded
  const u = user(id);
  const name = u?.username ?? username;
  const pulling = usePull(() => Promise.all([refresh(), loadUser(id)]));

  // Someone met in search or suggestions, or opened from a link: their card, streak and all, once the app has loaded.
  const known = !!u;
  useEffect(() => {
    if (known || !loaded) return;
    loadUser(id).finally(() => setLooked(true));
  }, [id, loaded]);

  if (!name) {
    return (
      <ScrollView contentInsetAdjustmentBehavior="automatic" style={{ backgroundColor: colors.bg }} contentContainerStyle={s.content}>
        {!looked && !error ? (
          <Text color="textMuted" style={s.wall}>getting their page…</Text>
        ) : (
          <>
            <BigWords words={['nobody', 'here.']} variant="displayMedium" />
            <Text color="textMuted" style={s.wall}>this account is gone, or you can't see it.</Text>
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

  const more = () =>
    reportOrBlock(
      'user',
      name,
      () => {
        block(id);
        router.back();
      },
      (reason) => report({ userId: id, reason }),
    );

  const unfriend = () =>
    Alert.alert(`Remove ${name}?`, "You won't see each other's reels anymore.", [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => removeFriend(id) },
    ]);

  const action = isMe ? null : isFriend ? (
    <Button variant="quiet" title="Remove friend" onPress={unfriend} style={s.quiet} />
  ) : asksYou ? (
    <Button
      title={`Accept ${name}`}
      onPress={() => {
        success();
        acceptRequest(id);
      }}
    />
  ) : asked ? (
    <Text color="textMuted">friend request sent.</Text>
  ) : (
    <Button
      title="Add friend"
      onPress={() => {
        sendRequest(id);
        setAsked(true);
      }}
    />
  );

  return (
    // A fragment: the scroll view stays the screen's first child, and the grain lies over the whole screen.
    <>
      <Animated.ScrollView
        contentInsetAdjustmentBehavior="automatic"
        onScroll={pulling.onScroll}
        style={[{ backgroundColor: colors.bg }, pulling.held]}
        contentContainerStyle={s.content}
      >
        {!isMe && (
          <Stack.Toolbar placement="right">
            <Stack.Toolbar.Button icon="ellipsis" accessibilityLabel="Report or block" onPress={more} />
          </Stack.Toolbar>
        )}
        <View style={s.photo}>
          <Avatar user={{ id, username: name, color: u?.color ?? defaultChannel }} size={88} />
        </View>
        <NameAndStreak name={name} streak={u?.streak ?? 0} />
        <ErrorLine style={s.error} />
        {action && <View style={s.action}>{action}</View>}
        <View style={s.wall}>
          {theirs.length ? (
            <ReelsWall reels={theirs} />
          ) : (
            <Text color="textMuted">
              {loading ? 'getting their reels…' : isFriend || isMe ? 'no reels in the last two weeks.' : "you'll see their reels once you're friends."}
            </Text>
          )}
        </View>
      </Animated.ScrollView>
      <Grain />
      {/* Pull down to refresh: the logo, in the gap the pull opens under the header. */}
      <PullMascot {...pulling} top={0} />
    </>
  );
}

const s = StyleSheet.create({
  content: { paddingHorizontal: space.side, paddingBottom: space.xxl },
  photo: { marginTop: space.l },
  error: { marginTop: space.l },
  action: { marginTop: space.l, alignItems: 'flex-start' },
  quiet: { paddingHorizontal: 0 },
  wall: { marginTop: space.xl },
});
