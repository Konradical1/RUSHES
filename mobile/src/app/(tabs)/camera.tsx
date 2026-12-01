import { CameraView, useCameraPermissions, useMicrophonePermissions, type CameraType, type RecordingProgress } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import { LinearGradient } from 'expo-linear-gradient';
import { useIsFocused } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useEffect, useRef, useState } from 'react';
import { Alert, AppState, Linking, ScrollView, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-screens/experimental';

import { ClipPreview, ClipStrip } from '@/components/camera/Clips';
import { MAX_CLIP_S, Shutter } from '@/components/camera/Shutter';
import { Glass, GlassButton } from '@/components/Glass';
import { BigWords, Button, Countdown, Text } from '@/components/ui';
import { useStore } from '@/data/store';
import type { Clip } from '@/data/types';
import { tap } from '@/lib/feedback';
import { FIXED_MAX_SCALE, motion, OnVideo, radius, space, videoChrome } from '@/theme';

export default function CameraScreen() {
  const { clips, addClip, removeClip, demo } = useStore();
  const [cam, requestCam, getCam] = useCameraPermissions();
  const [mic, requestMic, getMic] = useMicrophonePermissions();
  const camera = useRef<CameraView>(null);
  const holding = useRef(false);
  const busy = useRef(false);
  const picking = useRef(false);
  const focused = useIsFocused();
  const [appState, setAppState] = useState(AppState.currentState);
  const [facing, setFacing] = useState<CameraType>('back');
  const [ready, setReady] = useState(false);
  const [noCamera, setNoCamera] = useState(false);
  const [startFailed, setStartFailed] = useState(false);
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [viewing, setViewing] = useState<Clip | null>(null);

  const live = focused && appState === 'active';
  // One preview at a time: only while this tab is on screen and the app is in front. A clip that is
  // still finishing keeps it mounted, because unmounting mid-recording throws the clip away.
  const previewOn = !!cam?.granted && ((live && !viewing) || recording);
  const canRecord = !noCamera && !!mic && (mic.granted || mic.canAskAgain);

  useEffect(() => {
    const sub = AppState.addEventListener('change', setAppState);
    return () => sub.remove();
  }, []);

  // Coming back from Settings: read the switches again.
  useEffect(() => {
    if (appState === 'active') {
      getCam();
      getMic();
    }
  }, [appState, getCam, getMic]);

  // A call, alarm, lock, Control Center or a tab switch ends the clip; recordAsync then resolves with what was shot.
  useEffect(() => {
    if (!live && recording) camera.current?.stopRecording();
  }, [live, recording]);

  useEffect(() => {
    if (!previewOn) {
      setReady(false);
      setStartFailed(false);
    }
  }, [previewOn]);

  const onReady = () => {
    setReady(true);
    camera.current?.getAvailableLensesAsync().then((lenses) => setNoCamera(lenses.length === 0), () => {});
  };

  const takePhoto = async () => {
    if (!ready || busy.current) return;
    busy.current = true;
    tap();
    try {
      // The system shutter sound: our own click would switch the audio session under the camera's mic.
      const photo = await camera.current?.takePictureAsync();
      if (photo) addClip({ uri: photo.uri, kind: 'photo' });
    } catch {
      Alert.alert("That photo didn't save", 'Try again.');
    } finally {
      busy.current = false;
    }
  };

  const startClip = async () => {
    if (!mic?.granted) {
      await requestMic(); // the first hold asks; the next one records
      return;
    }
    if (!ready || recording) return;
    holding.current = true;
    tap();
    setSeconds(0);
    setRecording(true);
    try {
      const clip = await camera.current?.recordAsync({ maxDuration: MAX_CLIP_S, progressUpdateInterval: 0.25 });
      if (clip) addClip({ uri: clip.uri, kind: 'video' });
    } catch {
      Alert.alert("That clip didn't save", 'Try again.');
    } finally {
      setRecording(false);
    }
  };

  const endClip = () => {
    holding.current = false;
    if (recording) camera.current?.stopRecording();
  };

  const onProgress = ({ duration }: RecordingProgress) => {
    setSeconds(duration);
    // Released (or interrupted) before the camera had started: stop now that it has.
    if (!holding.current || !live) camera.current?.stopRecording();
  };

  const pick = async () => {
    if (picking.current) return;
    picking.current = true;
    try {
      const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images', 'videos'], allowsMultipleSelection: true, exif: true });
      const d = new Date();
      const today = `${d.getFullYear()}:${String(d.getMonth() + 1).padStart(2, '0')}:${String(d.getDate()).padStart(2, '0')}`;
      // EXIF dates are "YYYY:MM:DD hh:mm:ss" in local time. Videos and some screenshots have none: those go in.
      const old = res.assets?.filter((a) => typeof a.exif?.DateTimeOriginal === 'string' && !a.exif.DateTimeOriginal.startsWith(today)) ?? [];
      res.assets?.forEach((a) => !old.includes(a) && addClip({ uri: a.uri, kind: a.type === 'video' ? 'video' : 'photo' }));
      if (old.length) Alert.alert("Only today's photos go in", `${old.length === 1 ? '1 photo was' : `${old.length} photos were`} shot on another day.`);
    } catch {
      Alert.alert("Your library didn't open", 'Try again.');
    } finally {
      picking.current = false;
    }
  };

  const allow = async () => {
    const res = await requestCam();
    if (res.granted && mic && !mic.granted && mic.canAskAgain) await requestMic();
  };

  if (!cam) return <View style={s.root} />;

  if (!cam.granted) {
    const denied = !cam.canAskAgain;
    return (
      <OnVideo>
        <View style={s.root}>
          <SafeAreaView edges={{ top: true, bottom: true }} style={s.chrome}>
            <ScrollView contentContainerStyle={s.ask}>
              <View style={s.top}>
                <MomentPill endsAt={demo.momentEndsAt} />
              </View>
              <View style={s.askText}>
                <BigWords words={denied ? ['no', 'camera.'] : ['lights.', 'camera.']} />
                <Text color="textMuted">
                  {denied
                    ? 'turn on Camera in Settings to film here. you can still add photos and videos from your library.'
                    : 'rushes uses your camera for photos, and your microphone for the sound in clips.'}
                </Text>
              </View>
            </ScrollView>
            <View style={s.askButtons}>
              <Button title={denied ? 'Open Settings' : 'Allow camera'} onPress={denied ? Linking.openSettings : allow} />
              {denied && <Button variant="quiet" title="Add from library" onPress={pick} />}
            </View>
          </SafeAreaView>
        </View>
      </OnVideo>
    );
  }

  return (
    <OnVideo>
      <View style={s.root}>
        {previewOn && (
          <CameraView
            ref={camera}
            style={StyleSheet.absoluteFill}
            facing={facing}
            mode={mic?.granted ? 'video' : 'picture'}
            mirror={facing === 'front'}
            onCameraReady={onReady}
            onMountError={() => setStartFailed(true)}
            onRecordingProgress={onProgress}
          />
        )}
        <LinearGradient colors={[`${videoChrome.bg}99`, `${videoChrome.bg}00`]} style={s.scrimTop} />
        {/* Solid by the time it reaches the strip, so its words stay readable over a white wall. */}
        <LinearGradient colors={[`${videoChrome.bg}00`, `${videoChrome.bg}E6`]} locations={[0, 0.25]} style={s.scrimBottom} />

        <SafeAreaView edges={{ top: true, bottom: true }} style={s.chrome}>
          <View style={s.top}>
            <MomentPill endsAt={demo.momentEndsAt} />
            {mic && !mic.granted && !mic.canAskAgain && (
              <Glass style={s.notice}>
                <View style={s.noticeText}>
                  <Text variant="subhead" maxFontSizeMultiplier={FIXED_MAX_SCALE} style={s.bold}>
                    holding to record needs the microphone.
                  </Text>
                  <Text variant="subhead" color="textMuted" maxFontSizeMultiplier={FIXED_MAX_SCALE}>
                    photos still work. turn on Microphone in Settings.
                  </Text>
                </View>
                <Button variant="quiet" title="Open Settings" onPress={Linking.openSettings} style={s.noticeButton} />
              </Glass>
            )}
          </View>

          <View style={s.middle}>
            {(noCamera || startFailed) && (
              <View accessible style={s.problem}>
                <SymbolView name="video.slash" size={28} tintColor={videoChrome.textMuted} />
                <Text variant="subhead" color="textMuted" maxFontSizeMultiplier={FIXED_MAX_SCALE} style={s.centered}>
                  {noCamera ? 'no camera on this device.' : "the camera didn't start. leave this tab and come back."}
                </Text>
              </View>
            )}
          </View>

          <Animated.View
            style={{
              opacity: recording ? 0 : 1, pointerEvents: recording ? 'none' : 'auto',
              transitionProperty: 'opacity', transitionDuration: motion.fadeMs,
            }}
          >
            <ClipStrip
              clips={clips}
              emptyText={`nothing yet today. tap for a photo${canRecord ? ', hold for a clip' : ''}.`}
              onOpen={setViewing}
            />
          </Animated.View>

          <View style={s.controls}>
            <View style={s.side}>
              {!recording && <GlassButton label="Add from library" icon="photo.on.rectangle" onPress={pick} />}
            </View>
            <Shutter
              recording={recording}
              seconds={seconds}
              canRecord={canRecord}
              disabled={!ready}
              onPhoto={takePhoto}
              onHoldStart={startClip}
              onHoldEnd={endClip}
            />
            <View style={s.side}>
              {!recording && (
                <GlassButton
                  label="Flip camera"
                  icon="arrow.triangle.2.circlepath.camera"
                  onPress={() => setFacing((f) => (f === 'back' ? 'front' : 'back'))}
                />
              )}
            </View>
          </View>
        </SafeAreaView>

        {viewing && (
          <ClipPreview
            clip={viewing}
            onClose={() => setViewing(null)}
            onDelete={() => {
              removeClip(viewing.id);
              setViewing(null);
            }}
          />
        )}
      </View>
    </OnVideo>
  );
}

/** "The moment": "film now" and the time left while demo.momentEndsAt is set; the store clears it at zero. */
function MomentPill({ endsAt }: { endsAt: number | null }) {
  if (endsAt === null) return null;
  return (
    <Glass style={s.pill}>
      <Text variant="subhead" maxFontSizeMultiplier={FIXED_MAX_SCALE} style={s.bold}>
        film now
      </Text>
      <Countdown to={endsAt} size={17} />
    </Glass>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: videoChrome.bg },
  chrome: { flex: 1 },
  scrimTop: { position: 'absolute', top: 0, left: 0, right: 0, height: 140, pointerEvents: 'none' },
  scrimBottom: { position: 'absolute', bottom: 0, left: 0, right: 0, height: '50%', pointerEvents: 'none' },
  top: { alignItems: 'center', gap: space.s, paddingTop: space.s, paddingHorizontal: space.side },
  pill: {
    flexDirection: 'row', alignItems: 'baseline', gap: space.s, minHeight: 44,
    paddingHorizontal: space.l, paddingVertical: space.m, borderRadius: radius.pill,
  },
  bold: { fontWeight: '600' },
  notice: { alignSelf: 'stretch', borderRadius: radius.card, paddingTop: space.m, paddingHorizontal: space.l, paddingBottom: space.xs },
  noticeText: { gap: space.xs },
  noticeButton: { alignSelf: 'flex-start', paddingHorizontal: 0 },
  middle: { flex: 1, justifyContent: 'center', paddingHorizontal: space.side },
  problem: { alignItems: 'center', gap: space.s },
  centered: { textAlign: 'center' },
  controls: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: space.xxl, paddingTop: space.l, paddingBottom: space.xl,
  },
  side: { width: 52, height: 52 },
  ask: { flexGrow: 1, justifyContent: 'space-between' },
  askText: { gap: space.m, paddingHorizontal: space.side, paddingTop: space.xxl, paddingBottom: space.xl },
  askButtons: { paddingHorizontal: space.side, paddingTop: space.m, paddingBottom: space.l },
});
