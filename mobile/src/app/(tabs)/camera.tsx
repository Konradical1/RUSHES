import AsyncStorage from '@react-native-async-storage/async-storage';
import { CameraView, useCameraPermissions, useMicrophonePermissions, type CameraType, type CameraViewProps } from 'expo-camera';
import { Image } from 'expo-image';
import { router, useIsFocused } from 'expo-router';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { Alert, AppState, Linking, Platform, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { GestureDetector, useCompetingGestures, usePinchGesture, useTapGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-screens/experimental';

import Photos from '../../../modules/photos';
import { ClipPreview, ClipStack } from '@/components/camera/Clips';
import { MAX_CLIP_S, MAX_LOCKED_S, Shutter } from '@/components/camera/Shutter';
import { Caps, Glow, Grain, Poster, Shade } from '@/components/film';
import { Glass, GlassButton } from '@/components/Glass';
import { aimed } from '@/components/home/still';
import { BigWords, Button, Text } from '@/components/ui';
import { useContest } from '@/data/contest';
import { useStore } from '@/data/store';
import { holdAudio, lock, select, shutter, tap } from '@/lib/feedback';
import { FIXED_MAX_SCALE, motion, OnVideo, radius, space, videoChrome } from '@/theme';

const STACK_W = 48;
const SIDE = 52; // the slots either side of the shutter
const TAUGHT = 'rushes.camera.taught.v1'; // set once a clip has been filmed: the hold-for-a-clip hint is done
const BLINK = { duration: motion.press.ms / 2, easing: motion.ease }; // half of the photo's 80 ms blink
// expo-camera spreads zoom 0-1 over the lens's range exponentially (1x up to its max), so a pinch that doubles the gap
// between the fingers adds log(2) / ZOOM_SPAN and about doubles the picture.
// ponytail: assumes the lens reaches about 30x; JS can't read its real max. Tune this if a pinch feels fast or slow.
const ZOOM_SPAN = Math.log(30);

// With the microphone in the camera's session iOS silences haptics, the shutter's and every tap's, until told not to.
// ponytail: called as the camera turns on and again once it runs; which call sticks is not checked on a device.
const allowHaptics = () => {
  try {
    Photos.allowHapticsWhileRecording?.();
  } catch {}
};

/** Captures and the reel both live in Photos: with no access, say where to turn it on. */
const photosOff = () =>
  Alert.alert('Turn on Photos', 'RUSHES saves your clips to Photos and makes your reel from them.', [
    { text: 'Not now', style: 'cancel' },
    { text: 'Open Settings', onPress: () => Linking.openSettings() },
  ]);

// The notice speaks in lowercase sentences, the store's failures in sentence case: lower each sentence's first letter
// (a lone capital before a lowercase one), so Photos, Settings and RUSHES keep theirs.
const lower = (text: string) => text.replace(/(^|\. )[A-Z](?=[a-z])/g, (m) => m.toLowerCase());

type ViewfinderProps = CameraViewProps & { camera: RefObject<CameraView | null>; canFlip: boolean; onFlip: () => void };

/**
 * The live picture: pinch to zoom, double-tap to flip. Its own component, so a pinch re-renders only the camera. The
 * shutter and buttons sit over it in their own views, so their touches and VoiceOver actions never reach these.
 */
function Viewfinder({ camera, canFlip, onFlip, facing, ...props }: ViewfinderProps) {
  const [zoom, setZoom] = useState(0);
  const at = useRef(0); // the zoom as last set, read by the gesture between renders
  const from = useRef(0); // the zoom when this pinch began

  // Each camera starts at 1x.
  useEffect(() => {
    at.current = 0;
    setZoom(0);
  }, [facing]);

  const pinch = usePinchGesture({
    runOnJS: true,
    onActivate: () => {
      from.current = at.current;
    },
    onUpdate: (e) => {
      const z = Math.min(1, Math.max(0, from.current + Math.log(e.scale) / ZOOM_SPAN));
      if (z === at.current) return;
      if (z === 0) select(); // back to 1x
      at.current = z;
      setZoom(z);
    },
  });
  // No flipping mid-clip: the Flip button is hidden then too.
  const doubleTap = useTapGesture({
    runOnJS: true,
    numberOfTaps: 2,
    enabled: canFlip,
    onActivate: () => {
      tap(); // the Flip button's haptic
      onFlip();
    },
  });
  const gesture = useCompetingGestures(pinch, doubleTap);

  return (
    <GestureDetector gesture={gesture}>
      <CameraView ref={camera} style={StyleSheet.absoluteFill} facing={facing} zoom={zoom} {...props} />
    </GestureDetector>
  );
}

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
  const [flash, setFlash] = useState(false); // photos fire it; a clip on the back camera keeps the torch on
  const [ready, setReady] = useState(false);
  const [noCamera, setNoCamera] = useState(false);
  const [startFailed, setStartFailed] = useState(false);
  const [recording, setRecording] = useState(false);
  const rolling = useRef(false); // `recording` as it is now, for callbacks that may run a render behind it
  const [locked, setLocked] = useState(false);
  const lockedRef = useRef(false);
  const heldLimit = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [viewing, setViewing] = useState(false);
  const [taught, setTaught] = useState(true); // no hint until the phone says it has not been shown
  const [before, setBefore] = useState(error); // the failure as it stood when the camera came on screen
  const blink = useSharedValue(0);
  const blinkStyle = useAnimatedStyle(() => ({ opacity: blink.get() }));
  // Opened for one of today's shots (Home's "Film something red"): the label says which, and the capture goes back to
  // Home once it is in Photos, where it comes up large to be entered (components/home/still.ts).
  const { words } = useContest();
  const aim = focused ? aimed() : null;
  const backHome = (saved: Promise<void>) => {
    if (aimed()) saved.then(() => router.navigate('/'));
  };

  const live = focused && appState === 'active';
  // The camera stays mounted and is switched off instead: it runs only while this tab is on screen, the app is in
  // front and no clip is open. A clip that is still finishing keeps it on, because stopping mid-recording loses the clip.
  const cameraOn = !!cam?.granted && !noCamera && ((live && !viewing) || recording);
  const canRecord = !!mic && (mic.granted || mic.canAskAgain);

  useEffect(() => {
    const sub = AppState.addEventListener('change', setAppState);
    AsyncStorage.getItem(TAUGHT).then((v) => setTaught(!!v), () => {});
    return () => sub.remove();
  }, []);

  // Failures from other tabs stay on their own screens: one shows here only if it came while the camera was on screen.
  useEffect(() => {
    if (!focused) setBefore(error);
  }, [focused, error]);
  const failure = error !== before ? error : null;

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
    if (cameraOn) allowHaptics();
    return () => holdAudio('camera', false);
  }, [cameraOn]);

  const onReady = () => {
    setReady(true);
    allowHaptics();
    camera.current?.getAvailableLensesAsync().then((lenses) => setNoCamera(lenses.length === 0), () => {});
  };

  // Captures go to Photos: with no way in there is nowhere to keep them, so nothing is taken. Not asked yet, this
  // press asks and the next one takes it. Synchronous, so VoiceOver's record-and-lock still starts before it locks.
  const canSave = () => {
    if (roll.access === 'all' || roll.access === 'limited') return true;
    if (roll.access === 'undetermined') roll.askAccess();
    else photosOff();
    return false;
  };

  // "Add photos" picks from the whole camera roll, but a reel can only use what RUSHES may read: with some photos
  // allowed, a pick outside them would be a blank card. On Android the system photo picker hands over a copy of each,
  // so anything picked can go in.
  const addPhotos = async () => {
    if (Platform.OS === 'android') return void addFromRoll();
    if (roll.access === 'none') return photosOff();
    if (roll.access === 'limited') {
      return Alert.alert('RUSHES can see only some photos', 'To add others, choose more first.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Choose more', onPress: () => roll.pickMore() },
        { text: 'Add photos', onPress: () => addFromRoll() },
      ]);
    }
    if (roll.access === 'all' || (await roll.askAccess()) === 'all') addFromRoll();
  };

  // A capture goes to Photos, where the roll (and so tonight's reel) picks it up. Saving it can still fail on its own
  // (a full phone): the store says so in `error`, shown at the top here.
  const takePhoto = async () => {
    if (busy.current || !canSave()) return; // one exposure at a time; the next tap after it lands is taken
    busy.current = true;
    shutter();
    // A blink of ink over the viewfinder: the photo shows it was taken on the frame of the click, not once it is saved.
    blink.set(withSequence(withTiming(0.6, BLINK), withTiming(0, BLINK)));
    try {
      // Our recorded shutter is the sound of a photo here, so the system's is turned off.
      const photo = await camera.current?.takePictureAsync({ shutterSound: false });
      if (photo) backHome(addClip({ uri: photo.uri, kind: 'photo' }));
    } catch {
      Alert.alert("That photo didn't save", 'Try again.');
    } finally {
      busy.current = false;
    }
  };

  const startClip = async () => {
    if (!canSave()) return;
    if (!mic?.granted) {
      await requestMic(); // the first hold asks; the next one records
      return;
    }
    if (rolling.current) return;
    holding.current = true;
    rolling.current = true;
    setRecording(true);
    // Recorded up to the locked limit; a clip still held at 15 s is stopped here, a locked one runs on to 60 s.
    heldLimit.current = setTimeout(() => !lockedRef.current && camera.current?.stopRecording(), MAX_CLIP_S * 1000);
    try {
      const clip = await camera.current?.recordAsync({ maxDuration: MAX_LOCKED_S, progressUpdateInterval: 0.25 });
      if (clip) {
        backHome(addClip({ uri: clip.uri, kind: 'video' }));
        if (!taught) {
          setTaught(true);
          AsyncStorage.setItem(TAUGHT, '1').catch(() => {});
        }
      }
    } catch {
      Alert.alert("That clip didn't save", 'Try again.');
    } finally {
      clearTimeout(heldLimit.current);
      holding.current = false;
      rolling.current = false;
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

  // Slid onto the lock: the finger can let go and the clip keeps rolling until Stop. A clip that already ended (its
  // 15 s ran out under the finger) or never started (the hold asked for the microphone) has nothing to lock.
  const lockClip = () => {
    if (!rolling.current) return;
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

  const flip = () => setFacing((f) => (f === 'back' ? 'front' : 'back'));

  const allow = async () => {
    const res = await requestCam();
    if (res.granted && mic && !mic.granted && mic.canAskAgain) await requestMic();
  };

  if (!cam) return <View style={s.root} />;

  // No viewfinder to show: say why. The reel still has the photos and videos already on the phone, if it may read them.
  // Android's has only what was shot here and what is added by hand (lib/roll.ts).
  const canRead = roll.access === 'all' || roll.access === 'limited';
  const others = Platform.OS === 'android' ? ' you can still add photos and videos from your phone.' : null;
  const problem = !cam.granted
    ? cam.canAskAgain
      ? { words: ['film', 'your day.'], line: `rushes uses your camera for photos and your microphone for the sound in clips. they go to your ${Platform.OS === 'android' ? 'gallery' : 'Photos'}.`, main: 'Continue', act: allow }
      : { words: ['no', 'camera.'], line: `turn on Camera in Settings to film here.${canRead ? others ?? ' your reel still uses the photos and videos already on your phone.' : ''}`, main: 'Open Settings', act: Linking.openSettings }
    : noCamera
      ? { words: ['no', 'camera', 'here.'], line: `this device doesn't have one.${canRead ? others ?? ' your reel uses the photos and videos already on it.' : ''}` }
      : startFailed
        // Android phones and tablets can have no front camera at all: there Try again goes back to the back one.
        ? { words: ['camera', 'stalled.'], line: "it didn't start.", main: 'Try again', act: () => { setReady(false); setStartFailed(false); if (Platform.OS === 'android') setFacing('back'); } }
        : null;

  // One line at the top, most pressing first: a capture failed, captures cannot reach Photos, no microphone (only
  // with a viewfinder: without one there is nothing to hold).
  const notice = failure
    ? { title: lower(failure), line: null, button: 'OK', act: clearError }
    : roll.access === 'none'
      ? { title: 'clips are saved to your Photos.', line: 'turn on Photos access in Settings so they go in your reel.', button: 'Open Settings', act: Linking.openSettings }
      : roll.access === 'undetermined'
        ? { title: 'clips are saved to your Photos.', line: 'allow Photos so they go in your reel.', button: 'Continue', act: roll.askAccess }
        : !problem && mic && !mic.granted && !mic.canAskAgain
          ? { title: 'holding to record needs the microphone.', line: 'photos still work. turn on Microphone in Settings.', button: 'Open Settings', act: Linking.openSettings }
          : null;

  // Add photos and the notice: over the viewfinder, and over the words when there is none. Touches between them fall
  // through to the viewfinder, so a pinch can start anywhere on the picture.
  const top = (
    <View pointerEvents="box-none" style={s.top}>
      {/* Any day's photos and videos join today's reel. Hidden while a clip rolls. Flash at the top left, as in the
          iPhone's own camera; set before a clip, which keeps the torch on while it rolls. */}
      {!recording && (
        <View style={s.addRow}>
          {!problem && (
            <View style={s.flash}>
              <GlassButton
                label={flash ? 'Flash, on' : 'Flash, off'}
                icon={flash ? 'bolt.fill' : 'bolt.slash.fill'}
                iconColor={flash ? videoChrome.bulb : undefined}
                onPress={() => setFlash((on) => !on)}
              />
            </View>
          )}
          <GlassButton label="Add photos and videos from any day" title="Add photos" icon="photo.badge.plus" onPress={addPhotos} />
        </View>
      )}
      {notice && (
        <Glass style={s.notice}>
          <View style={s.noticeText}>
            <Text variant="subhead" maxFontSizeMultiplier={FIXED_MAX_SCALE} accessibilityRole={failure ? 'alert' : undefined} style={s.bold}>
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
  );

  const fanWidth = Math.round(Math.min(170, Math.max(84, height * 0.16)));
  const cover = genres.find((g) => g.poster)?.poster; // a style's poster, blurred, stands in for the first clip

  return (
    <OnVideo>
      <View style={s.root}>
        {cam.granted && !noCamera && !startFailed && (
          <Viewfinder
            camera={camera}
            canFlip={!recording}
            onFlip={flip}
            active={cameraOn}
            facing={facing}
            mode={mic?.granted ? 'video' : 'picture'}
            mirror={facing === 'front'}
            flash={flash ? 'on' : 'off'}
            // The front camera has no torch: there the flag does nothing, and its photos use the screen as a flash.
            enableTorch={flash && recording}
            onCameraReady={onReady}
            // iOS restarting its media services resets the session, which expo-camera starts again itself: not a failure.
            onMountError={(e) => {
              if (e.message !== 'Camera session was reset') setStartFailed(true);
            }}
            onRecordingProgress={onProgress}
          />
        )}

        {problem ? (
          <>
            <Glow size={width * 1.5} style={[s.glow, { left: -width * 0.25, top: height * 0.02 }]} />
            <Grain />
            {/* One key in both branches: the same view stays when the viewfinder comes. A new one on Android missed the
                window's insets until the tab was opened again, and Add photos sat under the status bar. */}
            <SafeAreaView key="chrome" edges={{ top: true, bottom: true }} style={s.chrome}>
              {top}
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
            {/* The photo's blink, over the picture and under everything else. */}
            <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, s.blink, blinkStyle]} />
            <Shade from="top" height={150} />
            {/* Solid by the time it reaches the controls, so they stay readable over a white wall. */}
            <Shade height="42%" />
            <SafeAreaView key="chrome" edges={{ top: true, bottom: true }} pointerEvents="box-none" style={s.chrome}>
              {top}

              <View pointerEvents="box-none" style={s.bottom}>
                {/* The clip about to be shot, or the shot it is for. Red while it is rolling. */}
                <Caps
                  size={24}
                  color={recording ? 'red' : 'bulb'}
                  accessibilityLabel={aim ? `${recording ? 'Recording' : 'Shooting'} for ${words[aim.slot]}` : recording ? `Recording clip ${clips.length + 1}` : `Clip ${clips.length + 1}`}
                >
                  {aim ? words[aim.slot] : `clip ${clips.length + 1}`}
                </Caps>
                {/* Until the first clip on this phone: how to film one, then how to keep it rolling hands-free. VoiceOver
                    has the shutter's own hint instead. */}
                {!taught && canRecord && (
                  <Text variant="subhead" color="textMuted" maxFontSizeMultiplier={FIXED_MAX_SCALE} accessibilityElementsHidden>
                    {recording ? (locked ? 'tap to stop.' : 'slide left to keep filming.') : 'tap for a photo. hold for a clip.'}
                  </Text>
                )}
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
                      <GlassButton label="Flip camera" icon="arrow.triangle.2.circlepath.camera" onPress={flip} />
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
            // Stays open on the next clip; the last one closes it (ClipPreview has faded out by then).
            onDelete={(clip) => {
              removeClip(clip.id);
              if (clips.length === 1) setViewing(false);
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
  addRow: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end' },
  flash: { marginRight: 'auto' }, // pushes Add photos to the right
  bold: { fontWeight: '600' },
  notice: { alignSelf: 'stretch', borderRadius: radius.card, paddingTop: space.m, paddingHorizontal: space.l, paddingBottom: space.xs },
  noticeText: { gap: space.xs },
  // The quiet button's own padding keeps a 44 pt target; pulled left by it, its text lines up with the title.
  noticeButton: { alignSelf: 'flex-start', minWidth: 44, marginLeft: -space.m },
  blink: { backgroundColor: videoChrome.bg },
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
