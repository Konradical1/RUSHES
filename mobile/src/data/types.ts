/** The six genres the picker offers, in picker order. Family Guy and Quandale are out until their voices can be published. */
export type Style = 'nature' | 'roast' | 'tiktokvoice' | 'recap' | 'story' | 'oneline';
/** A genre is a channel: its name, its colour, one line in its own voice, and an eight-second preview with a poster frame. */
export type Genre = {
  id: Style;
  name: string; // sentence case, e.g. 'Nature doc'
  color: string; // channel colour (theme.channel)
  line: string; // lowercase, ends in a full stop
  video: number /* require() */;
  poster: number /* require() */;
};
export type User = { id: string; username: string; color: string; streak: number; clipsToday: number };
export type Comment = { id: string; userId: string; text: string; at: number };
export type Reel = {
  id: string;
  userId: string;
  style: Style;
  video: number /* require(): the preview of its style */;
  poster: number /* require(): a frame of that video, for expo-image */;
  premiere: 'tonight' | 'lastNight' | string /* ISO date (YYYY-MM-DD) for older */;
  likes: number;
  likedByMe: boolean;
  comments: Comment[];
};
export type Clip = { id: string; uri: string; kind: 'photo' | 'video'; at: number };

/** You. Every field here is persisted. */
export type Me = {
  username: string; // '' until onboarding page 8
  birthday: string | null; // ISO date; never stored for under 13
  onboarded: boolean;
  onboardingPage: number; // 0-based, 0..7
  likedStyles: Style[];
  style: Style | 'surprise';
};

/** Switches in Profile > Demo, for testing this fake-data build. Not persisted. */
export type Demo = {
  hasReelTonight: boolean;
  afterPremiere: boolean;
  momentEndsAt: number | null; // epoch ms; "the moment" is live while this is set (the store clears it at the end)
  premiereAt: number | null; // epoch ms; "Premiere in 15 seconds" sets it, and premiereTime() counts down to it until it passes
};
