import { Host, Picker, Text as SwiftText } from '@expo/ui/swift-ui';
import { pickerStyle, tag, tint } from '@expo/ui/swift-ui/modifiers';
import * as Notifications from 'expo-notifications';
import { useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { Children, useEffect, useState, type ReactNode } from 'react';
import { AppState, Linking, Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';

import { Chip, ProfileHeader, ReelGrid, SectionLabel, useStackedRows } from '@/components/friends/pieces';
import { feedPremiere } from '@/components/home/ReelPage';
import { Avatar, Countdown, Text } from '@/components/ui';
import { ME_ID, myProfile, styleNames, styles } from '@/data/mock';
import { useStore } from '@/data/store';
import type { Me } from '@/data/types';
import { success } from '@/lib/feedback';
import { isoDate } from '@/lib/rules';
import { radius, space, useTheme } from '@/theme';

export default function Profile() {
  const router = useRouter();
  const { colors, isDark } = useTheme();
  const stacked = useStackedRows();
  const { me, setMe, reels, clips, blocked, unblock, demo, setDemo, startMoment } = useStore();
  const [notif, setNotif] = useState<Notifications.NotificationPermissionsStatus | null>(null);

  useEffect(() => {
    const check = () => {
      Notifications.getPermissionsAsync().then(setNotif, () => {});
    };
    check();
    const sub = AppState.addEventListener('change', (state) => state === 'active' && check());
    return () => sub.remove();
  }, []);

  // Same rule as the post-to-see lock: your reel for the latest premiere exists only when the demo says so.
  const mine = reels.filter((r) => r.userId === ME_ID && (r.premiere === feedPremiere(demo) ? demo.hasReelTonight : r.premiere !== 'tonight'));

  // A day is collected once something was filmed on it: a reel premiered that night, or clips today.
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const monday = new Date(today);
  monday.setDate(today.getDate() - ((today.getDay() + 6) % 7));
  const days = new Set(mine.map((r) => (r.premiere === 'tonight' ? isoDate(today) : r.premiere === 'lastNight' ? isoDate(yesterday) : r.premiere)));
  if (clips.length) days.add(isoDate(today));
  const year = today.getFullYear();
  // Monday to Sunday, true where that day was collected.
  const week = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    return days.has(isoDate(d));
  });
  const weekDays = week.filter(Boolean).length;
  const yearDays = [...days].filter((d) => d.startsWith(`${year}-`)).length;

  const notifValue = !notif ? '' : notif.granted ? 'On' : notif.status === 'denied' ? 'Off' : 'Not set';
  const openNotifications = async () => {
    if (notif?.status === 'undetermined') setNotif(await Notifications.requestPermissionsAsync());
    else Linking.openSettings();
  };

  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" style={{ backgroundColor: colors.bg }} contentContainerStyle={s.content}>
      <ProfileHeader user={{ username: me.username, color: myProfile.color, streak: myProfile.streak }} />
      <View style={s.trailers}>
        <Group>
          <View
            accessible
            accessibilityRole="progressbar"
            accessibilityLabel="This week's trailer"
            accessibilityValue={{ min: 0, max: 7, now: weekDays, text: `${weekDays} of 7 days` }}
            style={s.progress}
          >
            <View style={[s.rowBody, stacked && s.stacked]}>
              <Text maxFontSizeMultiplier={2.5} style={s.rowLabel}>
                This week's trailer
              </Text>
              <Text variant="subhead" color="textMuted">
                {weekDays} of 7 days
              </Text>
            </View>
            <View style={s.week}>
              {week.map((done, i) => (
                <View key={i} style={[s.day, { backgroundColor: done ? colors.text : colors.line }]} />
              ))}
            </View>
          </View>
          <Row label={`${year}: the trailer`}>
            <Text variant="subhead" color="textMuted">
              {yearDays} {yearDays === 1 ? 'day' : 'days'}
            </Text>
          </Row>
        </Group>
      </View>
      <ReelGrid reels={mine} />

      <View style={s.below}>
        <Group title="Settings">
          <Row label="Style">
            <Host matchContents colorScheme={isDark ? 'dark' : 'light'} alignment="trailing">
              <Picker
                label="Style"
                selection={me.style}
                onSelectionChange={(style: Me['style']) => setMe({ style })}
                modifiers={[pickerStyle('menu'), tint(colors.textMuted)]}
              >
                <SwiftText modifiers={[tag('surprise')]}>Surprise me</SwiftText>
                {styles.map((st) => (
                  <SwiftText key={st} modifiers={[tag(st)]}>
                    {styleNames[st]}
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
          <Group title="Blocked users">
            {blocked.map((u) => (
              <Row key={u.id} label={u.username} lead={<Avatar user={u} size={32} />}>
                <Chip title="Unblock" accessibilityLabel={`Unblock ${u.username}`} onPress={() => unblock(u.id)} />
              </Row>
            ))}
          </Group>
        )}

        <Group title="Demo" note="Controls for this fake-data build. They only change what this phone shows.">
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
              success();
              startMoment();
            }}
          >
            {demo.momentEndsAt !== null && <Countdown to={demo.momentEndsAt} size={17} color={colors.textMuted} />}
          </Row>
          <Row label="Replay onboarding" hint="Goes back to the first onboarding page" onPress={() => setMe({ onboarded: false, onboardingPage: 0 })} />
        </Group>
      </View>
    </ScrollView>
  );
}

/** A native-looking grouped list: optional quiet header and note, rows on a card with hairlines between. */
function Group({ title, note, children }: { title?: string; note?: string; children: ReactNode }) {
  const { colors } = useTheme();
  return (
    <View>
      {title && (
        <View style={s.groupHead}>
          <SectionLabel>{title}</SectionLabel>
          {note && (
            <Text variant="caption" color="textMuted" style={s.note}>
              {note}
            </Text>
          )}
        </View>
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
    <Pressable
      onPress={onPress}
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
  below: { paddingHorizontal: space.side, paddingTop: space.s }, // plus the Settings label's own 24 above it
  groupHead: { paddingHorizontal: space.l, marginBottom: space.s },
  note: { marginTop: space.xs },
  card: { borderRadius: radius.card, overflow: 'hidden' },
  hairline: { height: StyleSheet.hairlineWidth, marginLeft: space.l },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 52, paddingHorizontal: space.l, paddingVertical: space.s },
  rowBody: { flexGrow: 1, flexShrink: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.m },
  stacked: { flexDirection: 'column', alignItems: 'flex-start', gap: space.xs, paddingVertical: space.xs },
  rowMain: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: space.m },
  rowLabel: { flexShrink: 1 },
  trail: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  footer: { paddingHorizontal: space.l, marginTop: space.s },
  trailers: { paddingHorizontal: space.side, paddingBottom: space.xl },
  progress: { gap: space.s, paddingHorizontal: space.l, paddingVertical: space.m },
  week: { flexDirection: 'row', gap: space.xs },
  day: { flex: 1, height: 4, borderRadius: 2 },
});
