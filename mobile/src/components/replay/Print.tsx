import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Asset, requestPermissionsAsync } from 'expo-media-library';
import * as Sharing from 'expo-sharing';
import { useEffect, useRef, useState, type Ref } from 'react';
import { Alert, PixelRatio, Platform, StyleSheet, Text as Label, View, type HostInstance } from 'react-native';
import { captureRef, releaseCapture } from 'react-native-view-shot';

import { Logo, Wordmark } from '@/components/brand';
import { ordinal } from '@/components/board/maths';
import { SymbolView } from '@/components/Symbol';
import { Button, Press, SAVED_TO, Text } from '@/components/ui';
import { dateLabel, type Replay, type ReplayShot } from '@/data/replay';
import { success } from '@/lib/feedback';
import { control, fonts, light, radius, shadow, space, useTheme } from '@/theme';

type Props = { replay: Replay; username: string; shot: ReplayShot; restart: () => void; retry: () => void; close: () => void };
type Art = Pick<Props, 'replay' | 'username'> & {
  photos: ReplayShot[]; poster: boolean; ref: Ref<HostInstance>; ready: (id: string) => void; failed: () => void;
};
const fit = { numberOfLines: 1, adjustsFontSizeToFit: true, allowFontScaling: false };
const ink = light.text;
const orange = light.accent;
const paper = light.bg;

// A fixed 360 x 640 print: what the preview shows, scaled, is what Share and Save capture.
function Artwork({ replay, photos, username, poster, ref, ready, failed }: Art) {
  const shot = photos[0];
  const color = poster ? paper : ink;
  const head = (
    <View style={s.row}>
      <Wordmark width={88} /><Logo height={18} ink={color} />
      <Label {...fit} style={[s.label, s.right, { color }]}>{dateLabel(replay.day).toUpperCase()}</Label>
    </View>
  );
  const photo = (item: ReplayShot) => (
    <Image key={item.id} source={item.uri} style={poster ? StyleSheet.absoluteFill : s.photo}
      onDisplay={() => ready(item.id)} onError={failed} />
  );
  const name = <Label {...fit} style={[s.name, { color }]}>@{username}</Label>;
  return (
    <View ref={ref} collapsable={false} style={[s.art, { backgroundColor: poster ? ink : orange }]}>
      {poster ? (
        <>
          {photo(shot)}
          <LinearGradient colors={['#14110FAD', '#14110F00', '#14110F00', ink]} locations={[0,.28,.45,.95]} style={StyleSheet.absoluteFill} />
          {head}
          <View style={s.grow} />
          <Label {...fit} style={[s.big, { color }]}>{ordinal(shot.rank)}</Label>
          <Label {...fit} style={s.title}>{shot.prompt}</Label>
          <View style={s.rule} />
          <View style={s.row}>{name}<Label {...fit} style={[s.amount, { color }]}>{ordinal(replay.rank)} overall</Label></View>
        </>
      ) : (
        <View style={s.paper}>
          {head}
          <View style={s.dash} />
          <View style={s.row}>
            <Label {...fit} style={[s.big, s.grow]}>{ordinal(replay.rank)}</Label>
            <Label {...fit} style={s.label}>OVERALL</Label>
          </View>
          <View style={s.strip}>{photos.map(photo)}</View>
          {replay.shots.map(item => (
            <View key={item.id} style={s.row}>
              <Label {...fit} style={s.name}>{item.prompt}</Label>
              <Label {...fit} style={s.amount}>{item.score} pts</Label>
            </View>
          ))}
          <View style={s.dash}><View style={[s.notch, { left: -32 }]} /><View style={[s.notch, { right: -32 }]} /></View>
          <View style={s.row}>
            {name}<Label {...fit} style={s.amount}>{replay.total.toLocaleString('en-US')} pts</Label>
          </View>
          <View style={s.barcode}>
            {Array.from({ length: 55 }, (_, i) => <View key={i} style={{ width: 1 + i * 7 % 4, backgroundColor: ink }} />)}
          </View>
        </View>
      )}
    </View>
  );
}

const W = 360, H = 640; // s.art

// Both styles are drawn at once and stay drawn, so picking one is instant: it is the preview, scaled to fit, and the
// other waits off screen with its photos in. Share and Save capture the one showing, at 1080 x 1920.
export function Print({ replay, username, shot, restart, retry, close }: Props) {
  const { colors } = useTheme();
  const ticket = useRef<HostInstance>(null);
  const big = useRef<HostInstance>(null);
  const displayed = useRef([new Set<string>(), new Set<string>()]);
  const [ready, setReady] = useState([false, false]);
  const [poster, choose] = useState(false);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [box, setBox] = useState({ width: 0, height: 0 });
  // Android's share sheet is done before the app picked there may have read the file, so the print last shared is kept
  // till the next capture or the page closing. iOS's sheet ends after the share, and the file goes at once.
  const shared = useRef<string>(undefined);
  useEffect(() => () => { if (shared.current) releaseCapture(shared.current); }, []);
  const k = Math.min(box.width / W, box.height / H) || 1;
  const sets = [replay.shots, [shot]];
  const photos = sets[+poster];

  const send = async (save: boolean) => {
    if (!ready[+poster] || busy) return;
    setBusy(true);
    let file: string | undefined;
    try {
      if (shared.current) releaseCapture(shared.current);
      shared.current = undefined;
      file = await captureRef(poster ? big : ticket, { format: 'png', width: 1080 / PixelRatio.get(), height: 1920 / PixelRatio.get() });
      if (save) {
        if (!(await requestPermissionsAsync(true)).granted) {
          Alert.alert('Photos access needed', 'Allow RUSHES to add photos in Settings to save your print.');
          return;
        }
        await Asset.create(file);
        success();
        Alert.alert(`Saved to ${SAVED_TO}`);
      } else {
        if (Platform.OS === 'android') shared.current = file;
        await Sharing.shareAsync(file, { mimeType: 'image/png', UTI: 'public.png' });
      }
    } catch {
      Alert.alert(save ? 'Couldn’t save the print' : 'Couldn’t share the print', 'Try again.');
    } finally {
      setBusy(false);
      if (file && file !== shared.current) releaseCapture(file);
    }
  };
  const share = () => {
    if (!photos.some(p => p.face)) return send(false);
    Alert.alert('Share a friends-only photo?', 'This print includes a photo only your friends can see on RUSHES. Anyone you share it with can see it.', [
      { text: 'Cancel', style: 'cancel' }, { text: 'Share print', onPress: () => void send(false) },
    ]);
  };
  return (
    <View style={s.screen}>
      <Text variant="heading" numberOfLines={1} adjustsFontSizeToFit>Your Daily Print</Text>
      <View style={s.preview} onLayout={e => setBox(e.nativeEvent.layout)}>
        {failed ? <Button title="Couldn’t make print. Retry" onPress={retry} /> : sets.map((list, i) => {
          const on = i === +poster;
          return (
            <View key={i} pointerEvents="none" accessible={on} accessibilityRole="image"
              accessibilityLabel={i ? `${shot.prompt}, ${ordinal(shot.rank)}` : `Ticket, ${ordinal(replay.rank)} overall`}
              accessibilityElementsHidden={!on} importantForAccessibility={on ? 'yes' : 'no-hide-descendants'}
              style={on ? [s.shown, shadow, { opacity: box.width ? 1 : 0, left: (box.width - W) / 2, top: (box.height - H) / 2,
                borderRadius: radius.tile / k, transform: [{ scale: k }] }] : s.off}>
              <View style={[s.clip, { borderRadius: radius.tile / k }]}>
                <Artwork {...{ replay, username }} photos={list} poster={!!i} ref={i ? big : ticket} failed={() => setFailed(true)}
                  ready={id => {
                    displayed.current[i].add(id);
                    if (displayed.current[i].size === list.length) setReady(was => was.map((v, j) => v || j === i));
                  }} />
              </View>
            </View>
          );
        })}
      </View>
      <View style={[s.choice, { backgroundColor: colors.fill }]}>
        {['Ticket', 'Poster'].map((title, i) => (
          <Press key={title} disabled={busy} accessibilityState={{ selected: !!i === poster }} onPress={() => choose(!!i)}
            style={[s.chip, !!i === poster && { backgroundColor: colors.text }]}>
            <Text variant="button" color={!!i === poster ? 'bg' : 'text'}>{title}</Text>
          </Press>
        ))}
      </View>
      <View style={s.actions}>
        <Press accessibilityLabel="Watch again" style={[s.icon, { backgroundColor: colors.fill }]} onPress={restart} disabled={busy}>
          <SymbolView name="arrow.counterclockwise" tintColor={colors.text} size={22} />
        </Press>
        <Button title="Share results" onPress={share} disabled={!ready[+poster] || busy} style={s.grow} />
        <Press accessibilityLabel={`Save to ${SAVED_TO}`} style={[s.icon, { backgroundColor: colors.fill }]} onPress={() => void send(true)} disabled={!ready[+poster] || busy}>
          <SymbolView name="arrow.down.to.line" tintColor={colors.text} size={22} />
        </Press>
      </View>
      <Button title="Done" variant="grey" onPress={close} style={s.done} />
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, alignItems: 'center', gap: space.l, paddingTop: space.l },
  grow: { flex: 1 },
  preview: { flex: 1, justifyContent: 'center', alignItems: 'center', width: '100%' },
  shown: { position: 'absolute', width: W, height: H, backgroundColor: paper },
  clip: { flex: 1, overflow: 'hidden' },
  choice: { flexDirection: 'row', borderRadius: radius.pill, padding: 3 },
  chip: { paddingHorizontal: space.xl, height: 44, borderRadius: radius.pill, justifyContent: 'center' },
  icon: { width: control.main, height: control.main, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill },
  actions: { flexDirection: 'row', gap: space.s },
  done: { alignSelf: 'stretch' },
  off: { position: 'absolute', left: -720, top: 0 },
  art: { width: 360, height: 640, paddingHorizontal: 24, paddingVertical: 34 },
  paper: { flex: 1, borderRadius: 16, backgroundColor: paper, padding: 20, gap: 10, justifyContent: 'space-between' },
  label: { fontFamily: fonts.title, fontSize: 13, color: ink },
  right: { flex: 1, textAlign: 'right' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  strip: { flexDirection: 'row', height: 146, gap: 6 },
  photo: { flex: 1, borderRadius: 8 },
  big: { fontFamily: fonts.display, fontSize: 98, lineHeight: 133, marginTop: -26, marginBottom: -14, color: ink, letterSpacing: -4 },
  title: { fontFamily: fonts.title, fontSize: 27, color: paper },
  rule: { height: 2, backgroundColor: orange, marginVertical: 20 },
  name: { fontFamily: fonts.title, fontSize: 16, flex: 1, color: ink },
  amount: { fontFamily: fonts.display, fontSize: 18, color: ink },
  dash: { borderTopWidth: 1, borderStyle: 'dashed', borderColor: light.textMuted },
  notch: { position: 'absolute', top: -12, width: 24, height: 24, borderRadius: 12, backgroundColor: orange },
  barcode: { height: 24, flexDirection: 'row', justifyContent: 'space-between' },
});
