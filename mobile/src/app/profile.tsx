import { Host, Picker, Text as SwiftText } from '@expo/ui/swift-ui';
import { pickerStyle, tag, tint } from '@expo/ui/swift-ui/modifiers';
import * as Notifications from 'expo-notifications';
import { useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { Children, useEffect, useState, type ReactNode } from 'react';
import { AppState, Linking, Pressable, ScrollView, StyleSheet, Switch, useWindowDimensions, View } from 'react-native';

import { ClipPoster } from '@/components/camera/Clips';
import { Billing, Grain, Poster, Shade } from '@/components/film';
import { Chip, Filmography, Heading, NameAndStreak, useStackedRows } from '@/components/friends/pieces';
import { reelIsOut } from '@/components/home/ReelPage';
import { Avatar, Countdown, Text } from '@/components/ui';
import { genres, ME_ID, myProfile } from '@/data/mock';
import { useReels, useStore } from '@/data/store';
import type { Me } from '@/data/types';
import * as feedback from '@/lib/feedback';
import { isoDate } from '@/lib/rules';
import { OnVideo, radius, space, useTheme, videoChrome } from '@/theme';

const FRAME_GAP = 6;
const FILM = '#0B0908'; // the strip's base: darker than the ink ground, so it reads as film by night and by day

// Demo > Sound check: the six recordings, each with the event it marks.
const SOUNDS: [name: string, when: string, play: () => unknown][] = [
  ['Shutter', 'a photo is taken', feedback.shutter],
  ['Projector', 'under the 3-2-1 leader', feedback.projector],
  ['Clap', 'the premiere starts', feedback.clap],
  ['Pop', 'a genre is picked', feedback.pop],
  ['Stamp', 'your reel is posted', feedback.stamp],
  ['Knock', 'you knock on a no-show', feedback.knock],
];

export default function Profile() {
  const router = useRouter();
  const { colors, isDark } = useTheme();
  const { width } = useWindowDimensions();
  const { me, setMe, clips, blocked, unblock, demo, setDemo, startMoment, premiereSoon } = useStore();
  const reels = useReels();
  const [notif, setNotif] = useState<Notifications.NotificationPermissionsStatus | null>(null);

  useEffect(() => {
    const check = () => {
      Notifications.getPermissionsAsync().then(setNotif, () => {});
    };
    check();
    const sub = AppState.addEventListener('change', (state) => state === 'active' && check());
    return () => sub.remove();
  }, []);

  // One reel for every night of your streak, and tonight's once it is out. The streak, this week, the year and the
  // filmography all count from these, so the numbers agree.
  const mine = reels.filter((r) => r.userId === ME_ID && (r.premiere !== 'tonight' || reelIsOut(demo)));

  // A day is collected once something was filmed on it: a reel premiered that night, or clips today.
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const monday = new Date(today);
  monday.setDate(today.getDate() - ((today.getDay() + 6) % 7));
  const dayOf = (r: (typeof mine)[number]) => (r.premiere === 'tonight' ? isoDate(today) : r.premiere === 'lastNight' ? isoDate(yesterday) : r.premiere);
  const days = new Set(mine.map(dayOf));
  if (clips.length) days.add(isoDate(today));
  const year = today.getFullYear();
  // Monday to Sunday: the day, and that night's reel if there was one.
  const week = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    const iso = isoDate(d);
    return { iso, name: d.toLocaleDateString(undefined, { weekday: 'short' }), reel: mine.find((r) => dayOf(r) === iso) };
  });
  const weekDays = week.filter((d) => days.has(d.iso)).length;
  const yearDays = [...days].filter((d) => d.startsWith(`${year}-`)).length;
  const frameW = (width - space.side * 2 - FRAME_GAP * 6) / 7;
  // The strip's sprocket holes: lit from behind on the dark ground, the cream ground showing through by day.
  const holes = (
    <View style={s.holes}>
      {Array.from({ length: 22 }, (_, i) => (
        <View key={i} style={[s.hole, { backgroundColor: isDark ? 'rgba(246,239,228,0.22)' : colors.bg }]} />
      ))}
    </View>
  );

  const notifValue = !notif ? '' : notif.granted ? 'On' : notif.status === 'denied' ? 'Off' : 'Not set';
  const openNotifications = async () => {
    if (notif?.status === 'undetermined') setNotif(await Notifications.requestPermissionsAsync());
    else Linking.openSettings();
  };

  return (
    // A fragment: the scroll view stays the screen's first child, and the grain lies over the whole screen.
    <>
    <ScrollView contentInsetAdjustmentBehavior="automatic" style={{ backgroundColor: colors.bg }} contentContainerStyle={s.content}>
      <View style={s.pad}>
        <NameAndStreak name={me.username} streak={myProfile.streak} />

        <Heading count={mine.length}>filmography</Heading>
        {mine.length ? <Filmography reels={mine} /> : <Text color="textMuted">nothing has premiered yet. tonight, 9 pm.</Text>}

        <Heading count={`${weekDays} of 7`}>this week's trailer</Heading>
        {/* A strip of film running off both edges, seven frames from Monday to Sunday. A day you filmed holds that
            night's poster, or today's newest clip; the rest are unexposed. Today's name is lit. */}
        <OnVideo>
          <View
            accessible
            accessibilityRole="progressbar"
            accessibilityLabel="This week's trailer"
            accessibilityValue={{ min: 0, max: 7, now: weekDays, text: `${weekDays} of 7 days` }}
            style={s.strip}
          >
            {holes}
            <View style={s.week}>
              {week.map((d) => {
                const isToday = d.iso === isoDate(today);
                const clip = isToday && !d.reel ? clips.at(-1) : undefined;
                const name = (
                  <Billing size={15} color={isToday ? 'bulb' : clip || d.reel ? 'text' : 'textMuted'} style={s.dayName}>
                    {d.name}
                  </Billing>
                );
                if (clip) {
                  return (
                    <ClipPoster key={d.iso} clip={clip} style={{ width: frameW }}>
                      <Shade />
                      {name}
                    </ClipPoster>
                  );
                }
                if (d.reel) {
                  return (
                    <Poster key={d.iso} source={d.reel.poster} shade style={{ width: frameW }}>
                      {name}
                    </Poster>
                  );
                }
                return (
                  <View key={d.iso} style={[s.frame, { width: frameW }]}>
                    {name}
                  </View>
                );
              })}
            </View>
            {holes}
          </View>
        </OnVideo>

        <View
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel={`${year}: the trailer`}
          accessibilityValue={{ min: 0, max: 365, now: yearDays, text: `${yearDays} ${yearDays === 1 ? 'day' : 'days'}` }}
        >
          <Heading count={`${yearDays} ${yearDays === 1 ? 'day' : 'days'}`}>{`${year}: the trailer`}</Heading>
          <View style={[s.year, { backgroundColor: colors.line }]}>
            <View style={[s.yearDone, { width: `${Math.max(1, (yearDays / 365) * 100)}%`, backgroundColor: colors.bulb }]} />
          </View>
        </View>
      </View>

      <View style={s.below}>
        <Group title="settings">
          <Row label="Style">
            <Host matchContents colorScheme={isDark ? 'dark' : 'light'} alignment="trailing">
              <Picker
                label="Style"
                selection={me.style}
                onSelectionChange={(style: Me['style']) => setMe({ style })}
                modifiers={[pickerStyle('menu'), tint(colors.textMuted)]}
              >
                <SwiftText modifiers={[tag('surprise')]}>Surprise me</SwiftText>
                {genres.map((g) => (
                  <SwiftText key={g.id} modifiers={[tag(g.id)]}>
                    {g.name}
                  </SwiftText>
                ))}
              </Picker>
            </Host>
          </Row>
          <Row
            label="Notifications"
            chevron
            onPress={openNotifications}
            hint={notif?.status === 'undetermined' ? 'Asks to turn on notifications' : 'Opens Settings'}
          >
            <Text color="textMuted" maxFontSizeMultiplier={2.5}>
              {notifValue}
            </Text>
          </Row>
          <Row label="Privacy" chevron onPress={() => router.push('/privacy')} />
        </Group>
        {notif?.status === 'denied' && (
          <Text variant="caption" color="textMuted" style={s.footer}>
            Notifications are off, so you won't hear about the buzz or the premiere. Tap Notifications to turn them on in
            Settings.
          </Text>
        )}

        {blocked.length > 0 && (
          <Group title="blocked users">
            {blocked.map((u) => (
              <Row key={u.id} label={u.username} lead={<Avatar user={u} size={32} />}>
                <Chip title="Unblock" accessibilityLabel={`Unblock ${u.username}`} onPress={() => unblock(u.id)} />
              </Row>
            ))}
          </Group>
        )}

        <Group title="demo" note="Controls for this fake-data build. They only change what this phone shows.">
          <Row label="I have a reel tonight">
            <Switch
              accessibilityLabel="I have a reel tonight"
              value={demo.hasReelTonight}
              onValueChange={(hasReelTonight) => setDemo({ hasReelTonight })}
            />
          </Row>
          <Row label="It's after the premiere">
            <Switch
              accessibilityLabel="It's after the premiere"
              value={demo.afterPremiere}
              onValueChange={(afterPremiere) => setDemo({ afterPremiere })}
            />
          </Row>
          <Row
            label="Start the moment"
            hint="Starts two minutes of the moment"
            onPress={() => {
              feedback.success();
              startMoment();
            }}
          >
            {demo.momentEndsAt !== null && <Countdown to={demo.momentEndsAt} size={17} color={colors.textMuted} />}
          </Row>
          <Row label="Premiere in 15 seconds" hint="Moves tonight's premiere to 15 seconds from now. Watch it on Home." onPress={premiereSoon}>
            {demo.premiereAt !== null && <Countdown size={17} color={colors.textMuted} />}
          </Row>
          <Row label="Replay onboarding" hint="Goes back to the first onboarding page" onPress={() => setMe({ onboarded: false, onboardingPage: 0 })} />
        </Group>

        <Group title="sound check">
          {SOUNDS.map(([name, when, play]) => (
            <Row key={name} label={name} hint="Plays this sound" onPress={() => void play()}>
              <Text variant="subhead" color="textMuted">{when}</Text>
            </Row>
          ))}
        </Group>
      </View>
    </ScrollView>
    <Grain />
    </>
  );
}

/** A native-looking grouped list: a heading, an optional note, and rows on a card with hairlines between. */
function Group({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  const { colors } = useTheme();
  return (
    <View>
      <Heading>{title}</Heading>
      {note && (
        <Text variant="caption" color="textMuted" style={s.note}>
          {note}
        </Text>
      )}
      <View style={[s.card, { backgroundColor: colors.surface }]}>
        {Children.toArray(children).map((child, i) => (
          <View key={i}>
            {i > 0 && <View style={[s.hairline, { backgroundColor: colors.line }]} />}
            {child}
          </View>
        ))}
      </View>
    </View>
  );
}

type RowProps = { label: string; lead?: ReactNode; chevron?: boolean; onPress?: () => void; hint?: string; children?: ReactNode };

/** Label, then its value or control; at accessibility sizes the value goes under the label. */
function Row({ label, lead, chevron, onPress, hint, children }: RowProps) {
  const { colors } = useTheme();
  const stacked = useStackedRows();
  const content = (
    <>
        <View style={[s.rowBody, stacked && s.stacked]}>
          <View style={s.rowMain}>
            {lead}
            {/* Capped just below AX5 so "Notifications" stays one word next to its chevron. */}
            <Text maxFontSizeMultiplier={2.5} style={s.rowLabel}>
              {label}
            </Text>
          </View>
          {children && <View style={s.trail}>{children}</View>}
        </View>
        {chevron && (
          <SymbolView name="chevron.right" size={13} weight="semibold" tintColor={colors.textMuted} accessibilityElementsHidden />
        )}
    </>
  );
  if (!onPress) return <View style={s.row}>{content}</View>;
  return (
    // A list row lights up under the finger, as system rows do, instead of shrinking like a button.
    <Pressable
      onPress={onPress}
      onPressIn={feedback.tap}
      accessibilityRole="button"
      accessibilityHint={hint}
      style={({ pressed }) => [s.row, pressed && { backgroundColor: colors.line }]}
    >
      {content}
    </Pressable>
  );
}

const s = StyleSheet.create({
  content: { paddingBottom: space.xxl },
  pad: { paddingHorizontal: space.side },
  strip: { marginHorizontal: -space.side, paddingHorizontal: space.side, backgroundColor: FILM },
  holes: { flexDirection: 'row', justifyContent: 'space-between', marginHorizontal: -space.s, marginVertical: 6 },
  hole: { width: 7, height: 5, borderRadius: 1.5 },
  week: { flexDirection: 'row', gap: FRAME_GAP },
  dayName: { position: 'absolute', left: space.xs, bottom: space.xs },
  frame: { aspectRatio: 9 / 16, borderRadius: radius.poster, backgroundColor: videoChrome.surface },
  year: { height: 4, borderRadius: 2, overflow: 'hidden' },
  yearDone: { height: 4, borderRadius: 2 },
  below: { paddingHorizontal: space.side },
  note: { marginTop: -space.s, marginBottom: space.m },
  card: { borderRadius: radius.card, overflow: 'hidden' },
  hairline: { height: StyleSheet.hairlineWidth, marginLeft: space.l },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 52, paddingHorizontal: space.l, paddingVertical: space.s },
  rowBody: { flexGrow: 1, flexShrink: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.m },
  stacked: { flexDirection: 'column', alignItems: 'flex-start', gap: space.xs, paddingVertical: space.xs },
  rowMain: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: space.m },
  rowLabel: { flexShrink: 1 },
  trail: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  footer: { paddingHorizontal: space.l, marginTop: space.s },
});
