/**
 * Where a whole photo sits on the viewer's screen: as wide as the screen (or as tall, if it is longer than that). In the
 * middle between the bar and the words when it fits there, else as high as it needs to clear the words, up to the top.
 */
export function placeIn(ratio: number, width: number, height: number, bar: number, foot: number) {
  const h = Math.min(width / ratio, height);
  const room = foot - bar;
  return { top: h <= room ? bar + (room - h) / 2 : Math.max(0, foot - h), height: h };
}
