// The tutorial after onboarding: its steps, and the sums that place the lit hole and the card beside it.
// components/Tutorial.tsx draws it. Plain values only, so `node --test` runs this file.

export type Rect = { x: number; y: number; w: number; h: number };
/** A view on a page that a step lights up. The page puts `spot(id)` on it as its ref (components/Tutorial.tsx). */
export type Spot = 'deck' | 'clock' | 'film' | 'board' | 'vote';

export type Step = {
  id: string;
  /** The tab the step is on. The tutorial goes there itself when the app is somewhere else. */
  route: '/' | '/board';
  /** What is lit: a view on the page, or a button of the tab bar (0 is Home). Neither: the card alone, mid-screen. */
  spot?: Spot;
  tab?: number;
  title: string; // Title Case
  line: string; // sentence case, three lines at most on a small phone
  /** The lit thing is to be tapped, and only it can be: the step is over once the app is at this path. */
  goal?: '/board' | '/camera';
  /** The card's button. On a step with a `goal` it does the tap for you, and shows only when asked for (see Tutorial). */
  button: string;
  /** The line when the lit thing is not on the page (the last step: nothing to film right now). */
  alone?: string;
  pad?: number; // air round the lit thing, in pt
  radius?: number; // the hole's corner; a pill when left out
  maxH?: number; // the hole is no taller than this share of the screen
};

/**
 * Eight cards, in the order you would use the app: what today asks of you, what you get at 9, where you compete, how
 * the points work, voting, friends, and then the one thing to do now. The numbers are onboarding's ("Meet the Judge").
 */
export const STEPS: Step[] = [
  {
    id: 'welcome', route: '/', button: 'Show me around',
    title: 'Welcome to RUSHES', line: 'Three photos a day, scored against everyone else. Here is where everything is.',
  },
  {
    id: 'deck', route: '/', spot: 'deck', button: 'Next', radius: 24, pad: 6,
    title: "Today's Three", line: 'A thing, a place, a moment. The same three for everyone, new every midnight, New York time.',
  },
  {
    id: 'clock', route: '/', spot: 'clock', button: 'Next', radius: 16, pad: 10,
    title: 'Your Reel at 9 PM', line: "At 9 PM New York time, today's photos and videos become a short reel of your day.",
  },
  {
    id: 'toBoard', route: '/', tab: 2, goal: '/board', button: 'Open the Board',
    title: 'The Board', line: "This is where you compete: everyone's photos, ranked. Tap Board to open it.",
  },
  {
    id: 'board', route: '/board', spot: 'board', button: 'Next', radius: 24, maxH: 0.4,
    title: 'Climb the Board', line: 'The judge gives each photo up to 400 points, and votes add more. The board is final at 9 PM, New York time.',
  },
  {
    id: 'vote', route: '/board', spot: 'vote', button: 'Next', pad: 6,
    title: 'Vote', line: "Enter one photo to see everyone's and vote on them. No names are shown.",
  },
  {
    id: 'friends', route: '/board', tab: 3, button: 'Next',
    title: 'Bring Your Friends', line: 'Add friends here. Their reels show up on Home.',
  },
  {
    id: 'film', route: '/', spot: 'film', goal: '/camera', button: 'Done', pad: 6,
    title: 'Your Turn', line: 'Shoot your first one and get on the board.',
    alone: "That's the tour. Your three are on Home, and the Board shows where you stand.",
  },
];

const EDGE = 8; // the hole never touches the screen's edge
const GAP = 16; // between the hole and the card
const TAB = { w: 94, h: 53 }; // the selected tab's pill on Liquid Glass: a lit tab is that shape

/**
 * Where the tab bar's buttons are when the phone can't say (modules/photos tabFrames): `count` equal parts of the bar.
 * `glass`: iOS 26 and later, where the bar is a capsule floating in from the sides and 22 pt up from the bottom
 * (measured on an iPhone 17e); before that it is the full width, 49 pt above the bottom safe area.
 */
export function tabRects(width: number, height: number, bottom: number, glass: boolean, count = 4): Rect[] {
  const x0 = glass ? 31.6 : 0;
  const w = (width - 2 * x0) / count;
  return Array.from({ length: count }, (_, i) => ({ x: x0 + i * w, y: glass ? height - 84 : height - bottom - 49, w, h: glass ? 62 : 49 }));
}

/** A tab's button as the hole to light: the selected pill's shape about the button's middle, no wider than keeps it off the next tab's. */
export function tabHole(button: Rect, pitch = button.w): Rect {
  const w = Math.min(TAB.w, button.w, pitch + 4); // `pitch`: from one button's middle to the next (on glass they overlap)
  return { x: button.x + (button.w - w) / 2, y: button.y + (button.h - TAB.h) / 2, w, h: TAB.h };
}

/** The hole for a step, from what was measured: padded, no taller than the step allows, kept on the screen. */
export function hole(found: Rect, step: Pick<Step, 'pad' | 'radius' | 'maxH'>, width: number, height: number): Rect & { r: number } {
  const pad = step.pad ?? 0;
  const x = Math.max(EDGE, found.x - pad);
  const y = Math.max(EDGE, found.y - pad);
  const w = Math.min(width - EDGE, found.x + found.w + pad) - x;
  const tall = Math.min(height - EDGE, found.y + found.h + pad) - y;
  const h = Math.min(tall, step.maxH ? step.maxH * height : tall);
  return { x, y, w, h, r: Math.min(step.radius ?? h / 2, w / 2, h / 2) };
}

/**
 * The card's top, and which side of the hole it is on. Above a hole in the lower half, below one in the upper half,
 * mid-screen with none; always between `top` and `bottom` (the safe area's edges, in pt from the screen's top).
 */
export function cardAt(lit: Rect | null, card: number, top: number, bottom: number): { y: number; side: 'above' | 'below' | 'middle' } {
  const clamp = (y: number) => Math.max(top + EDGE, Math.min(y, bottom - EDGE - card));
  if (!lit) return { y: clamp((top + bottom - card) / 2), side: 'middle' };
  const above = lit.y + lit.h / 2 > (top + bottom) / 2;
  return { y: clamp(above ? lit.y - GAP - card : lit.y + lit.h + GAP), side: above ? 'above' : 'below' };
}
