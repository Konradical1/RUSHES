// One function per effect: a haptic, plus a short UI sound where the effect has one.
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import * as Haptics from 'expo-haptics';

const players: Record<'pop' | 'shutter' | 'riser' | 'tick', AudioPlayer> = {
  pop: createAudioPlayer(require('../../assets/sounds/pop.m4a')),
  shutter: createAudioPlayer(require('../../assets/sounds/shutter.m4a')),
  riser: createAudioPlayer(require('../../assets/sounds/riser.m4a')),
  tick: createAudioPlayer(require('../../assets/sounds/tick.m4a')),
};

async function sound(name: keyof typeof players) {
  try {
    // Ambient mode follows the silent switch and mixes with the user's music. It is set again
    // before every sound because expo-video switches the shared session to playback mode.
    // ponytail: this also mutes an unmuted reel on silent until expo-video next re-applies its mode;
    // fine while UI sounds never play over a reel with sound.
    await setAudioModeAsync({ playsInSilentMode: false, interruptionMode: 'mixWithOthers' });
    const p = players[name];
    await p.seekTo(0);
    p.play();
  } catch {
    // A UI sound is never worth an error.
  }
}

const quiet = (p: Promise<void>) => p.catch(() => {});

/** Light tick for any press (buttons, hearts, nudges). */
export const tap = () => quiet(Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light));
/** Something worked (posted, accepted). */
export const success = () => quiet(Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success));
/** Onboarding morphs. */
export const pop = () => { tap(); sound('pop'); };
/** Photo taken or clip started. Do not call while a clip is recording (it resets the audio session). */
export const shutter = () => { quiet(Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)); sound('shutter'); };
/** The premiere build-up. */
export const riser = () => { quiet(Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy)); sound('riser'); };
/** Countdown digits, one per second. */
export const tick = () => { quiet(Haptics.selectionAsync()); sound('tick'); };
