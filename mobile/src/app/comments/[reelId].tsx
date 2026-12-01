import { useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useRef, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Pressable, StyleSheet, TextInput, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Poster } from '@/components/film';
import { reportOrBlock } from '@/components/home/moderation';
import { premiereLabel, REEL_GONE } from '@/components/home/ReelPage';
import { BigWords, Press, Text } from '@/components/ui';
import { genre, ME_ID } from '@/data/mock';
import { COMMENT_MAX, useReels, useStore } from '@/data/store';
import type { Comment } from '@/data/types';
import { tap } from '@/lib/feedback';
// The heading and the field stay put while the thread scrolls, so they stop growing and leave room for it.
import { FIXED_MAX_SCALE, motion, radius, space, type, useTheme } from '@/theme';

/** "4m" for the row, "4 minutes ago" for VoiceOver. */
function ago(at: number): [string, string] {
  const m = Math.max(0, Math.floor((Date.now() - at) / 60_000));
  if (m < 1) return ['now', 'just now'];
  const [n, unit] = m < 60 ? [m, 'minute'] : m < 1440 ? [Math.floor(m / 60), 'hour'] : [Math.floor(m / 1440), 'day'];
  return [`${n}${unit[0]}`, `${n} ${unit}${n === 1 ? '' : 's'} ago`];
}

/**
 * The reviews of one reel, in a native form sheet: every comment is a critic's quote, set big, with who said it
 * underneath. Long-press someone else's for Report and Block.
 */
export default function Comments() {
  const { reelId } = useLocalSearchParams<{ reelId: string }>();
  const { user, addComment, block } = useStore();
  const reels = useReels();
  const { colors, isDark } = useTheme();
  const { top, bottom } = useSafeAreaInsets();
  const [text, setText] = useState('');
  const list = useRef<FlatList<Comment>>(null);
  const sent = useRef(false); // the list has a new quote of yours to scroll to once it has been laid out
  const reel = reels.find((r) => r.id === reelId);

  if (!reel) {
    return (
      <View style={[s.sheet, s.gone, { backgroundColor: colors.bg }]}>
        <BigWords words={['not', 'here.']} variant="displayMedium" />
        <Text color="textMuted">{REEL_GONE}</Text>
      </View>
    );
  }

  const whose = reel.userId === ME_ID ? 'your' : `${user(reel.userId)?.username ?? 'someone'}'s`;
  const count = reel.comments.length;
  const canSend = text.trim().length > 0;
  const send = () => {
    if (!addComment(reel.id, text)) return;
    sent.current = true;
    setText('');
  };

  return (
    // The keyboard lifts the sheet to full height, so its top sits at the status bar; the offset says so and
    // takes back the home-indicator inset the composer already pads for.
    <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={top - bottom} style={[s.sheet, { backgroundColor: colors.bg }]}>
      {/* The film under review, and how many have had their say. */}
      <View style={s.head}>
        <Poster source={reel.poster} tilt={-3} style={s.film} />
        <View style={s.grow}>
          <BigWords words={['the', 'critics.']} variant="displaySmall" dot={genre[reel.style].color} />
          <Text variant="subhead" color="textMuted" numberOfLines={2} maxFontSizeMultiplier={FIXED_MAX_SCALE}>
            {count > 0 && `${count} ${count === 1 ? 'review' : 'reviews'} of `}{whose} {genre[reel.style].name.toLowerCase()}, {premiereLabel(reel.premiere)}
          </Text>
        </View>
      </View>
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
          onContentSizeChange={() => {
            if (!sent.current) return;
            sent.current = false;
            list.current?.scrollToEnd({ animated: true });
          }}
          ListEmptyComponent={
            <View style={s.empty}>
              <BigWords words={['speechless.']} variant="displayMedium" dot={genre[reel.style].color} />
              <Text color="textMuted">nobody has reviewed this one yet. the first quote on the poster could be yours.</Text>
            </View>
          }
          renderItem={({ item }) => {
            const name = user(item.userId)?.username ?? 'someone';
            const [short, long] = ago(item.at);
            const mine = item.userId === ME_ID;
            const moderate = () => {
              tap();
              reportOrBlock('comment', name, () => block(item.userId));
            };
            return (
              // Only a quote you have just sent makes an entrance; the rest were already there.
              <Animated.View entering={mine && short === 'now' ? LANDS : undefined}>
                <Pressable
                  onLongPress={mine ? undefined : moderate}
                  accessible
                  accessibilityLabel={`${name}, ${long}: ${item.text}`}
                  accessibilityActions={mine ? undefined : [{ name: 'moderate', label: 'Report or block' }]}
                  onAccessibilityAction={moderate}
                  style={({ pressed }) => [s.row, pressed && !mine && { backgroundColor: colors.surface }]}
                >
                  <Text variant="title" style={s.quote}>“{item.text}”</Text>
                  <View style={s.by}>
                    <Text variant="subhead" style={s.name} numberOfLines={1}>
                      — {mine ? 'you' : name}
                    </Text>
                    <Text variant="caption" color="textMuted">
                      {short}
                    </Text>
                  </View>
                </Pressable>
              </Animated.View>
            );
          }}
        />
      </View>
      <View style={[s.composer, { borderTopColor: colors.line, paddingBottom: bottom + space.s }]}>
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder="Write a review"
          placeholderTextColor={colors.textMuted}
          maxLength={COMMENT_MAX}
          maxFontSizeMultiplier={FIXED_MAX_SCALE}
          multiline
          keyboardAppearance={isDark ? 'dark' : 'light'}
          selectionColor={colors.accent} // the caret is the dot, as in onboarding's name field
          accessibilityLabel="Write a review"
          style={[s.input, { color: colors.text, backgroundColor: colors.surface, borderColor: colors.line }]}
        />
        <Press onPress={send} disabled={!canSend} accessibilityLabel="Send review" style={[s.send, { backgroundColor: colors.accent }]}>
          <SymbolView name="arrow.up" size={18} weight="bold" tintColor={colors.onAccent} />
        </Press>
      </View>
    </KeyboardAvoidingView>
  );
}

const LANDS = FadeInDown.springify().stiffness(motion.object.stiffness).damping(motion.object.damping).mass(motion.object.mass);

const s = StyleSheet.create({
  sheet: { flex: 1 },
  gone: { paddingHorizontal: space.side, paddingTop: space.xl, gap: space.s },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.l, paddingHorizontal: space.side, paddingTop: space.xxl, paddingBottom: space.m },
  film: { width: 54 },
  grow: { flex: 1 },
  list: { paddingVertical: space.s },
  empty: { gap: space.s, paddingHorizontal: space.side, paddingTop: space.xl },
  row: { gap: space.s, paddingHorizontal: space.side, paddingVertical: space.m },
  quote: { fontWeight: '700' },
  by: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  name: { fontWeight: '600', flexShrink: 1 },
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
