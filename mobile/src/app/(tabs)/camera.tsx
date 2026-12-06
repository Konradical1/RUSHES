import { CameraView, useCameraPermissions, useMicrophonePermissions, type CameraType } from 'expo-camera';
import { Image } from 'expo-image';
import { useIsFocused } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, AppState, Linking, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-screens/experimental';

import { ClipPreview, ClipStack } from '@/components/camera/Clips';
import { MAX_CLIP_S, MAX_LOCKED_S, Shutter } from '@/components/camera/Shutter';
import { Caps, Glow, Grain, Poster, Shade } from '@/components/film';
import { Glass, GlassButton } from '@/components/Glass';
import { BigWords, Button, Text } from '@/components/ui';
import { useStore } from '@/data/store';
import { holdAudio, lock, shutter } from '@/lib/feedback';
import { FIXED_MAX_SCALE, motion, OnVideo, radius, space, videoChrome } from '@/theme';

const STACK_W = 48;
const SIDE = 52; // the slots either side of the shutter

export default function CameraScreen() {
  const { clips, addClip, addFromRoll, removeClip, roll, genres, error, clearError } = useStore();
  const { width, height, fontScale } = useWindowDimensions();
  const [cam, requestCam, getCam] = useCameraPermissions();
  const [mic, requestMic, getMic] = useMicrophonePermissions();
  const camera = useRef<CameraView>(null);
  const holding = useRef(false);
  const busy = useRef(false);
  const focused = useIsFocused();
  const [appState, setAppState] = useState(AppState.currentState);
  const [facing, setFacing] = useState<CameraType>('back');
  const [ready, setReady] = useState(false);
  const [noCamera, setNoCamera] = useState(false);
  const [startFailed, setStartFailed] = useState(false);
  const [recording, setRecording] = useState(false);
  const [locked, setLocked] = useState(false);
  const lockedRef = useRef(false);
  const heldLimit = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [viewing, setViewing] = useState(false);

  const live = focused && appState === 'active';
  // The camera stays mounted and is switched off instead: it runs only while this tab is on screen, the app is in
  // front and no clip is open. A clip that is still finishing keeps it on, because stopping mid-recording loses the clip.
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

  // A capture goes to Photos, where the roll (and so tonight's reel) picks it up. Saving it can fail on its own
  // (no Photos access, a full phone): the store says so in `error`, shown at the top here.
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
    // Recorded up to the locked limit; a clip still held at 15 s is stopped here, a locked one runs on to 60 s.
    heldLimit.current = setTimeout(() => !lockedRef.current && camera.current?.stopRecording(), MAX_CLIP_S * 1000);
    try {
      const clip = await camera.current?.recordAsync({ maxDuration: MAX_LOCKED_S, progressUpdateInterval: 0.25 });
      if (clip) addClip({ uri: clip.uri, kind: 'video' });
    } catch {
      Alert.alert("That clip didn't save", 'Try again.');
    } finally {
      clearTimeout(heldLimit.current);
      holding.current = false;
      lockedRef.current = false;
      setLocked(false);
      setRecording(false);
    }
  };

  const endClip = () => {
    if (lockedRef.current) return; // locked: only Stop ends it
    holding.current = false;
    camera.current?.stopRecording();
  };

  // Slid onto the lock: the finger can let go and the clip keeps rolling until Stop.
  const lockClip = () => {
    lockedRef.current = true;
    setLocked(true);
    lock();
  };

  const stopClip = () => {
    lockedRef.current = false;
    holding.current = false;
    camera.current?.stopRecording();
  };

  // Released (or interrupted) before the camera had started: stop now that it has.
  const onProgress = () => {
    if (!holding.current || !live) camera.current?.stopRecording();
  };

  const allow = async () => {
    const res = await requestCam();
    if (res.granted && mic && !mic.granted && mic.canAskAgain) await requestMic();
  };

  if (!cam) return <View style={s.root} />;

  // No viewfinder to show: say why. The reel still has the photos and videos already on the phone.
  const problem = !cam.granted
    ? cam.canAskAgain
      ? { words: ['lights.', 'camera.'], line: 'rushes uses your camera for photos, and your microphone for the sound in clips. they go to your Photos.', main: 'Allow camera', act: allow }
      : { words: ['no', 'camera.'], line: 'turn on Camera in Settings to film here. your reel still uses the photos and videos already on your phone.', main: 'Open Settings', act: Linking.openSettings }
    : noCamera
      ? { words: ['no', 'camera', 'here.'], line: "this device doesn't have one. your reel uses the photos and videos already on it." }
      : startFailed
        ? { words: ['camera', 'stalled.'], line: "it didn't start. leave this tab and come back." }
        : null;

  // One line at the top over the viewfinder, most pressing first: something failed, captures cannot reach Photos, no microphone.
  const notice = error
    ? { title: error, line: null, button: 'OK', act: clearError }
    : roll.access === 'none'
      ? { title: 'clips are saved to your Photos.', line: 'turn on Photos access in Settings so they go in your reel.', button: 'Open Settings', act: Linking.openSettings }
      : roll.access === 'undetermined'
        ? { title: 'clips are saved to your Photos.', line: 'allow Photos so they go in your reel.', button: 'Allow Photos', act: roll.askAccess }
        : mic && !mic.granted && !mic.canAskAgain
          ? { title: 'holding to record needs the microphone.', line: 'photos still work. turn on Microphone in Settings.', button: 'Open Settings', act: Linking.openSettings }
          : null;

  const fanWidth = Math.round(Math.min(170, Math.max(84, height * 0.16)));
  const cover = genres.find((g) => g.poster)?.poster; // a style's poster, blurred, stands in for the first clip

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
                {/* Today's clips so far; with none yet, the first clip's poster waiting for its picture. At the
                    accessibility text sizes the words need the room, and the glow has it to itself. */}
                <View style={s.fan}>
                  {fontScale < 1.5 && (
                    <View>
                      {!clips.length && (
                        <Poster style={[s.waiting, { width: fanWidth }]}>
                          {cover != null && <Image source={cover} blurRadius={30} contentFit="cover" style={StyleSheet.absoluteFill} />}
                          <Shade />
                          <Caps size={Math.round(fanWidth * 0.16)} color="bulb" accessibilityElementsHidden style={s.waitingClip}>
                            clip 1
                          </Caps>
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
                {problem.main && problem.act && (
                  <View style={s.askButtons}>
                    <Button title={problem.main} onPress={problem.act} />
                  </View>
                )}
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
                {/* Any day's photos and videos join today's reel. Hidden while a clip rolls. */}
                {!recording && (
                  <View style={s.addRow}>
                    <GlassButton label="Add photos and videos from any day" title="Add photos" icon="photo.badge.plus" onPress={addFromRoll} />
                  </View>
                )}
                {notice && (
                  <Glass style={s.notice}>
                    <View style={s.noticeText}>
                      <Text variant="subhead" maxFontSizeMultiplier={FIXED_MAX_SCALE} accessibilityRole={error ? 'alert' : undefined} style={s.bold}>
                        {notice.title}
                      </Text>
                      {notice.line && (
                        <Text variant="subhead" color="textMuted" maxFontSizeMultiplier={FIXED_MAX_SCALE}>
                          {notice.line}
                        </Text>
                      )}
                    </View>
                    <Button variant="quiet" title={notice.button} onPress={notice.act} style={s.noticeButton} />
                  </Glass>
                )}
              </View>

              <View style={s.bottom}>
                {/* The clip about to be shot. Red while it is rolling. */}
                <Caps
                  size={24}
                  color={recording ? 'red' : 'bulb'}
                  accessibilityLabel={recording ? `Recording clip ${clips.length + 1}` : `Clip ${clips.length + 1}`}
                >
                  {`clip ${clips.length + 1}`}
                </Caps>
                <View style={s.controls}>
                  <Animated.View style={[s.side, fade, { opacity: recording ? 0 : 1, pointerEvents: recording ? 'none' : 'auto' }]}>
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
                    locked={locked}
                    canRecord={canRecord}
                    disabled={!ready}
                    // The lock sits over the clip stack's slot, which is hidden while recording.
                    reach={width / 2 - space.xxl - SIDE / 2}
                    onPhoto={takePhoto}
                    onHoldStart={startClip}
                    onHoldEnd={endClip}
                    onLock={lockClip}
                    onStop={stopClip}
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

// A CSS transition: outside StyleSheet.create, whose types do not know Reanimated's transition props.
const fade = { transitionProperty: 'opacity', transitionDuration: motion.swapMs } as const;

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: videoChrome.bg },
  chrome: { flex: 1, justifyContent: 'space-between' },
  glow: { position: 'absolute' },
  top: { alignItems: 'center', gap: space.s, paddingTop: space.s, paddingHorizontal: space.side },
  addRow: { alignSelf: 'stretch', flexDirection: 'row', justifyContent: 'flex-end' },
  bold: { fontWeight: '600' },
  notice: { alignSelf: 'stretch', borderRadius: radius.card, paddingTop: space.m, paddingHorizontal: space.l, paddingBottom: space.xs },
  noticeText: { gap: space.xs },
  noticeButton: { alignSelf: 'flex-start', paddingHorizontal: 0 },
  bottom: { alignItems: 'center', gap: space.m, paddingBottom: space.xl },
  controls: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.xxl },
  side: { width: SIDE, minHeight: SIDE, alignItems: 'center', justifyContent: 'center' },
  ask: { flexGrow: 1 },
  fan: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: space.m },
  waiting: { position: 'absolute' },
  waitingClip: { position: 'absolute', left: space.s, bottom: space.s },
  askText: { gap: space.m, paddingHorizontal: space.side, paddingBottom: space.xl },
  askButtons: { paddingHorizontal: space.side, paddingTop: space.m, paddingBottom: space.l },
});
