import { CameraView, useCameraPermissions, useMicrophonePermissions, type CameraType } from 'expo-camera';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { useIsFocused } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, AppState, Linking, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-screens/experimental';

import { ClipPreview, ClipStack } from '@/components/camera/Clips';
import { MAX_CLIP_S, Shutter } from '@/components/camera/Shutter';
import { Billing, Glow, Grain, Poster, Shade } from '@/components/film';
import { Glass, GlassButton } from '@/components/Glass';
import { BigWords, Button, Countdown, Text } from '@/components/ui';
import { genre } from '@/data/mock';
import { useStore } from '@/data/store';
import { holdAudio, shutter } from '@/lib/feedback';
import { FIXED_MAX_SCALE, motion, OnVideo, radius, space, videoChrome } from '@/theme';

const STACK_W = 48;
const SIDE = 52; // the slots either side of the shutter

export default function CameraScreen() {
  const { clips, addClip, removeClip, demo } = useStore();
  const { width, height, fontScale } = useWindowDimensions();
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
  const [viewing, setViewing] = useState(false);

  const live = focused && appState === 'active';
  // The camera stays mounted and is switched off instead: it runs only while this tab is on screen, the app is in
  // front and no take is open. A clip that is still finishing keeps it on, because stopping mid-recording loses the clip.
  const cameraOn = !!cam?.granted && !noCamera && ((live && !viewing) || recording);
  const canRecord = !!mic && (mic.granted || mic.canAskAgain);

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

  // "Leave this tab and come back": leaving clears the failure, so coming back mounts the camera afresh.
  useEffect(() => {
    if (!live) setStartFailed(false);
  }, [live]);

  // A running camera with a microphone owns the audio session. While it does, the shutter sample plays without
  // re-setting the session under it; ambient comes back when the camera stops.
  useEffect(() => {
    holdAudio('camera', cameraOn);
    return () => holdAudio('camera', false);
  }, [cameraOn]);

  const onReady = () => {
    setReady(true);
    camera.current?.getAvailableLensesAsync().then((lenses) => setNoCamera(lenses.length === 0), () => {});
  };

  const takePhoto = async () => {
    if (busy.current) return; // one exposure at a time; the next tap after it lands is taken
    busy.current = true;
    shutter();
    try {
      // Our recorded shutter is the sound of a photo here, so the system's is turned off.
      const photo = await camera.current?.takePictureAsync({ shutterSound: false });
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
    if (recording) return;
    holding.current = true;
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

  // Released (or interrupted) before the camera had started: stop now that it has.
  const onProgress = () => {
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

  // No viewfinder to show: say why, and what still works.
  const problem = !cam.granted
    ? cam.canAskAgain
      ? { words: ['lights.', 'camera.'], line: 'rushes uses your camera for photos, and your microphone for the sound in clips.', main: 'Allow camera', act: allow }
      : { words: ['no', 'camera.'], line: 'turn on Camera in Settings to film here. you can still add photos and videos from your library.', main: 'Open Settings', act: Linking.openSettings }
    : noCamera
      ? { words: ['no', 'camera', 'here.'], line: "this device doesn't have one. add today's photos and videos from your library instead.", main: 'Add from library', act: pick }
      : startFailed
        ? { words: ['camera', 'stalled.'], line: "it didn't start. leave this tab and come back, or add from your library.", main: 'Add from library', act: pick }
        : null;

  const fanWidth = Math.round(Math.min(170, Math.max(84, height * 0.16)));
  const moment = demo.momentEndsAt !== null && (
    <Glass style={s.pill}>
      <Text variant="subhead" maxFontSizeMultiplier={FIXED_MAX_SCALE} style={s.bold}>
        film now
      </Text>
      <Countdown to={demo.momentEndsAt} size={17} />
    </Glass>
  );

  return (
    <OnVideo>
      <View style={s.root}>
        {cam.granted && !noCamera && !startFailed && (
          <CameraView
            ref={camera}
            style={StyleSheet.absoluteFill}
            active={cameraOn}
            facing={facing}
            mode={mic?.granted ? 'video' : 'picture'}
            mirror={facing === 'front'}
            onCameraReady={onReady}
            onMountError={() => setStartFailed(true)}
            onRecordingProgress={onProgress}
          />
        )}

        {problem ? (
          <>
            <Glow size={width * 1.5} style={[s.glow, { left: -width * 0.25, top: height * 0.02 }]} />
            <Grain />
            <SafeAreaView edges={{ top: true, bottom: true }} style={s.chrome}>
              <ScrollView contentContainerStyle={s.ask}>
                <View style={s.top}>{moment}</View>
                {/* What is in the can so far; with nothing shot yet, the first take's poster waiting for its picture. At
                    the accessibility text sizes the words need the room, and the glow has it to itself. */}
                <View style={s.fan}>
                  {fontScale < 1.5 && (
                    <View>
                      {!clips.length && (
                        <Poster style={[s.waiting, { width: fanWidth }]}>
                          <Image source={genre.roast.poster} blurRadius={30} contentFit="cover" style={StyleSheet.absoluteFill} />
                          <Shade />
                          <Billing size={Math.round(fanWidth * 0.16)} color="bulb" accessibilityElementsHidden style={s.waitingTake}>
                            Take 1
                          </Billing>
                        </Poster>
                      )}
                      <ClipStack clips={clips} width={fanWidth} from={{ x: 0, y: fanWidth * 0.5, scale: 1.3 }} onOpen={() => setViewing(true)} />
                    </View>
                  )}
                </View>
                <View style={s.askText}>
                  <BigWords words={problem.words} />
                  <Text color="textMuted">{problem.line}</Text>
                </View>
                {/* In the scroll, not pinned under it: at the largest text sizes the line would run under a pinned button. */}
                <View style={s.askButtons}>
                  <Button title={problem.main} onPress={problem.act} />
                  {!cam.granted && !cam.canAskAgain && <Button variant="quiet" title="Add from library" onPress={pick} />}
                </View>
              </ScrollView>
            </SafeAreaView>
          </>
        ) : (
          <>
            <Shade from="top" height={150} />
            {/* Solid by the time it reaches the controls, so they stay readable over a white wall. */}
            <Shade height="42%" />
            <SafeAreaView edges={{ top: true, bottom: true }} style={s.chrome}>
              <View style={s.top}>
                <View style={s.topRow}>
                  <View style={s.side} />
                  {moment}
                  <View style={s.side}>{!recording && <GlassButton label="Add from library" icon="photo.on.rectangle" onPress={pick} />}</View>
                </View>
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

              <View style={s.bottom}>
                {/* The slate: the take about to be shot. Red while it is rolling. */}
                <Billing
                  size={24}
                  color={recording ? 'red' : 'bulb'}
                  accessibilityLabel={recording ? `Recording take ${clips.length + 1}` : `Take ${clips.length + 1}`}
                >
                  {`Take ${clips.length + 1}`}
                </Billing>
                <View style={s.controls}>
                  <Animated.View style={[s.side, s.fade, { opacity: recording ? 0 : 1, pointerEvents: recording ? 'none' : 'auto' }]}>
                    <ClipStack
                      clips={clips}
                      width={STACK_W}
                      // From the middle of the viewfinder, about as large as the photo looked there.
                      from={{ x: width / 2 - space.xxl - SIDE / 2, y: -height * 0.36, scale: (width * 0.6) / STACK_W }}
                      onOpen={() => setViewing(true)}
                    />
                  </Animated.View>
                  <Shutter
                    recording={recording}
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
              </View>
            </SafeAreaView>
          </>
        )}

        {viewing && clips.length > 0 && (
          <ClipPreview
            clips={clips}
            onClose={() => setViewing(false)}
            onDelete={(clip) => {
              removeClip(clip.id);
              setViewing(false);
            }}
          />
        )}
      </View>
    </OnVideo>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: videoChrome.bg },
  chrome: { flex: 1, justifyContent: 'space-between' },
  glow: { position: 'absolute' },
  top: { alignItems: 'center', gap: space.s, paddingTop: space.s, paddingHorizontal: space.side },
  // Inset to the controls' margin, so the library button sits straight above the flip button.
  topRow: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.xxl - space.side },
  pill: {
    flexDirection: 'row', alignItems: 'baseline', gap: space.s, minHeight: 44,
    paddingHorizontal: space.l, paddingVertical: space.m, borderRadius: radius.pill,
  },
  bold: { fontWeight: '600' },
  notice: { alignSelf: 'stretch', borderRadius: radius.card, paddingTop: space.m, paddingHorizontal: space.l, paddingBottom: space.xs },
  noticeText: { gap: space.xs },
  noticeButton: { alignSelf: 'flex-start', paddingHorizontal: 0 },
  bottom: { alignItems: 'center', gap: space.m, paddingBottom: space.xl },
  controls: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.xxl },
  side: { width: SIDE, minHeight: SIDE, alignItems: 'center', justifyContent: 'center' },
  fade: { transitionProperty: 'opacity', transitionDuration: motion.swapMs },
  ask: { flexGrow: 1 },
  // Tight enough that the moment's pill fits above on an iPhone SE without pushing the button under the tab bar.
  fan: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: space.m },
  waiting: { position: 'absolute' },
  waitingTake: { position: 'absolute', left: space.s, bottom: space.s },
  askText: { gap: space.m, paddingHorizontal: space.side, paddingBottom: space.xl },
  askButtons: { paddingHorizontal: space.side, paddingTop: space.m, paddingBottom: space.l },
});
