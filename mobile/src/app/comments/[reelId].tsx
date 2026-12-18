import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, KeyboardAvoidingView, Pressable, StyleSheet, TextInput, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Poster } from '@/components/film';
import { reportOrBlock } from '@/components/home/moderation';
import { dayLabel, Problem, REEL_GONE } from '@/components/home/ReelPage';
import { showSheet } from '@/components/Sheet';
import { SymbolView } from '@/components/Symbol';
import { Avatar, BigWords, Press, Text } from '@/components/ui';
import { COMMENT_MAX, useReels, useStore } from '@/data/store';
import type { Comment } from '@/data/types';
import { tap } from '@/lib/feedback';
// The heading and the field stay put while the thread scrolls, so they stop growing and leave room for it.
import { defaultChannel, FIXED_MAX_SCALE, motion, radius, space, type, useTheme } from '@/theme';

/** "4m" for the row, "4 minutes ago" for VoiceOver. */
function ago(at: number): [string, string] {
  const m = Math.max(0, Math.floor((Date.now() - at) / 60_000));
  if (m < 1) return ['now', 'just now'];
  const [n, unit] = m < 60 ? [m, 'minute'] : m < 1440 ? [Math.floor(m / 60), 'hour'] : [Math.floor(m / 1440), 'day'];
  return [`${n}${unit[0]}`, `${n} ${unit}${n === 1 ? '' : 's'} ago`];
}

const flat = (t: string) => t.replace(/\s+/g, ' ').trim();

/**
 * "liked by a, b and 3 more", newest first. Names are undefined for likers the app has not loaded (friends of the
 * author you don't know): they're counted, not named.
 */
function likedBy(names: (string | undefined)[]): string {
  const shown = names.filter((n): n is string => !!n).slice(0, 2);
  const more = names.length - shown.length;
  if (!shown.length) return `liked by ${more} ${more === 1 ? 'person' : 'people'}`;
  const last = more ? `${more} more` : shown.pop();
  return `liked by ${shown.length ? `${shown.join(', ')} and ` : ''}${last}`;
}
if (__DEV__) {
  const cases: [(string | undefined)[], string][] = [
    [['a'], 'liked by a'],
    [['a', 'b'], 'liked by a and b'],
    [['a', undefined], 'liked by a and 1 more'],
    [['a', 'b', 'c', undefined], 'liked by a, b and 2 more'],
    [[undefined, undefined], 'liked by 2 people'],
  ];
  for (const [names, want] of cases) console.assert(likedBy(names) === want, `likedBy: ${likedBy(names)} != ${want}`);
}

/** Fewer characters left than this, and the field says how many. */
const WARN_AT = 40;

/**
 * The comments on one reel, in a native form sheet, each set big with who said it underneath. A new one shows at once
 * and goes again if the server turns it down. Every row has a "..." (and a long-press): Delete on your own comment and
 * on any comment on your own reel, Report and Block on someone else's. The name opens their page. Under the heading,
 * who liked the reel.
 */
export default function Comments() {
  const { reelId } = useLocalSearchParams<{ reelId: string }>();
  const router = useRouter();
  const { me, error, clearError, loaded, user, genre, addComment, deleteComment, block, report, refresh, likers, seeComments } = useStore();
  const reels = useReels(true); // opened from a muted friend's page too
  const [liked, setLiked] = useState<string[] | null>(null); // who liked it, newest first; null until (or unless) known
  const { colors, isDark } = useTheme();
  const { top, bottom } = useSafeAreaInsets();
  const [text, setText] = useState('');
  const list = useRef<FlatList<Comment>>(null);
  const sent = useRef(false); // the list has a new comment of yours to scroll to once it has been laid out
  const typing = useRef(false); // the field has the keyboard: the newest comments stay in view as the list shrinks
  const lastSent = useRef(''); // what was sent last, until the server keeps or refuses it
  const reel = reels.find((r) => r.id === reelId);

  // Comments come with everything else at launch and on return to the app; opening the thread asks again, so what
  // friends said since is here. A cold link is loading already.
  // Reading your own reel's comments clears the 'new' badge. ponytail: clears it for all your reels, per-reel if it matters
  const ownCount = reel?.userId === me.id ? reel.comments.length : -1;
  useEffect(() => {
    if (ownCount >= 0) seeComments();
  }, [ownCount]);
  useEffect(() => {
    if (loaded) refresh();
    let live = true;
    likers(reelId).then((ids) => live && setLiked(ids)); // a failure leaves the line out
    return () => {
      live = false;
    };
  }, [reelId]);

  // A comment the server turned down (the store has already taken it off the list) comes back into the field, so it
  // can be fixed instead of typed again.
  useEffect(() => {
    if (!error || !lastSent.current) return;
    const kept = reel?.comments.some((c) => c.userId === me.id && flat(c.text) === flat(lastSent.current));
    if (!kept) setText((t) => t || lastSent.current);
    lastSent.current = '';
  }, [error]);

  if (!reel) {
    if (!loaded && !error) {
      // A cold link: the reels are still on their way.
      return (
        <View style={[s.sheet, s.center, { backgroundColor: colors.bg }]}>
          <ActivityIndicator color={colors.textMuted} accessibilityLabel="Loading comments" />
        </View>
      );
    }
    return (
      <View style={[s.sheet, s.gone, { backgroundColor: colors.bg }]}>
        <BigWords words={['not', 'here.']} variant="displayMedium" />
        <Text color="textMuted">{REEL_GONE}</Text>
      </View>
    );
  }

  const mineReel = reel.userId === me.id;
  const whose = mineReel ? 'your' : `${user(reel.userId)?.username ?? 'someone'}'s`;
  const count = reel.comments.length;
  const dot = genre(reel.style).color;
  const canSend = text.trim().length > 0;
  const left = COMMENT_MAX - text.length;
  const send = () => {
    clearError(); // so a refusal of this one is a new error, even with the same words as the last
    if (!addComment(reel.id, text)) return;
    lastSent.current = text;
    sent.current = true;
    setText('');
  };
  const toEnd = () => list.current?.scrollToEnd({ animated: true });

  return (
    // The keyboard lifts the sheet to full height, so its top sits at the status bar; the offset says so and
    // takes back the home-indicator inset the composer already pads for.
    <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={top - bottom} style={[s.sheet, { backgroundColor: colors.bg }]}>
      {/* The reel, and how many have said something. */}
      <View style={s.head}>
        <Poster source={reel.posterUrl} tilt={-3} style={s.film} />
        <View style={s.grow}>
          <BigWords words={['comments.']} variant="displaySmall" dot={dot} />
          <Text variant="subhead" color="textMuted" numberOfLines={2} maxFontSizeMultiplier={FIXED_MAX_SCALE}>
            {count > 0 && `${count} on `}{whose} reel, {dayLabel(reel.day)}
          </Text>
          {!!liked?.length && (
            <Text variant="subhead" color="textMuted" numberOfLines={2} maxFontSizeMultiplier={FIXED_MAX_SCALE}>
              {likedBy(liked.map((u) => (u === me.id ? 'you' : user(u)?.username)))}
            </Text>
          )}
        </View>
      </View>
      {/* react-native-screens stretches a scroll view that is a direct child of a form sheet over the whole sheet,
          on top of the heading and the composer. A real wrapper view keeps the list in normal layout. */}
      <View style={s.grow} collapsable={false}>
        <FlatList
          ref={list}
          data={reel.comments}
          keyExtractor={(c) => c.key ?? c.id}
          style={s.grow}
          contentContainerStyle={s.list}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          onLayout={() => typing.current && toEnd()}
          onContentSizeChange={() => {
            if (!sent.current) return;
            sent.current = false;
            toEnd();
          }}
          ListEmptyComponent={
            <View style={s.empty}>
              <Text variant="title">no comments yet.</Text>
              <Text color="textMuted">{mineReel ? 'when your friends say something, it shows up here.' : 'say something about their day.'}</Text>
            </View>
          }
          renderItem={({ item }) => {
            const mine = item.userId === me.id;
            const who = user(item.userId);
            const name = who?.username ?? 'someone';
            const [short, long] = ago(item.at);
            const canDelete = mine || mineReel;
            const remove = () => deleteComment(reel.id, item.id);
            const open = () => {
              router.back(); // a page pushed from here would open under the sheet
              if (mine) router.navigate('/profile');
              else router.push({ pathname: '/user/[id]', params: { id: item.userId, ...(who && { username: who.username }) } });
            };
            const menu = () =>
              mine
                ? showSheet(
                    { options: ['Delete comment', 'Cancel'], destructiveButtonIndex: 0, cancelButtonIndex: 1 },
                    (i) => i === 0 && remove(),
                  )
                : reportOrBlock(
                    'comment',
                    name,
                    () => block(item.userId),
                    // No reelId: the store hides every id it is given, and the reel should stay.
                    (reason) => report({ userId: item.userId, commentId: item.id, reason }),
                    mineReel ? remove : undefined,
                  );
            const actions = [
              ...(canDelete ? [{ name: 'delete', label: 'Delete comment' }] : []),
              ...(mine ? [] : [{ name: 'moderate', label: 'Report or block' }]),
              { name: 'open', label: mine ? 'Open your profile' : `Open ${name}'s page` },
            ];
            return (
              // Only a comment you have just sent makes an entrance; the rest were already there.
              <Animated.View entering={mine && short === 'now' ? LANDS : undefined}>
                <Pressable
                  onLongPress={() => {
                    tap();
                    menu();
                  }}
                  accessible
                  accessibilityLabel={`${mine ? 'you' : name}, ${long}: ${item.text}`}
                  accessibilityActions={actions}
                  onAccessibilityAction={({ nativeEvent: { actionName } }) =>
                    actionName === 'delete' ? remove() : actionName === 'open' ? open() : menu()
                  }
                  style={({ pressed }) => [s.row, pressed && { backgroundColor: colors.surface }]}
                >
                  <Text variant="title" style={s.said}>{item.text}</Text>
                  <View style={s.by}>
                    <Press onPress={open} accessibilityLabel={mine ? 'Your profile' : `${name}'s page`} style={s.who}>
                      <Avatar user={{ id: item.userId, username: name, color: who?.color ?? defaultChannel }} size={24} />
                      <Text variant="subhead" style={s.name} numberOfLines={1}>
                        {mine ? 'you' : name}
                      </Text>
                    </Press>
                    <Text variant="caption" color="textMuted">
                      {short}
                    </Text>
                    <Press onPress={menu} accessibilityLabel="More" style={s.more}>
                      <SymbolView name="ellipsis" size={18} weight="semibold" tintColor={colors.textMuted} />
                    </Press>
                  </View>
                </Pressable>
              </Animated.View>
            );
          }}
        />
      </View>
      <Problem style={s.problem} />
      {left < WARN_AT && (
        <Text variant="caption" color="textMuted" style={s.left}>
          {left} left
        </Text>
      )}
      <View style={[s.composer, { borderTopColor: colors.line, paddingBottom: bottom + space.s }]}>
        <TextInput
          value={text}
          onChangeText={setText}
          onFocus={() => {
            typing.current = true;
            toEnd();
          }}
          onBlur={() => (typing.current = false)}
          placeholder="Add a comment"
          placeholderTextColor={colors.textMuted}
          maxLength={COMMENT_MAX}
          maxFontSizeMultiplier={FIXED_MAX_SCALE}
          multiline
          keyboardAppearance={isDark ? 'dark' : 'light'}
          selectionColor={colors.accent} // the caret is the dot, as in onboarding's name field
          accessibilityLabel="Add a comment"
          accessibilityHint={left < WARN_AT ? `${left} characters left` : undefined}
          style={[s.input, { color: colors.text, backgroundColor: colors.surface, borderColor: colors.line }]}
        />
        <Press onPress={send} disabled={!canSend} accessibilityLabel="Send comment" style={[s.send, { backgroundColor: colors.accent }]}>
          <SymbolView name="arrow.up" size={18} weight="bold" tintColor={colors.onAccent} />
        </Press>
      </View>
    </KeyboardAvoidingView>
  );
}

const LANDS = FadeInDown.springify().stiffness(motion.object.stiffness).damping(motion.object.damping).mass(motion.object.mass);

// The name and the "..." are 44 pt tall to touch; the negative margins keep the line under the comment as short as its text.
const TOUCH = { minHeight: 44, marginVertical: -space.m };

const s = StyleSheet.create({
  sheet: { flex: 1 },
  center: { alignItems: 'center', justifyContent: 'center' },
  gone: { paddingHorizontal: space.side, paddingTop: space.xl, gap: space.s },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.l, paddingHorizontal: space.side, paddingTop: space.xxl, paddingBottom: space.m },
  film: { width: 54 },
  grow: { flex: 1 },
  list: { paddingVertical: space.s },
  empty: { gap: space.s, paddingHorizontal: space.side, paddingTop: space.xl },
  row: { gap: space.s, paddingHorizontal: space.side, paddingVertical: space.m },
  said: { fontWeight: '700' },
  by: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  who: { ...TOUCH, flexDirection: 'row', alignItems: 'center', gap: space.s, flexShrink: 1 },
  name: { fontWeight: '600', flexShrink: 1 },
  more: { ...TOUCH, width: 44, marginLeft: 'auto', marginRight: -space.m, alignItems: 'center', justifyContent: 'center' },
  problem: { marginHorizontal: space.side, marginBottom: space.s },
  left: { alignSelf: 'flex-end', paddingHorizontal: space.side, paddingBottom: space.xs },
  composer: {
    flexDirection: 'row', alignItems: 'flex-end', gap: space.s,
    paddingLeft: space.side, paddingRight: space.m, paddingTop: space.s, borderTopWidth: StyleSheet.hairlineWidth,
  },
  input: {
    flex: 1, minHeight: 44, maxHeight: 132, borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.m, paddingTop: space.m, paddingBottom: space.m, fontSize: type.body.fontSize,
  },
  send: { width: 44, height: 44, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
});
