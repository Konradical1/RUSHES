// The app's own native module (ios/RushesPhotosModule.swift): reads the reviewed items out of Photos, iCloud included,
// with edits, slow motion and Cinematic focus rendered in, into the cache for make.ts to upload. iOS only.
import { requireNativeModule } from 'expo';

/**
 * The original as Photos keeps it. `bytes` is null when iOS does not say. `name`: the file it was saved to Photos from
 * (a RUSHES reel is rushes-…); absent from a build older than it.
 */
export type Described = { ext: string; seconds: number; w: number; h: number; bytes: number | null; name?: string | null };
/**
 * A file in the cache, ready to upload: its size, pixel size and length, how long getting it took, and whether Photos
 * downloaded it from iCloud first (absent from a build older than that). `fallback`: why the module's own encode of a
 * long clip could not be done, so a preset went instead (null when it was not asked for, or worked).
 */
export type Fetched = { uri: string; ext: string; bytes: number; w: number; h: number; seconds: number; ms: number; preset: string | null; cloud?: boolean; fallback?: string | null };

/**
 * What the phone's judge makes of one item, from a small picture (a clip's middle frame when it is on the phone),
 * downloaded from iCloud when needed (none offline, which leaves no aesthetic, utility, faces or labels). `aesthetic`: -1 (least) to 1 (most), Vision's score on iOS 18 and later, a rough
 * sharpness and exposure stand-in before. `utility`: a receipt, a document (iOS 18 and later). `faces`: big enough to see.
 */
export type Score = {
  id: string; aesthetic: number | null; utility: boolean | null; faces: number | null; favorite: boolean; burst: boolean;
  screen: boolean; live: boolean; slomo: boolean; seconds: number;
  /** Vision's scene labels (VNClassifyImageRequest identifiers) at 30% or more, surest first. Absent from an older build. */
  labels?: string[];
  /** The strong colours that fill a fair share of the picture ('red', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink'), most first. Absent from an older build. */
  colors?: string[];
};
/** A small JPEG of one item, base64, for the server's look at the week. */
export type Preview = { id: string; jpeg: string };

type Photos = {
  keepPicture(uri: string, owner: string, taken: number): Promise<void>;
  keptPictures(owner: string, start: number): Promise<{ id: string; uri: string; at: number }[]>;
  clearPictures(owner: string): Promise<void>;
  /** "1.0.0 (12)": this build's version and build number. */
  app: string;
  copyCrewCode?: (code: string) => Promise<void>;
  currentIcon?: () => Promise<string | null>;
  changeIcon?: (name: string | null) => Promise<void>;
  motionShot?: (id: string, second: number, bounce: boolean) => Promise<string>;
  /** Lets haptics play while the camera records sound. Absent from a build older than the slide-to-lock. */
  allowHapticsWhileRecording?: () => void;
  /** A TestFlight build (sandbox receipt). Absent from a build older than this check: use isTestFlight(). */
  isTestFlight?: () => boolean;
  /**
   * The system tab bar's buttons on screen, left to right, each [x, y, width, height] in pt (the tutorial lights one
   * up). Empty when it finds none. Absent from a build older than the tutorial.
   */
  tabFrames?: () => Promise<number[][]>;
  /** Null when the item is no longer in Photos. Never touches the network. */
  describe(id: string): Described | null;
  /**
   * Exports with the first of `presets` the clip can take, cut off at `maxBytes`; a first "RushesHEVC<w>x<h>@<kbps>"
   * asks for the module's own encode, the rest the fallback (sending.ts presetsFor). `network` lets Photos download it
   * from iCloud; `stallMs` without progress gives up. Rejects with a short `code` (see the Swift file).
   */
  exportVideo(id: string, presets: string[], maxBytes: number, network: boolean, stallMs: number): Promise<Fetched>;
  /** The photo in its own format, edits rendered in. Same `network`, `stallMs` and codes as exportVideo. */
  fetchPhoto(id: string, network: boolean, stallMs: number): Promise<Fetched>;
  /** Judges each item (roll ids) for the first reel's pick; the ones no longer in Photos are left out. Absent from an older build. */
  score?: (ids: string[]) => Promise<Score[]>;
  /** A JPEG of about `px` on the long side of each item, from the picture `score` judged. Absent from an older build. */
  previews?: (ids: string[], px: number) => Promise<Preview[]>;
  /**
   * Faces in a picture file (a file:// uri: an entry's photo, components/home/still.ts), counting each at least
   * `minHeight` of the picture's height (default 0.04). Absent from a build older than the photo contest.
   */
  faces?: (uri: string, minHeight?: number) => Promise<number>;
  /** The background upload spike (Profile > dev > Background upload). Null in a build without its extension. */
  syncStatus(): SyncStatus | null;
  /** Turns the extension on or off. Null when done, else why not: none, ios (before 27), access (not Full Access), photos:<n>. */
  syncSet(on: boolean, cellular: boolean): string | null;
  /** Replaces the extension's slots: JSON [{id, url, until (seconds since 1970)}]. */
  syncSlots(json: string): void;
};

/**
 * The spike's App Group: whether PhotoKit calls the extension, the switches, and the JSON of the slots ([{id, url,
 * until}]), the slot ids spent (used), the ledger ({[asset id]: Sent}) and the log (lines), dates in seconds since 1970.
 */
export type SyncStatus = { enabled: boolean; on: boolean; cellular: boolean; slots: string | null; used: string | null; ledger: string | null; log: string | null };

const native = requireNativeModule<Photos>('RushesPhotos');
export default native;

/** Whether this build came from TestFlight. False in a build older than the check, and if it can't tell. */
export function isTestFlight() {
  try {
    return native.isTestFlight?.() === true;
  } catch {
    return false;
  }
}
