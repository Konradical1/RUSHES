// One function per event: a haptic, plus a recorded sound where the event has one. Nothing else in the app plays a
// UI sound. Ordinary taps get a haptic only. Sources and licences: assets/sounds/CREDITS.md.
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import * as Haptics from 'expo-haptics';

// ---------- sounds ----------

// Players are made once, when the app starts, and kept. `downloadFirst` puts the file on disk before the player gets
// it (a sound asked for before that is silent), and `keepAudioSessionActive` stops expo-audio from closing the session
// 100 ms after each sound, which would make the next one late.
const options = { downloadFirst: true, keepAudioSessionActive: true, updateInterval: 1000 };

/** Two players per sound, taken in turn, so a quick second trigger does not cut the first. Returns "play it". */
function voices(source: number, count = 2) {
  const players = Array.from({ length: count }, () => {
    const p = createAudioPlayer(source, options);
    // Rewind when it ends, so playing it again is one call.
    p.addListener('playbackStatusUpdate', (s) => {
      if (s.didJustFinish) p.seekTo(0, 0, 0).catch(() => {});
    });
    return p;
  });
  let next = 0;
  return () => {
    const p = players[next++ % count];
    p.play();
    return p;
  };
}

const pool = {
  shutter: voices(require('../../assets/sounds/shutter.wav')),
  pop: voices(require('../../assets/sounds/pop.wav')),
  stamp: voices(require('../../assets/sounds/stamp.wav')),
  knock: voices(require('../../assets/sounds/knock.wav')),
  clap: voices(require('../../assets/sounds/clap.wav')),
  projector: voices(require('../../assets/sounds/projector.wav'), 1),
};

// UI sounds belong in the ambient session: silent with the ringer switch off, mixed under the user's own music.
// expo-video shares the session and switches it to playback whenever one of its players plays, pauses or changes
// mute (muted ones too), and it sends no event we can hear here. So ambient is asked for again, without waiting, at
// the three moments it matters: at launch, when a hold is released, and as a sound is about to play. It is one
// setCategory call and changes nothing when the session is already ambient.
const ambient = () => {
  setAudioModeAsync({ playsInSilentMode: false, interruptionMode: 'mixWithOthers' }).catch(() => {});
};

const holders = new Set<unknown>();
let release: ReturnType<typeof setTimeout> | undefined;

/**
 * Say who else owns the audio session, so nothing here changes it under them. Call with `true` while a video is
 * playing with sound (pass its player) and while the camera is recording (pass 'camera'), and with `false` when that
 * ends. Sounds still play while it is held; they just leave the session alone.
 */
export function holdAudio(who: unknown, on: boolean) {
  if (on) holders.add(who);
  else if (holders.delete(who) && !holders.size) {
    // One call a moment later, not one per pause: a looping video stops and starts at every seam.
    clearTimeout(release);
    release = setTimeout(() => !holders.size && ambient(), 100);
  }
}

function sound(name: keyof typeof pool): AudioPlayer | undefined {
  try {
    if (!holders.size) ambient();
    return pool[name]();
  } catch {
    return undefined; // a UI sound is never worth an error
  }
}

ambient();

// ---------- haptics ----------

const impact = (style: keyof typeof Haptics.ImpactFeedbackStyle) => {
  Haptics.impactAsync(Haptics.ImpactFeedbackStyle[style]).catch(() => {});
};

/** Any press. The Press primitive fires this on touch-down, so call it yourself only for a gesture. */
export const tap = () => impact('Light');
/** A choice moved: a channel flipped, a digit changed, a picker row. */
export const select = () => {
  Haptics.selectionAsync().catch(() => {});
};
/** Something with weight arrived: a clip joined the stack, a poster came forward. */
export const land = () => impact('Rigid');
/** Something worked and has no sound of its own (a request accepted, onboarding finished). */
export const success = () => {
  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
};

// ---------- events with a sound ----------

/** A photo was taken (a film SLR's shutter). Not while a clip is recording. */
export const shutter = () => {
  impact('Medium');
  sound('shutter');
};
/** A genre was picked (a mouth pop). */
export const pop = () => {
  impact('Light');
  sound('pop');
};
/** Your reel was posted (a rubber stamp). */
export const stamp = () => {
  impact('Rigid');
  sound('stamp');
};
/** You knocked on a friend who has not filmed: three knocks on a door, each with its own tap, getting firmer. */
export const knock = () => {
  impact('Light');
  sound('knock');
  setTimeout(() => impact('Medium'), 225); // where the second and third knocks fall in the recording
  setTimeout(() => impact('Heavy'), 465);
};
/** The premiere starts (a clapperboard). */
export const clap = () => {
  impact('Heavy');
  sound('clap');
};
/**
 * The premiere build-up: a 35 mm projector spinning up for three seconds, under the 3-2-1 leader. Returns a function
 * that stops it (when the leader is skipped or the screen goes away); calling that after it has ended does nothing.
 */
export function projector(): () => void {
  impact('Soft');
  const p = sound('projector');
  return () => {
    try {
      p?.pause();
      p?.seekTo(0, 0, 0).catch(() => {});
    } catch {
      // released or never loaded: nothing to stop
    }
  };
}
