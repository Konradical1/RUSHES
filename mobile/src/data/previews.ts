// The six bundled previews, by style id: an eight-second reel (540x960) with its own music, voice and captions, and a
// poster frame of it. Made by engine/tools/preview.mjs from AI-generated stills (assets/previews/CREDITS.md). A style
// that is not here (a new engine style, Family Guy, Quandale) shows a colour card instead.
export const previews: Record<string, { video: number; poster: number }> = {
  nature: { video: require('../../assets/previews/nature.mp4'), poster: require('../../assets/previews/nature.jpg') },
  roast: { video: require('../../assets/previews/roast.mp4'), poster: require('../../assets/previews/roast.jpg') },
  tiktokvoice: { video: require('../../assets/previews/tiktokvoice.mp4'), poster: require('../../assets/previews/tiktokvoice.jpg') },
  recap: { video: require('../../assets/previews/recap.mp4'), poster: require('../../assets/previews/recap.jpg') },
  story: { video: require('../../assets/previews/story.mp4'), poster: require('../../assets/previews/story.jpg') },
  oneline: { video: require('../../assets/previews/oneline.mp4'), poster: require('../../assets/previews/oneline.jpg') },
};
