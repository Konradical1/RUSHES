import { router, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, DeviceEventEmitter, KeyboardAvoidingView, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Poster } from '@/components/film';
import { dayLabel, REEL_GONE, SEEK, TESTER } from '@/components/home/ReelPage';
import { BigWords, Button, Press, Text } from '@/components/ui';
import { useReels, useStore } from '@/data/store';
import { success } from '@/lib/feedback';
import { supabase } from '@/lib/supabase';
import { FIXED_MAX_SCALE, radius, space, type, useTheme } from '@/theme';

/** The "how was it?" chips: ids are stored (feedback.chips), words are shown. */
const CHIPS = [
  ['too_fast', 'too fast'], ['too_slow', 'too slow'], ['wrong_clips', 'wrong clips'], ['missed_best', 'missed the best part'],
  ['cringe_words', 'words were cringe'], ['music_off', 'music off'], ['voice_off', 'voice off'], ['loved_it', 'loved it'],
] as const;
const chipWord = (id: string) => CHIPS.find(([c]) => c === id)?.[1] ?? id;
const TEXT_MAX = 2000; // feedback.text's check

type Note = { id: string; at: number; text: string };
type Problem = { text: string; retry: () => void }; // a failure, and the tap that tries it again
type Card = { rating: number; chips: string[]; text: string };

/** 12.4 -> "0:12" */
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
/** A write's error, or the throw, or null. Nothing here throws past it. */
const refused = (write: PromiseLike<{ error: unknown }>) => Promise.resolve(write).then((r) => r.error, (e: unknown) => e ?? 'failed');

/**
 * Your own reel's feedback, private to you and RUSHES, in a form sheet over the reel: the "how was it?" card (or its
 * answer, to edit), whether you shared the day's clips, and the notes pinned to moments, oldest second first (tap one
 * to go there, the bin to delete it). Params: ask=1 when it came up by itself after a full watch; at=<seconds>
 * when Add a note (the reel's "…" sheet) opened it, which adds a note at that second. Nothing typed is lost to a failed
 * send. Reached only from beta-tester tools (ReelPage TESTER).
 */
export default function Notes() {
  const params = useLocalSearchParams<{ reelId: string; ask?: string; at?: string }>();
  const { reelId } = params;
  const ask = params.ask === '1';
  const at = params.at === undefined ? null : Math.max(0, Number(params.at) || 0);
  const { me, loaded, error, genre } = useStore();
  const reels = useReels();
  const { colors, isDark } = useTheme();
  const { top, bottom } = useSafeAreaInsets();
  const reel = reels.find((r) => r.id === reelId);

  const [card, setCard] = useState<Card | null>(null); // the saved answer
  const [editing, setEditing] = useState(false);
  const [rating, setRating] = useState(0);
  const [chips, setChips] = useState<string[]>([]);
  const [text, setText] = useState('');
  const [cardFailed, setCardFailed] = useState(false);
  const [notes, setNotes] = useState<Note[] | null>(null); // null until loaded
  const [kept, setKept] = useState<string[]>([]); // this reel's jobs that keep the day's clips
  const [problem, setProblem] = useState<Problem | null>(null);
  const [draft, setDraft] = useState('');
  const [noteFailed, setNoteFailed] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setProblem(null);
    const [fb, jobs] = await Promise.all([
      Promise.resolve(supabase.from('feedback').select('id, at_s, rating, chips, text').eq('reel_id', reelId)).catch((e: unknown) => ({ data: null, error: e })),
      Promise.resolve(supabase.from('jobs').select('id').eq('reel_id', reelId).eq('keep', true)).catch((e: unknown) => ({ data: null, error: e })),
    ]);
    setKept(jobs.error || !jobs.data ? [] : jobs.data.map((j: { id: string }) => j.id));
    if (fb.error || !fb.data) return setProblem({ text: "couldn't load your notes. tap to try again.", retry: load });
    type Row = { id: string; at_s: number | string | null; rating: number | null; chips: string[] | null; text: string | null };
    const rows = fb.data as Row[];
    const answer = rows.find((r) => r.at_s === null);
    if (answer?.rating) {
      const saved = { rating: answer.rating, chips: answer.chips ?? [], text: answer.text ?? '' };
      setCard(saved);
      setRating(saved.rating);
      setChips(saved.chips);
      setText(saved.text);
    }
    setNotes(rows.filter((r) => r.at_s !== null).map((r) => ({ id: r.id, at: Number(r.at_s), text: r.text ?? '' })).sort((a, b) => a.at - b.at));
  };
  useEffect(() => {
    load();
  }, [reelId]);

  if (!reel || reel.userId !== me.id) {
    // A cold link: the reels are still on their way.
    if (!loaded && !error) return <View style={[s.sheet, s.center, { backgroundColor: colors.bg }]}><ActivityIndicator /></View>;
    return (
      <View style={[s.sheet, s.gone, { backgroundColor: colors.bg }]}>
        <BigWords words={['not', 'here.']} variant="displayMedium" />
        <Text color="textMuted">{REEL_GONE}</Text>
      </View>
    );
  }

  const sendCard = async () => {
    setCardFailed(false);
    const answer = { rating, chips, text: text.trim() };
    const no = await refused(supabase.rpc('save_card', { reel: reel.id, rating, chips, text: answer.text || null }));
    if (no) return setCardFailed(true);
    success();
    setCard(answer);
    setEditing(false);
    if (ask) router.back();
  };
  const sendNote = async () => {
    const clean = draft.trim();
    if (!clean || at === null || saving) return;
    setSaving(true);
    setNoteFailed(false);
    const no = await refused(supabase.from('feedback').insert({ reel_id: reel.id, at_s: at, text: clean }));
    setSaving(false);
    if (no) return setNoteFailed(true);
    success();
    setDraft('');
    router.back(); // back to the reel, which plays on from the note
  };
  const seek = (n: Note) => {
    DeviceEventEmitter.emit(SEEK, { reelId: reel.id, at: n.at });
    router.back();
  };
  const remove = async (n: Note) => {
    setNotes((ns) => ns && ns.filter((x) => x.id !== n.id));
    const no = await refused(supabase.from('feedback').delete().eq('id', n.id));
    if (!no) return;
    setNotes((ns) => ns && [...ns, n].sort((a, b) => a.at - b.at));
    setProblem({ text: "couldn't delete that note. tap to try again.", retry: () => remove(n) });
  };
  const confirmRemove = (n: Note) =>
    Alert.alert('Delete this note?', undefined, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => remove(n) },
    ]);
  const stop = async () => {
    const nos = await Promise.all(kept.map((job) => refused(supabase.rpc('set_keep', { job, on: false }))));
    if (nos.some(Boolean)) setProblem({ text: "couldn't stop sharing. tap to try again.", retry: stop });
    else setKept([]);
  };
  const stopSharing = () =>
    Alert.alert("Stop sharing this day's clips?", "They're deleted from RUSHES. Your reel stays.", [
      { text: 'Keep sharing', style: 'cancel' },
      { text: 'Stop sharing', style: 'destructive', onPress: stop },
    ]);
  // Edit, then Cancel: the form goes back to the saved answer.
  const putBack = (saved: Card) => {
    setEditing(false);
    setRating(saved.rating);
    setChips(saved.chips);
    setText(saved.text);
  };
  // The card's form: asked for and not answered yet, being edited, or not answered yet on the plain notes list (not
  // when writing a note). Asked for again after an answer, it shows that answer, with Edit.
  const form = (ask && !card) || editing || (!card && at === null);
  const flip = (id: string) => setChips((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
  const field = [s.input, { color: colors.text, backgroundColor: colors.surface, borderColor: colors.line }];

  return (
    // As in comments: the keyboard lifts the sheet to full height, so its top sits at the status bar.
    <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={top - bottom} style={[s.sheet, { backgroundColor: colors.bg }]}>
      <View style={s.head}>
        <Poster source={reel.posterUrl} tilt={-3} style={s.film} />
        <View style={s.grow}>
          <BigWords words={ask ? ['how', 'was', 'it?'] : ['notes.']} variant="displaySmall" dot={genre(reel.style).color} />
          <Text variant="subhead" color="textMuted" numberOfLines={2} maxFontSizeMultiplier={FIXED_MAX_SCALE}>
            your reel, {dayLabel(reel.day)}. only you and RUSHES see this.
          </Text>
        </View>
      </View>
      {/* A real wrapper view: react-native-screens stretches a scroll view that is a sheet's direct child over all of it. */}
      <View style={s.grow} collapsable={false}>
        <ScrollView style={s.grow} contentContainerStyle={s.body} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
          {notes === null && !problem ? (
            // Until the notes and the saved answer are in, so the card doesn't change under the finger.
            <ActivityIndicator style={s.section} />
          ) : !form && !card ? (
            // Opened by the flag to write a note: the card waits behind one line.
            <View style={[s.section, s.shared]}>
              <Text variant="subhead" style={[s.label, s.grow]}>how was it?</Text>
              <Button variant="quiet" title="Rate it" onPress={() => setEditing(true)} />
            </View>
          ) : !form && card ? (
            <View style={s.section}>
              <Text variant="subhead" style={s.label}>how was it?</Text>
              <Text variant="title" style={s.bold}>{card.rating} of 5</Text>
              {card.chips.length > 0 && <Text color="textMuted">{card.chips.map(chipWord).join(', ')}</Text>}
              {!!card.text && <Text>{card.text}</Text>}
              <Button variant="quiet" title="Edit" onPress={() => setEditing(true)} style={s.start} />
            </View>
          ) : (
            <View style={s.section}>
              {!ask && <Text variant="subhead" style={s.label}>how was it?</Text>}
              <View style={s.row} accessibilityRole="radiogroup">
                {[1, 2, 3, 4, 5].map((n) => (
                  <Press
                    key={n}
                    onPress={() => setRating(n)}
                    accessibilityRole="radio"
                    accessibilityLabel={`${n} of 5${n === 1 ? ', meh' : n === 5 ? ', loved it' : ''}`}
                    accessibilityState={{ selected: rating === n }}
                    style={[s.dot, rating === n ? { backgroundColor: colors.accent, borderColor: colors.accent } : { backgroundColor: colors.surface, borderColor: colors.line }]}
                  >
                    <Text style={[s.bold, rating === n && { color: colors.onAccent }]} maxFontSizeMultiplier={FIXED_MAX_SCALE}>{n}</Text>
                  </Press>
                ))}
              </View>
              {/* Which end is good. */}
              <View style={s.ends} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
                <Text variant="caption" color="textMuted">meh</Text>
                <Text variant="caption" color="textMuted">loved it</Text>
              </View>
              <View style={s.chips}>
                {CHIPS.map(([id, words]) => {
                  const on = chips.includes(id);
                  return (
                    <Press
                      key={id}
                      onPress={() => flip(id)}
                      accessibilityLabel={words}
                      accessibilityState={{ selected: on }}
                      style={[s.chip, on ? { backgroundColor: colors.accent, borderColor: colors.accent } : { borderColor: colors.line }]}
                    >
                      <Text variant="subhead" style={on && { color: colors.onAccent }} maxFontSizeMultiplier={FIXED_MAX_SCALE}>{words}</Text>
                    </Press>
                  );
                })}
              </View>
              <TextInput
                value={text}
                onChangeText={setText}
                placeholder="anything else? (optional)"
                placeholderTextColor={colors.textMuted}
                maxLength={TEXT_MAX}
                multiline
                keyboardAppearance={isDark ? 'dark' : 'light'}
                selectionColor={colors.accent}
                accessibilityLabel="Anything else, optional"
                style={field}
              />
              {TESTER && <Text variant="caption" color="textMuted">bug or crash? take a screenshot and tap Share Beta Feedback.</Text>}
              {cardFailed && <Text variant="caption" color="accentText">didn't send. check your connection and try again.</Text>}
              <Button title="Send" onPress={sendCard} disabled={!rating} accessibilityHint="Sends how your reel was to RUSHES" />
              {(ask || editing) && (
                <Button
                  variant="quiet"
                  title={ask && !card ? 'Not now' : 'Cancel'}
                  onPress={card ? () => putBack(card) : ask ? () => router.back() : () => setEditing(false)}
                />
              )}
            </View>
          )}

          {kept.length > 0 && (
            <View style={[s.section, s.shared]}>
              <Text style={s.grow}>you shared this day's clips.</Text>
              <Button variant="quiet" title="Stop sharing" onPress={stopSharing} />
            </View>
          )}

          {!!notes?.length && (
            <View style={s.section}>
              <Text variant="subhead" style={s.label}>notes</Text>
              {notes.map((n) => (
                <View key={n.id} style={s.note}>
                  <Press
                    onPress={() => seek(n)}
                    accessibilityLabel={`At ${clock(n.at)}: ${n.text}`}
                    accessibilityHint="Plays your reel from here"
                    style={s.noteText}
                  >
                    <Text variant="subhead" color="accentText" style={s.time}>{clock(n.at)}</Text>
                    <Text style={s.grow}>{n.text}</Text>
                  </Press>
                  <Press onPress={() => confirmRemove(n)} accessibilityLabel={`Delete the note at ${clock(n.at)}`} style={s.bin}>
                    <SymbolView name="trash" size={17} tintColor={colors.textMuted} />
                  </Press>
                </View>
              ))}
            </View>
          )}
          {notes?.length === 0 && at === null && (
            <Text variant="subhead" color="textMuted" style={s.section}>pick Add a note in your reel's … menu to pin a note to that moment.</Text>
          )}
          {!!problem && (
            <Press
              onPress={() => {
                setProblem(null);
                problem.retry();
              }}
              accessibilityLabel={problem.text}
              style={s.section}
            >
              <Text variant="subhead" color="accentText">{problem.text}</Text>
            </Press>
          )}
        </ScrollView>
      </View>
      {at !== null && (
        <View style={[s.composer, { borderTopColor: colors.line, paddingBottom: bottom + space.s }]}>
          {noteFailed && <Text variant="caption" color="accentText" style={s.failed}>didn't save. your note is still here, try again.</Text>}
          <View style={s.compose}>
            <TextInput
              value={draft}
              onChangeText={setDraft}
              placeholder={`note at ${clock(at)}`}
              placeholderTextColor={colors.textMuted}
              maxLength={TEXT_MAX}
              maxFontSizeMultiplier={FIXED_MAX_SCALE}
              multiline
              autoFocus
              keyboardAppearance={isDark ? 'dark' : 'light'}
              selectionColor={colors.accent}
              accessibilityLabel={`Note at ${clock(at)}`}
              style={[field, s.grow]}
            />
            <Press onPress={sendNote} disabled={!draft.trim() || saving} accessibilityLabel="Save note" style={[s.send, { backgroundColor: colors.accent }]}>
              <SymbolView name="arrow.up" size={18} weight="bold" tintColor={colors.onAccent} />
            </Press>
          </View>
        </View>
      )}
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  sheet: { flex: 1 },
  gone: { paddingHorizontal: space.side, paddingTop: space.xl, gap: space.s },
  center: { alignItems: 'center', justifyContent: 'center' },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.l, paddingHorizontal: space.side, paddingTop: space.xxl, paddingBottom: space.m },
  film: { width: 54 },
  grow: { flex: 1 },
  body: { paddingBottom: space.xl, gap: space.xl },
  section: { gap: space.m, paddingHorizontal: space.side },
  label: { fontWeight: '600' },
  bold: { fontWeight: '700' },
  start: { alignSelf: 'flex-start' },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  ends: { flexDirection: 'row', justifyContent: 'space-between', marginTop: -space.s },
  dot: { width: 52, height: 52, borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s },
  chip: { minHeight: 44, justifyContent: 'center', paddingHorizontal: space.m, borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth },
  input: {
    minHeight: 44, maxHeight: 132, borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.m, paddingTop: space.m, paddingBottom: space.m, fontSize: type.body.fontSize,
  },
  shared: { flexDirection: 'row', alignItems: 'center' },
  note: { flexDirection: 'row', alignItems: 'flex-start', gap: space.s },
  noteText: { flex: 1, flexDirection: 'row', gap: space.m, minHeight: 44, paddingVertical: space.s },
  time: { fontWeight: '600', fontVariant: ['tabular-nums'], paddingTop: 1 },
  bin: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  composer: { gap: space.xs, paddingLeft: space.side, paddingRight: space.m, paddingTop: space.s, borderTopWidth: StyleSheet.hairlineWidth },
  compose: { flexDirection: 'row', alignItems: 'flex-end', gap: space.s },
  failed: { paddingRight: space.side },
  send: { width: 44, height: 44, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
});
