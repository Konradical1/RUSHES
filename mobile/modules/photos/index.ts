// The app's own native module (ios/RushesPhotosModule.swift): reads the reviewed items out of Photos, iCloud included,
// with edits, slow motion and Cinematic focus rendered in, into the cache for make.ts to upload. iOS only.
import { requireNativeModule } from 'expo';

/** The original as Photos keeps it. `bytes` is null when iOS does not say. */
export type Described = { ext: string; seconds: number; w: number; h: number; bytes: number | null };
/**
 * A file in the cache, ready to upload: its size, pixel size and length, how long getting it took, and whether Photos
 * downloaded it from iCloud first (absent from a build older than that). `fallback`: why the module's own encode of a
 * long clip could not be done, so a preset went instead (null when it was not asked for, or worked).
 */
export type Fetched = { uri: string; ext: string; bytes: number; w: number; h: number; seconds: number; ms: number; preset: string | null; cloud?: boolean; fallback?: string | null };

type Photos = {
  /** "1.0.0 (12)": this build's version and build number. */
  app: string;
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
};

export default requireNativeModule<Photos>('RushesPhotos');
