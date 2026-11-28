// On-screen text is drawn to transparent PNGs here and laid over the video by ffmpeg.
// This avoids depending on ffmpeg's own text filters, which many builds (including Homebrew's) lack.
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The caption typeface ships with the engine (TikTok Sans Bold, SIL OFL 1.1, assets/fonts/OFL.txt),
// so a reel looks the same on every machine. A missing file must fail loudly, not fall back to Arial.
const FONT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'fonts', 'TikTokSans-Bold.ttf');
if (!GlobalFonts.registerFromPath(FONT, 'TikTok Sans') || !GlobalFonts.has('TikTok Sans')) throw new Error(`caption font did not load: ${FONT}`);

export async function textPng(file, text, st, tries = 2) {
  const { font = 'Georgia', size = 64, weight = '400', italic = false, color = '#ffffff', stroke = 0, strokeColor = '#000000', shadow = 0, maxWidth = 920, lineHeight = 1.2, upper = false, spacing = 0, maxLines = 3, plate = null, pad = 0 } = st;
  const str = upper ? text.toUpperCase() : text;
  const css = `${italic ? 'italic ' : ''}${weight} ${size}px "${font}", "Helvetica Neue", Arial, sans-serif`;
  const setup = ctx => {
    ctx.font = css;
    if (spacing) ctx.letterSpacing = `${spacing}px`;
  };
  const measure = createCanvas(8, 8).getContext('2d');
  setup(measure);

  const wrap = limit => {
    const out = [];
    let cur = '';
    for (const word of str.split(' ')) {
      const next = cur ? `${cur} ${word}` : word;
      if (cur && measure.measureText(next).width > limit) { out.push(cur); cur = word; } else cur = next;
    }
    out.push(cur);
    return out;
  };
  let lines = wrap(maxWidth);
  // Balance: the narrowest wrap with the same number of lines, so no word is left alone on the last line.
  for (let limit = maxWidth * 0.5; lines.length > 1 && limit < maxWidth; limit += maxWidth * 0.05) {
    const tighter = wrap(limit);
    if (tighter.length === lines.length) { lines = tighter; break; }
  }
  const widest = Math.max(...lines.map(l => measure.measureText(l).width));
  // Too many lines, or one word wider than the screen: shrink and try again.
  if (tries > 0 && (lines.length > maxLines || widest > maxWidth)) return textPng(file, text, { ...st, size: Math.round(size * 0.82) }, tries - 1);
  // Out of tries and one word (a link, a long hashtag) is still wider than the frame: shrink it exactly to fit.
  if (widest > maxWidth && size > 16) return textPng(file, text, { ...st, size: Math.max(16, Math.floor(size * maxWidth / widest)) }, 0);

  const margin = Math.ceil(stroke + shadow * 2 + 6 + pad * 2); // pad: room between the words and the edge of a plate
  const lh = Math.round(size * lineHeight);
  const w = Math.ceil(widest) + margin * 2;
  const h = lh * lines.length + margin * 2;
  const canvas = createCanvas(w + (w % 2), h + (h % 2));
  const ctx = canvas.getContext('2d');
  setup(ctx);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  if (plate) { // a soft dark plate behind small text, so it still reads on a bright picture
    ctx.fillStyle = plate;
    ctx.beginPath();
    ctx.roundRect(margin / 2, margin / 2, canvas.width - margin, canvas.height - margin, pad ? 22 : 14);
    ctx.fill();
  }
  lines.forEach((line, i) => {
    const x = canvas.width / 2 + spacing / 2;
    const y = margin + lh * i + lh / 2;
    if (shadow) { ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = shadow; ctx.shadowOffsetY = Math.round(shadow / 4); }
    if (stroke) { ctx.lineWidth = stroke * 2; ctx.strokeStyle = strokeColor; ctx.strokeText(line, x, y); ctx.shadowColor = 'transparent'; }
    ctx.fillStyle = color;
    ctx.fillText(line, x, y);
  });
  await writeFile(file, canvas.toBuffer('image/png'));
  return { file, w: canvas.width, h: canvas.height };
}
