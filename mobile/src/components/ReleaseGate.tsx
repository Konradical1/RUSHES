import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, AppState, Linking, Modal, Platform, View } from 'react-native';
import Photos from '../../modules/photos';
import { updateFor, type Release } from '@/lib/release';
import { configured, supabase } from '@/lib/supabase';
import { space, useTheme } from '@/theme';
import { Wordmark } from './brand';
import { Button, Text } from './ui';

const store = 'https://apps.apple.com/app/id6842667731';
export function ReleaseGate() {
  const { colors } = useTheme();
  const [notice, set] = useState<{ required: boolean; key: string } | null>(null);
  const generation = useRef(0);
  const check = useCallback(async () => {
    const seq = ++generation.current;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    const { data, error } = await Promise.resolve(supabase.rpc('rushes_ios_release').abortSignal(controller.signal))
      .finally(() => clearTimeout(timeout));
    if (error) return; // no fresh policy on launch means no gate
    const decision = updateFor(Photos.app, data);
    const key = 'rushes.later.' + (data as Release | null)?.latest;
    const skipped = decision === 'optional' && await AsyncStorage.getItem(key);
    if (seq === generation.current) set(decision && !skipped ? { required: decision === 'required', key } : null);
  }, []);
  useEffect(() => {
    if (Platform.OS !== 'ios' || !configured) return;
    const refresh = () => { void check().catch(() => {}); };
    refresh();
    const sub = AppState.addEventListener('change', s => { if (s === 'active') refresh(); });
    return () => { sub.remove(); generation.current++; };
  }, [check]);
  if (!notice) return null;
  const later = () => {
    if (notice.required) return;
    void AsyncStorage.setItem(notice.key, '1').catch(() => {});
    set(null);
  };
  return <Modal animationType="fade" onRequestClose={later}>
    <View style={{ flex: 1, justifyContent: 'center', backgroundColor: colors.bg, gap: space.l, padding: space.xl }}>
      <Wordmark width={126} ink={colors.accent} />
      <Text variant="hero">{notice.required ? 'Update to keep playing' : 'A new build is ready'}</Text>
      <Text color="textMuted">{notice.required ? 'This version can no longer play the current contest. Get the latest RUSHES to continue.' : 'Get the newest features and fixes. Your shots and scores stay with your account.'}</Text>
      <Button title="Open App Store" onPress={() => Linking.openURL(store).catch(() => Alert.alert('Open the App Store and search for RUSHES.'))} />
      <Button variant="quiet" title={notice.required ? 'Check again' : 'Later'} onPress={notice.required ? () => check().catch(() => {}) : later} />
    </View>
  </Modal>;
}
