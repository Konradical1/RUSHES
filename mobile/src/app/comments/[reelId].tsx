import { useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useRef, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { reportOrBlock } from '@/components/home/moderation';
import { REEL_GONE } from '@/components/home/ReelPage';
import { Avatar, BigWords, Text } from '@/components/ui';
import { ME_ID } from '@/data/mock';
import { COMMENT_MAX, useStore } from '@/data/store';
import type { Comment } from '@/data/types';
import { tap } from '@/lib/feedback';
// The heading and the field stay put while the thread scrolls, so they stop growing and leave room for it.
import { FIXED_MAX_SCALE, radius, space, type, useTheme } from '@/theme';

/** "4m" for the row, "4 minutes ago" for VoiceOver. */
function ago(at: number): [string, string] {
  const m = Math.max(0, Math.floor((Date.now() - at) / 60_000));
  if (m < 1) return ['now', 'just now'];
  const [n, unit] = m < 60 ? [m, 'minute'] : m < 1440 ? [Math.floor(m / 60), 'hour'] : [Math.floor(m / 1440), 'day'];
  return [`${n}${unit[0]}`, `${n} ${unit}${n === 1 ? '' : 's'} ago`];
}

/** The thread for one reel, in a native form sheet. Long-press someone else's comment for Report and Block. */
export default function Comments() {
  const { reelId } = useLocalSearchParams<{ reelId: string }>();
  const { reels, user, addComment, block } = useStore();
  const { colors, isDark } = useTheme();
  const { top, bottom } = useSafeAreaInsets();
  const [text, setText] = useState('');
  const list = useRef<FlatList<Comment>>(null);
  const reel = reels.find((r) => r.id === reelId);

  if (!reel) {
    return (
      <View style={[s.sheet, s.gone, { backgroundColor: colors.bg }]}>
        <BigWords words={['not', 'here.']} variant="displayMedium" />
        <Text color="textMuted">{REEL_GONE}</Text>
      </View>
    );
  }

  const canSend = text.trim().length > 0;
  const send = () => {
    if (!addComment(reel.id, text)) return;
    tap();
    setText('');
    setTimeout(() => list.current?.scrollToEnd({ animated: true }), 50);
  };
  const count = reel.comments.length;

  return (
    // The keyboard lifts the sheet to full height, so its top sits at the status bar; the offset says so and
    // takes back the home-indicator inset the composer already pads for.
    <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={top - bottom} style={[s.sheet, { backgroundColor: colors.bg }]}>
      <Text variant="subhead" style={s.heading} accessibilityRole="header" maxFontSizeMultiplier={FIXED_MAX_SCALE}>
        {count === 0 ? 'Comments' : `${count} ${count === 1 ? 'comment' : 'comments'}`}
      </Text>
      {/* react-native-screens stretches a scroll view that is a direct child of a form sheet over the whole sheet,
          on top of the heading and the composer. A real wrapper view keeps the list in normal layout. */}
      <View style={s.grow} collapsable={false}>
      <FlatList
        ref={list}
        data={reel.comments}
        keyExtractor={(c) => c.id}
        style={s.grow}
        contentContainerStyle={s.list}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={
          <Text color="textMuted" style={s.empty}>
            no comments yet. say something.
          </Text>
        }
        renderItem={({ item }) => {
          const author = user(item.userId);
          const name = author?.username ?? 'someone';
          const [short, long] = ago(item.at);
          const mine = item.userId === ME_ID;
          const moderate = () => {
            tap();
            reportOrBlock('comment', name, () => block(item.userId));
          };
          return (
            <Pressable
              onLongPress={mine ? undefined : moderate}
              accessible
              accessibilityLabel={`${name}, ${long}: ${item.text}`}
              accessibilityActions={mine ? undefined : [{ name: 'moderate', label: 'Report or block' }]}
              onAccessibilityAction={moderate}
              style={({ pressed }) => [s.row, pressed && !mine && { backgroundColor: colors.surface }]}
            >
              {author && <Avatar user={author} size={36} />}
              <View style={s.grow}>
                <View style={s.meta}>
                  <Text variant="subhead" style={s.name} numberOfLines={1}>
                    {name}
                  </Text>
                  <Text variant="caption" color="textMuted">
                    {short}
                  </Text>
                </View>
                <Text>{item.text}</Text>
              </View>
            </Pressable>
          );
        }}
      />
      </View>
      <View style={[s.composer, { borderTopColor: colors.line, paddingBottom: bottom + space.s }]}>
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder="Add a comment"
          placeholderTextColor={colors.textMuted}
          maxLength={COMMENT_MAX}
          maxFontSizeMultiplier={FIXED_MAX_SCALE}
          multiline
          keyboardAppearance={isDark ? 'dark' : 'light'}
          accessibilityLabel="Add a comment"
          style={[s.input, { color: colors.text, backgroundColor: colors.surface, borderColor: colors.line }]}
        />
        <Pressable
          onPress={send}
          disabled={!canSend}
          accessibilityRole="button"
          accessibilityLabel="Send"
          accessibilityState={{ disabled: !canSend }}
          style={({ pressed }) => [s.send, (pressed || !canSend) && s.dim]}
        >
          <SymbolView name="arrow.up.circle.fill" size={34} tintColor={colors.text} />
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  sheet: { flex: 1 },
  gone: { paddingHorizontal: space.side, paddingTop: space.xl, gap: space.s },
  heading: { fontWeight: '600', textAlign: 'center', paddingTop: space.xl, paddingBottom: space.s },
  grow: { flex: 1 },
  list: { paddingVertical: space.s },
  empty: { textAlign: 'center', marginTop: space.xxl, paddingHorizontal: space.side },
  row: { flexDirection: 'row', gap: space.m, paddingHorizontal: space.side, paddingVertical: space.m },
  meta: { flexDirection: 'row', alignItems: 'baseline', gap: space.s, marginBottom: 2 },
  name: { fontWeight: '600', flexShrink: 1 },
  composer: {
    flexDirection: 'row', alignItems: 'flex-end', gap: space.s,
    paddingLeft: space.side, paddingRight: space.m, paddingTop: space.s, borderTopWidth: StyleSheet.hairlineWidth,
  },
  input: {
    flex: 1, minHeight: 44, maxHeight: 132, borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.m, paddingTop: space.m, paddingBottom: space.m, fontSize: type.body.fontSize,
  },
  send: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  dim: { opacity: 0.35 },
});
