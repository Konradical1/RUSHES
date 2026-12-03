import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { ActionSheetIOS, Alert, ScrollView, StyleSheet, View } from 'react-native';

import { Grain } from '@/components/film';
import { ErrorLine, NameAndStreak, ReelsWall } from '@/components/friends/pieces';
import { Avatar, BigWords, Button, Text } from '@/components/ui';
import { useReels, useStore } from '@/data/store';
import { success } from '@/lib/feedback';
import { defaultChannel, space, useTheme } from '@/theme';

const REASONS = ['Bullying or harassment', 'Nudity or sexual content', 'Violence or threats', 'Hate', 'Spam or a fake account', 'Something else'];

export default function UserPage() {
  // Friends and search pass the name (and how you relate) along, so a stranger's page has them too.
  const { id, username, relation } = useLocalSearchParams<{ id: string; username?: string; relation?: string }>();
  const router = useRouter();
  const { colors } = useTheme();
  const { me, user, friends, requests, sent, loaded, error, sendRequest, acceptRequest, removeFriend, block, report } = useStore();
  const reels = useReels();
  const [asked, setAsked] = useState(relation === 'requested' || sent.includes(id));
  const u = user(id);
  const name = u?.username ?? username;

  if (!name) {
    return (
      <ScrollView contentInsetAdjustmentBehavior="automatic" style={{ backgroundColor: colors.bg }} contentContainerStyle={s.content}>
        <BigWords words={['nobody', 'here.']} variant="displayMedium" />
        <Text color="textMuted" style={s.wall}>this account is gone, or you can't see it.</Text>
      </ScrollView>
    );
  }

  const isMe = id === me.id;
  const isFriend = friends.some((f) => f.id === id);
  const asksYou = requests.some((r) => r.id === id);
  const theirs = reels.filter((r) => r.userId === id); // the server only sends what you may see
  const loading = !loaded && !error;

  const reportThem = () =>
    ActionSheetIOS.showActionSheetWithOptions({ title: `What's wrong with ${name}'s account?`, options: [...REASONS, 'Cancel'], cancelButtonIndex: REASONS.length }, (i) => {
      if (i === REASONS.length) return;
      report({ userId: id, reason: REASONS[i] });
      Alert.alert('Thanks for telling us', 'We look at every report within 24 hours. You can block them too, from the same menu.');
    });

  const more = () =>
    ActionSheetIOS.showActionSheetWithOptions(
      { title: name, options: [`Report ${name}`, `Block ${name}`, 'Cancel'], destructiveButtonIndex: 1, cancelButtonIndex: 2 },
      (i) => {
        if (i === 0) reportThem();
        else if (i === 1) {
          Alert.alert(`Block ${name}?`, "You won't see each other's reels or comments, and you won't be friends. You can unblock them in Profile.", [
            { text: 'Cancel', style: 'cancel' },
            {
              text: 'Block',
              style: 'destructive',
              onPress: () => {
                block(id);
                router.back();
              },
            },
          ]);
        }
      },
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
      <ScrollView contentInsetAdjustmentBehavior="automatic" style={{ backgroundColor: colors.bg }} contentContainerStyle={s.content}>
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
      </ScrollView>
      <Grain />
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
