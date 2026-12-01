#!/usr/bin/env node
// GENRE PREVIEWS. Remakes the 8-second loops the app shows for each genre:
//   node tools/preview.mjs [id ...]   ->   ../mobile/assets/previews/<id>.mp4 and <id>.jpg
// Each one is a hand-written plan fed to the engine's own speak / timeline / cut / render, so it looks and sounds like a real reel.
// Nothing here costs money: no describe, no story, .env is never loaded, and the voices are the local Kokoro ones.
// Footage: work/rolls/synth-sheets/*.png, six AI-generated 2x2 contact sheets with no real people. Each is cropped into four stills.
// Credits for what comes out are in ../mobile/assets/previews/CREDITS.md: update it when a bed or a voice changes here.
import path from 'node:path';
import { mkdir, readdir, readFile, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { ffmpeg, loudness } from '../lib/ff.mjs';
import { styles } from '../lib/styles.mjs';
import { speak, unloadVoice } from '../lib/voice.mjs';
import { timeline, cut, render } from '../lib/render.mjs';

process.env.RUSHES_TTS = 'kokoro'; // never a cloud voice, even if a key is in the environment

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(root, '..', 'mobile', 'assets', 'previews');
const SECONDS = 8, VOICE_END = 7.4, LUFS = -16, MAX_BYTES = 750e3, POSTER_BYTES = 90e3;
const CORNERS = [[46, 12], [562, 12], [46, 784], [562, 784]]; // the four 416x740 stills on a sheet: 0 top left, 1 top right, 2 bottom left, 3 bottom right

// sheet: how the sheet's file name starts. bed: how the track's file name starts, for a style with several.
// voice: the Kokoro voice (age below 1 lowers and slows it). look, caption, hook: what differs from the style's own for an 8-second loop.
// beats: `on` is the still, `say` the spoken line, `text` the caption, `hold` the seconds of a beat nobody speaks over.
// The first beat is the hook, so the loop restarts on it, and its still is the poster.
const PREVIEWS = {
  nature: {
    sheet: 'exec-0281', // at home
    voice: { voice: 'bm_george', speed: 0.87, age: 0.93 },
    // The style's long pauses and fade to black belong to a 20-second reel. Its captions are switched on: a preview often plays muted.
    look: { lead: 0.15, gap: 0.3, fade: false, subtitles: 'chunks' },
    caption: { size: 68 }, // the preview plays in a small card
    beats: [
      { on: [0, 3], say: 'By noon, the pack has not left the nest.' },
      { on: 2, say: 'One of them keeps watch.' },
      { on: 1, say: 'They feed.' },
    ],
  },
  roast: {
    sheet: 'exec-2913', // basketball
    voice: { voice: 'am_eric', speed: 1.3, age: 1 }, // stand-in for the style's cloned voice
    beats: [
      { on: 2, say: "Boy, if you don't get your slow-jogging ass off that court." },
      { on: 3, say: 'Out here eating a hot dog at halftime,' },
      { on: 1, say: 'shoes off after one game,' },
      { on: 0, say: 'and you made one shot.' },
    ],
  },
  tiktokvoice: {
    sheet: 'exec-9b41', // school
    voice: { voice: 'af_heart', speed: 1, age: 1 }, // stand-in for the style's cloned voice
    look: { gap: 0.25 }, // a full stop between the set-up and the detail
    caption: { y: 0.66 }, // under the drawing the last line is about
    beats: [
      { on: 0, say: 'Ok so this is lunch.' },
      { on: 0, say: 'The pizza is a square.' },
      { on: 1, say: 'Then math.' },
      { on: 3, say: 'The notes are a dinosaur.' },
      { on: 2, say: 'Anyway. Home.' },
    ],
  },
  recap: {
    sheet: 'exec-66f9', // skatepark
    bed: 'scheming-weasel',
    hook: { y: 0.72 }, // on the ramp, not on the skater
    beats: [
      { on: 1, text: 'four hours for one kickflip', hold: 2.1 },
      { on: 0, text: 'started at 3', hold: 1.4 },
      { on: 2, text: 'lunch', hold: 1.4 },
      { on: 3, text: 'nobody landed it', hold: 2.1 },
    ],
  },
  story: {
    sheet: 'exec-f7fe', // city at night
    voice: { voice: 'am_michael', speed: 1.1, age: 1 },
    beats: [
      { on: 1, say: 'Okay so we missed the last train.' },
      { on: 2, say: 'Someone wanted one more game.' },
      { on: 0, say: 'Then ramen.' },
      { on: 3, say: 'Walked home. Great night.' },
    ],
  },
  oneline: {
    sheet: 'exec-1f5d', // beach
    caption: { size: 150 }, // the one caption, as big as fits
    beats: [
      { on: 3, hold: 1.4 },
      { on: 1, hold: 0.7 },
      { on: 0, hold: 1.4 },
      { on: 2, text: 'a tuesday', hold: 4.1 },
    ],
  },
};

async function make(id) {
  const p = PREVIEWS[id], style = styles[id];
  if (!p) throw new Error(`no preview "${id}". Previews: ${Object.keys(PREVIEWS).join(', ')}`);
  const work = path.join(root, 'work', `preview-${id}`);
  await mkdir(work, { recursive: true });
  await mkdir(OUT, { recursive: true });

  const sheets = path.join(root, 'work', 'rolls', 'synth-sheets');
  const sheet = path.join(sheets, (await readdir(sheets)).find(n => n.startsWith(p.sheet)));
  const items = await Promise.all(CORNERS.map(async ([x, y], i) => {
    const file = path.join(work, `s${i}.png`);
    await ffmpeg(['-i', sheet, '-vf', `crop=416:740:${x}:${y}`, file]);
    return { id: `s${i}`, kind: 'photo', file, dur: 0, hasAudio: false };
  }));

  const plan = { end_card: '', beats: p.beats.map(b => ({ who: '', say: b.say ?? '', text: b.text ?? '', hold: b.hold ?? 2, sfx: [], shots: [b.on].flat().map(i => ({ item: `s${i}`, start: 0 })) })) };
  const vo = p.voice ? await speak(plan.beats.map(b => b.say), { ...p.voice, dir: path.join(work, 'vo') }) : [];
  const beds = JSON.parse(await readFile(path.join(root, 'assets', 'music', 'beds.json'), 'utf8'));
  const track = [beds[style.bed]].flat().find(b => b.file.startsWith(p.bed ?? ''));
  const bed = { ...track, file: path.join(root, 'assets', 'music', track.file) };

  // The last still holds for whatever is left of the eight seconds.
  // Captions sit higher than in a reel: the app prints the genre's name over the bottom of the picture.
  const look = { ...style.look, ...p.look, caption: { ...style.look.caption, y: 0.54, ...p.caption }, hook: { ...style.look.hook, ...p.hook } };
  look.outro = SECONDS - timeline(plan, items, vo, { ...look, outro: 0 }, bed).total;
  const tl = timeline(plan, items, vo, look, bed);
  const voiceEnd = Math.max(0, ...tl.vos.map(v => v.t0 + v.dur));
  console.log(`${id}: cuts at ${tl.shots.map(s => s.t0.toFixed(2)).join(', ')} s, voice ends ${voiceEnd.toFixed(2)} s, last still holds ${look.outro.toFixed(2)} s after it`);
  if (look.outro < 0.3 || voiceEnd > VOICE_END) throw new Error(`${id} does not fit ${SECONDS} s: shorten a line or a hold`);

  await cut(tl, path.join(work, 'pieces'));
  const reel = await render(tl, { dir: path.join(work, 'render'), out: path.join(work, 'reel.mp4'), look, bed });

  // The file the app ships: small, at one loudness, with fades short enough that the loop has no click.
  const out = path.join(OUT, `${id}.mp4`);
  let gain = -2, lufs;
  for (let pass = 0; pass < 3; pass++) {
    await ffmpeg(['-i', reel, '-t', String(SECONDS), '-vf', 'scale=540:960:flags=lanczos',
      '-af', `volume=${gain.toFixed(2)}dB,alimiter=limit=0.63:level=false,afade=t=in:d=0.03,afade=t=out:st=${SECONDS - 0.35}:d=0.35`,
      '-c:v', 'libx264', '-preset', 'slow', '-crf', '27', '-maxrate', '560k', '-bufsize', '1120k', '-g', '30', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', '80k', '-ac', '2', '-ar', '44100', '-movflags', '+faststart', out]);
    lufs = await loudness(out, true);
    if (Math.abs(LUFS - lufs) < 0.1) break;
    gain += LUFS - lufs;
  }
  const { size } = await stat(out);
  if (size > MAX_BYTES) throw new Error(`${id}.mp4 is ${Math.round(size / 1e3)} KB, over the ${MAX_BYTES / 1e3} KB cap`);

  // The poster is the hook's still as the first frame shows it, without the caption.
  const jpg = path.join(OUT, `${id}.jpg`);
  for (const q of [4, 5, 6, 8]) {
    await ffmpeg(['-i', path.join(work, `${tl.shots[0].item}.png`), '-vf', 'scale=540:960:force_original_aspect_ratio=increase:flags=lanczos,crop=540:960', '-q:v', String(q), jpg]);
    if ((await stat(jpg)).size < POSTER_BYTES) break;
  }
  console.log(`${id}: ${Math.round(size / 1e3)} KB, ${lufs} LUFS, bed "${track.file}"${p.voice ? `, voice ${p.voice.voice}` : ''}`);
}

const ids = process.argv.slice(2);
for (const id of ids.length ? ids : Object.keys(PREVIEWS)) await make(id);
await unloadVoice(); // then Node exits by itself
