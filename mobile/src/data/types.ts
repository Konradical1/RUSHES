export type Style = 'recap' | 'oneline' | 'nature' | 'story' | 'quandale' | 'familyguy' | 'tiktokvoice' | 'roast';
export type User = { id: string; username: string; color: string; streak: number; clipsToday: number };
export type Comment = { id: string; userId: string; text: string; at: number };
export type Reel = {
  id: string;
  userId: string;
  style: Style;
  video: number /* require() */;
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
};
