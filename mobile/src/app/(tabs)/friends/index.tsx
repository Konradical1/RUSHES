import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { ScrollView, Share, StyleSheet, TextInput, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-screens/experimental';

import { Billing, GenreTag, Glow, Grain, Poster } from '@/components/film';
import { Chip, Heading, useStackedRows } from '@/components/friends/pieces';
import { Avatar, BigWords, Button, Press, Text } from '@/components/ui';
import { genres } from '@/data/mock';
import { useReels, useStore } from '@/data/store';
import type { User } from '@/data/types';
import { knock, success } from '@/lib/feedback';
import { radius, space, type, useTheme } from '@/theme';

const INVITE =
  "get on rushes. you film dumb stuff all day, it cuts it into a 20 second trailer, and we all premiere at 9 pm. " +
  "no link yet, it's still a test build. soon.";

const GAP = space.m;
const FADE = space.xxl;

export default function Friends() {
  const router = useRouter();
  const { colors } = useTheme();
  const { width, height } = useWindowDimensions();
  const stacked = useStackedRows();
  const { friends, requests, acceptRequest, ignoreRequest } = useStore();
  const reels = useReels();
  const [query, setQuery] = useState('');
  const [knocked, setKnocked] = useState<string[]>([]);

  const q = query.trim().toLowerCase();
  const match = (u: User) => u.username.toLowerCase().includes(q);
  const asks = requests.filter(match);
  const cast = friends.filter((f) => f.clipsToday > 0 && match(f));
  const noShows = friends.filter((f) => f.clipsToday === 0 && match(f));
  const nobody = !friends.length && !requests.length;
  const noMatch = !nobody && !asks.length && !cast.length && !noShows.length;

  const open = (u: User) => router.push({ pathname: '/user/[id]', params: { id: u.id } });
  // Two and a half posters across, so the shelf plainly goes on; a little smaller on a short phone, to fit above the button.
  const posterW = Math.round(Math.min((width - space.side - GAP * 2) / 2.5, height * 0.18));

  return (
    <View style={[s.root, { backgroundColor: colors.bg }]}>
      <SafeAreaView edges={{ top: true, bottom: true }}>
        <ScrollView keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled" contentContainerStyle={s.content}>
          <View style={s.pad}>
            <BigWords words={['friends.']} variant="displayMedium" />
            <View style={[s.search, { backgroundColor: colors.surface, borderColor: colors.line }]}>
              <SymbolView name="magnifyingglass" size={16} weight="medium" tintColor={colors.textMuted} />
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder="Search by username"
                placeholderTextColor={colors.textMuted}
                autoCapitalize="none"
                autoCorrect={false}
                clearButtonMode="while-editing"
                returnKeyType="search"
                selectionColor={colors.accent} // the caret is the dot, as in onboarding's name field
                maxLength={20} // as long as a username can be
                accessibilityLabel="Search friends by username"
                style={[s.searchInput, { color: colors.text }]}
              />
            </View>

            {nobody && (
              <View style={s.empty}>
                <BigWords words={['no', 'friends', 'yet.']} variant="displaySmall" />
                <Text color="textMuted">it's better with witnesses. invite a few.</Text>
              </View>
            )}
            {noMatch && (
              <Text color="textMuted" numberOfLines={2} style={s.empty}>
                nobody called “{query.trim()}”.
              </Text>
            )}

            {asks.map((u) => (
              <View key={u.id} style={[s.ask, stacked && s.askStacked]}>
                <View accessible accessibilityLabel={`${u.username} wants in`} style={s.who}>
                  <Avatar user={u} size={32} />
                  <Text numberOfLines={2} style={s.shrink}>
                    <Text style={s.bold}>{u.username}</Text> wants in
                  </Text>
                </View>
                <View style={s.actions}>
                  <Chip
                    title="Accept"
                    haptic={false}
                    accessibilityLabel={`Accept ${u.username}`}
                    onPress={() => {
                      success();
                      acceptRequest(u.id);
                    }}
                  />
                  <Press onPress={() => ignoreRequest(u.id)} accessibilityLabel={`Dismiss ${u.username}'s request`} style={s.dismiss}>
                    <SymbolView name="xmark" size={15} weight="semibold" tintColor={colors.textMuted} />
                  </Press>
                </View>
              </View>
            ))}

            {cast.length > 0 && <Heading count={cast.length}>in tonight's premiere</Heading>}
          </View>

          {cast.length > 0 && (
            <View>
              <Glow size={width * 1.3} style={[s.glow, { left: -width * 0.15, top: (posterW * 8) / 9 - width * 0.65 }]} />
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                snapToInterval={posterW + GAP}
                decelerationRate="fast"
                style={s.shelfView}
                contentContainerStyle={s.shelf}
              >
                {cast.map((u, i) => {
                  // Tonight's poster: their reel for tonight, else their newest; someone with none yet borrows a genre's.
                  const reel = reels.find((r) => r.userId === u.id && r.premiere === 'tonight') ?? reels.find((r) => r.userId === u.id);
                  return (
                    <Press
                      key={u.id}
                      onPress={() => open(u)}
                      accessibilityLabel={`${u.username}, ${u.clipsToday} ${u.clipsToday === 1 ? 'clip' : 'clips'} today, ${u.streak} ${u.streak === 1 ? 'night' : 'nights'} in a row`}
                      accessibilityHint="Opens their page"
                    >
                      <Poster source={reel?.poster ?? genres[i % genres.length].poster} shade tilt={i % 2 ? 1 : -1} still style={{ width: posterW }}>
                        {reel && <GenreTag id={reel.style} style={s.tag} />}
                        <View style={s.credits}>
                          <Text variant="displaySmall" numberOfLines={1} adjustsFontSizeToFit style={s.castName}>
                            {u.username}
                          </Text>
                          <View style={s.billing}>
                            <Billing>{`${u.clipsToday} ${u.clipsToday === 1 ? 'clip' : 'clips'}`}</Billing>
                            {u.streak > 0 && <Billing color="bulb">{`${u.streak} ${u.streak === 1 ? 'night' : 'nights'}`}</Billing>}
                          </View>
                        </View>
                      </Poster>
                    </Press>
                  );
                })}
              </ScrollView>
            </View>
          )}

          <View style={s.pad}>
            {noShows.length > 0 && <Heading>no-shows</Heading>}
            {noShows.map((u) => {
              const done = knocked.includes(u.id);
              const line = u.streak ? `${u.streak} ${u.streak === 1 ? 'night' : 'nights'}, then silence.` : 'nothing filmed. bold.';
              return (
                <View key={u.id} style={stacked ? s.rowStacked : s.row}>
                  <Press onPress={() => open(u)} accessibilityLabel={`${u.username}, ${line}`} accessibilityHint="Opens their page" style={s.who}>
                    <Avatar user={u} size={40} />
                    <View style={s.shrink}>
                      <Text style={s.bold}>{u.username}</Text>
                      <Text variant="subhead" color="textMuted">{line}</Text>
                    </View>
                  </Press>
                  <View style={stacked && s.knockStacked}>
                    <Chip
                      title={done ? 'Knocked' : 'Knock'}
                      disabled={done}
                      haptic={false} // the knock is three taps of its own
                      accessibilityLabel={done ? `Knocked on ${u.username}` : `Knock on ${u.username}`}
                      onPress={() => {
                        knock();
                        setKnocked((ids) => [...ids, u.id]);
                      }}
                    />
                  </View>
                </View>
              );
            })}
          </View>
        </ScrollView>
        {/* The list fades out above the button instead of stopping at a hard edge. The bottom safe area includes the tab bar. */}
        <View style={s.bar}>
          <LinearGradient colors={[`${colors.bg}00`, colors.bg]} pointerEvents="none" style={s.fade} />
          <Button title="Invite friends" onPress={() => Share.share({ message: INVITE })} />
        </View>
      </SafeAreaView>
      <Grain />
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1 },
  // The title's glyph tops stand as far under the status bar as Home's wordmark does; the last row clears the fade.
  content: { paddingTop: space.m, paddingBottom: FADE + space.s },
  pad: { paddingHorizontal: space.side },
  search: {
    flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: 44, marginTop: space.m, marginBottom: space.xs,
    paddingHorizontal: space.l, borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth,
  },
  searchInput: { flex: 1, fontSize: type.body.fontSize, paddingVertical: space.s },
  empty: { gap: space.m, marginTop: space.xl },
  ask: { flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: 48 },
  askStacked: { flexDirection: 'column', alignItems: 'flex-start', paddingVertical: space.s },
  who: { flexGrow: 1, flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: space.m, paddingVertical: space.s },
  shrink: { flexShrink: 1 },
  bold: { fontWeight: '600' },
  actions: { flexDirection: 'row', alignItems: 'center' },
  dismiss: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginRight: -space.m },
  glow: { position: 'absolute' },
  // Not clipped: a scroll view that cuts at its edge draws a hard line through the posters' soft shadows.
  shelfView: { overflow: 'visible' },
  shelf: { gap: GAP, paddingHorizontal: space.side, paddingBottom: space.l },
  tag: { position: 'absolute', top: space.s, left: space.s },
  credits: { position: 'absolute', left: space.m, right: space.m, bottom: space.m, gap: space.xs },
  castName: { fontSize: 26 },
  // Clips over nights, always two lines, so every name on the shelf stands at the same height.
  billing: { gap: space.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: 60 },
  rowStacked: { paddingBottom: space.s },
  knockStacked: { paddingLeft: 40 + space.m },
  bar: { paddingHorizontal: space.side, paddingVertical: space.s },
  fade: { position: 'absolute', left: 0, right: 0, top: -FADE, height: FADE },
});
