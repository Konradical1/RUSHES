import { LinearGradient } from 'expo-linear-gradient';
import { SymbolView } from 'expo-symbols';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Platform, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown, useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Wordmark } from '@/components/brand';
import { Press, Text } from '@/components/ui';
import { useGold } from '@/data/gold';
import { useStore } from '@/data/store';
import { buy, plans, restore, type Plans } from '@/lib/purchases';
import { radius, space } from '@/theme';
import { GoldCard } from './Card';
import { foil, ui } from './Shared';

const benefits = [
  ['person.2', 'Start your own Crew', 'Pick what your friends shoot every day and take on other Crews. Your friends join free.'],
  ['infinity', 'Motion Shots every day', 'Loop three seconds or play them back and forth. Only your chosen still is scored.'],
  ['chart.bar.fill', 'Know your game', 'Compare scores with rivals, see the judge’s breakdown and find out how people voted.'],
  ['person.crop.circle', 'Gold identity', 'A Gold Card, badge and app icons. Go Incognito to hide your name and avatar on the World board.'],
  ['ticket', 'Bring a friend', 'Gift a friend seven days of Gold with a monthly Golden Ticket.'],
] as const;
const trouble = () => Alert.alert('That didn’t go through', 'Check your connection and try again. If you were charged, tap Restore purchases.');
/**
 * The paywall. Prices are the store's own words. While RUSHES has nothing for sale yet (no store in this build, or the
 * products not live), it shows no prices, and offers the seven free days if the server still gives them.
 */
export function Offer({ intent, close, done }: { intent: string; close: () => void; done: () => void }) {
  const { data, act, failed, reload, loading } = useGold();
  const { me } = useStore();
  const [shop, setShop] = useState<Plans | null>();
  const [year, annual] = useState(false);
  const [busy, wait] = useState(false);
  const [detail, setDetail] = useState(-1);
  const safe = useSafeAreaInsets();
  const reduced = useReducedMotion();
  useEffect(() => {
    let alive = true;
    plans(me.id).catch(() => null).then((p) => alive && setShop(p));
    return () => { alive = false; };
  }, [me.id]);
  const focus =
    intent === 'motion' ? 1
    : ['rivals', 'challenge', 'stats', 'verdict'].includes(intent) ? 2
    : intent === 'identity' ? 3
    : intent === 'ticket' ? 4
    : 0;
  const pack = shop && (year ? shop.year : shop.month);
  const once = async (run: () => Promise<unknown>) => {
    if (busy) return;
    wait(true);
    await run().catch(trouble);
    wait(false);
  };
  const go = () =>
    once(async () => {
      if (failed) return reload();
      if (data.paid) return done();
      if (!pack) return data.trial && (await act('trial')) ? done() : undefined;
      if (!(await buy(me.id, pack))) return;
      await reload();
      done();
    });
  const bringBack = () =>
    once(async () => {
      const found = await restore(me.id);
      await reload();
      if (found) done();
      else Alert.alert('Nothing to restore', `There is no active Gold plan on this ${Platform.OS === 'ios' ? 'Apple Account' : 'Google account'}.`);
    });
  const per = year ? 'year' : 'month';
  const title =
    busy ? 'One moment…'
    : failed ? 'Try again'
    : loading || shop === undefined ? 'Checking…'
    : data.paid ? 'Back to Gold'
    : pack ? `Get Gold for ${pack.product.priceString} a ${per}`
    : data.trial ? 'Try Gold for 7 days'
    : 'Gold isn’t for sale yet';
  const stuck = busy || (!failed && (loading || shop === undefined || (!data.paid && !pack && !data.trial)));
  const saving = shop && shop.month.product.price > 0 ? Math.round((1 - shop.year.product.price / (12 * shop.month.product.price)) * 100) : 0;
  return (
    <LinearGradient colors={['#372919', foil.deep, '#110F0E']} style={{ flex: 1, paddingTop: safe.top }}>
      <View style={[ui.row, { justifyContent: 'space-between', paddingHorizontal: space.side }]}>
        <Press onPress={close} accessibilityLabel="Close Gold" style={[ui.hit, s.ghost]}>
          <SymbolView name="xmark" tintColor={foil.white} size={19} weight="bold" />
        </Press>
        <View style={[ui.row, { gap: space.s }]}>
          <Wordmark width={87} ink={foil.white} />
          <Text variant="button" style={s.gold}>
            GOLD
          </Text>
        </View>
        <View style={ui.hit} />
      </View>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: space.xl, paddingTop: space.s, paddingBottom: space.l, gap: space.m }}
      >
        <Animated.View entering={reduced ? undefined : FadeInDown.duration(270)}>
          <View style={s.card}>
            <GoldCard tilted />
          </View>
        </Animated.View>
        <Text variant="heading" adjustsFontSizeToFit numberOfLines={2} style={[s.white, s.center]}>
          {benefits[focus][1]}.
        </Text>
        <Text style={[s.muted, s.center]}>{benefits[focus][2]}</Text>
        <View>
        {benefits.map(([icon, name, line], i) =>
          i === focus ? null : (
            <Press key={name} style={[ui.row, { minHeight: 44 }]} onPress={() => setDetail(detail === i ? -1 : i)}>
              <SymbolView name={icon} tintColor={foil.mid} size={22} />
              <View style={ui.grow}>
                <Text variant="button" style={s.white}>
                  {name}
                </Text>
                {detail === i && (
                  <Text variant="subhead" style={s.muted}>
                    {line}
                  </Text>
                )}
              </View>
              <SymbolView name={detail === i ? 'chevron.up' : 'chevron.down'} size={13} tintColor={foil.mid} />
            </Press>
          ),
        )}
        </View>
      </ScrollView>
      <View style={{ paddingHorizontal: space.side, paddingBottom: safe.bottom + space.s, gap: space.m }}>
        {!!shop && !data.paid && (
          <View style={ui.row}>
            {([['Monthly', shop.month, 'month'], ['Yearly', shop.year, 'year']] as const).map(([name, p, unit], i) => (
              <Press
                key={name}
                accessibilityRole="radio"
                accessibilityState={{ checked: year === !!i }}
                onPress={() => annual(!!i)}
                style={[ui.grow, s.plan, year === !!i && { borderColor: foil.mid, backgroundColor: '#F4CD7915' }]}
              >
                <View style={ui.row}>
                  <Text variant="button" style={[ui.grow, s.white]}>
                    {name}
                  </Text>
                  <SymbolView name={year === !!i ? 'checkmark.circle.fill' : 'circle'} tintColor={foil.mid} size={19} />
                </View>
                <Text variant="subhead" style={s.muted}>
                  {p.product.priceString} / {unit}
                </Text>
                <Text variant="caption" style={s.gold}>
                  {i ? (saving > 0 ? `Save ${saving}%` : 'Pay once a year') : 'Pay monthly'}
                </Text>
              </Press>
            ))}
          </View>
        )}
        <Press disabled={stuck} onPress={go} accessibilityRole="button" accessibilityLabel={title}>
          <LinearGradient
            colors={['#D9A145', foil.glint, foil.mid]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={s.button}
          >
            <Text variant="button" numberOfLines={1} adjustsFontSizeToFit style={{ color: foil.ink }}>
              {title}
            </Text>
          </LinearGradient>
        </Press>
        {!data.paid && (!!pack || data.trial) && (
          <Text variant="caption" style={[s.muted, s.center]}>
            {pack
              ? `Renews at ${pack.product.priceString} a ${per} until you cancel, at least a day before it renews, in your ${Platform.OS === 'ios' ? 'Apple Account' : 'Google Play'} subscriptions.`
              : 'Seven days free. No payment, and it ends by itself.'}
          </Text>
        )}
        <View style={[ui.row, { justifyContent: 'center', gap: space.l }]}>
          {([
            ...(shop ? [['Restore purchases', bringBack] as const] : []),
            ['Terms', () => router.push('/terms')],
            ['Privacy', () => router.push('/privacy')],
          ] as const).map(([name, press]) => (
            <Press key={name} onPress={press} disabled={busy} style={s.link}>
              <Text variant="caption" style={s.white}>{name}</Text>
            </Press>
          ))}
        </View>
      </View>
    </LinearGradient>
  );
}
const s = StyleSheet.create({
  white: { color: foil.white },
  muted: { color: foil.muted },
  gold: { color: foil.mid, fontWeight: '700' },
  center: { textAlign: 'center' },
  card: { transform: [{ scale: 0.7 }], marginVertical: -34 }, // so every benefit fits above the price on a 6.1-inch phone
  ghost: { backgroundColor: '#FFFFFF12' },
  plan: { borderRadius: radius.card, gap: 3, borderWidth: 1.5, borderColor: '#FFFFFF25', padding: space.m },
  button: { height: 56, borderRadius: radius.pill, paddingHorizontal: space.l, alignItems: 'center', justifyContent: 'center' },
  link: { minHeight: 44, justifyContent: 'center' },
});
