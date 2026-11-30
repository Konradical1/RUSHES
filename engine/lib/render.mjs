// THE EDIT.
//   timeline(): turns a plan into exact times. Pure: no files, no clock. This is the formula in code.
//   cut():      phone-side stand-in. Trims and shrinks only the chosen pieces (what the phone would upload).
//   render():   the server. One ffmpeg run joins the pieces, lays text on top and mixes the sound.
import path from 'node:path';
import { mkdir, rename, unlink } from 'node:fs/promises';
import { ffmpeg, still, probe, pool, loudness } from './ff.mjs';
import { textPng } from './text.mjs';
import { pad } from './ingest.mjs';

export const W = 1080, H = 1920, FPS = 30;
const VOICE_DB = -22, REEL_LUFS = -14; // each spoken line's average level, and the finished reel's loudness
const MIN_SHOT = 1.2; // seconds; anything shorter reads as a glitch
// Whole frames a shot gets, counted from the start of the reel so rounding never adds up and cuts stay on their planned times.
export const frameCount = (t0, dur) => Math.round((t0 + dur) * FPS) - Math.round(t0 * FPS);

const X264 = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20'];
export function encoder() {
  const pick = process.env.RUSHES_VENC || (process.platform === 'darwin' ? 'h264_videotoolbox' : 'libx264');
  if (pick === 'h264_videotoolbox') return ['-c:v', pick, '-b:v', '8M'];
  if (pick === 'h264_nvenc') return ['-c:v', pick, '-preset', 'p4', '-rc', 'vbr', '-cq', '23', '-b:v', '0'];
  return X264;
}

// Split `total` seconds between shots that can each fill at most room[i] seconds. Shares are equal,
// except that a clip too short for its share gives the rest to the others. If every clip is short, all stretch equally.
export function share(total, room) {
  const out = [], order = room.map((_, i) => i).sort((a, b) => room[a] - room[b]);
  let left = total;
  order.forEach((i, k) => { out[i] = Math.min(room[i], left / (order.length - k)); left -= out[i]; });
  return left > 1e-9 ? out.map(x => x + left / out.length) : out;
}

// The writer points a shot at the start of a moment in a clip. When the moment is longer than the shot,
// show its middle rather than only its opening seconds, so the action is on screen.
function windowStart(it, start, len) {
  const m = it.desc?.moments?.find(m => Math.abs(m.t0 - start) < 0.6);
  return m && m.t1 - m.t0 > len ? m.t0 + (m.t1 - m.t0 - len) / 2 : start;
}

// vo: one entry per beat (null = no spoken line). bed: { file, bpm } or null.
// opts.cast: { who: { color, image } } for styles with several speakers. opts.sfx: { name: { file, vol } } the effects this style may use.
// The first beat is the hook and the last is the payoff. Spoken beats last as long as the voice takes;
// silent beats snap to the music's beat, so cuts land on it.
export function timeline(plan, items, vo, look, bed, { cast = {}, sfx = {}, overload = false, riser = true } = {}) {
  const byId = new Map(items.map(i => [i.id, i]));
  const unit = bed?.bpm ? 60 / bed.bpm : 0;
  const snap = (s, min = MIN_SHOT) => (unit ? Math.max(Math.ceil(min / unit - 1e-6) * unit, Math.round(s / unit) * unit) : Math.max(min, s));
  const shots = [], texts = [], vos = [], fx = [], faces = [];
  const n = plan.beats.length;
  let t = 0;
  plan.beats.forEach((beat, b) => {
    const v = vo[b] ?? null;
    const hook = b === 0 && n > 1, payoff = b === n - 1 && n > 1;
    const lead = v ? (b === 0 ? look.lead : look.gap / 2) : 0; // a breath before the voice
    const next = plan.beats[b + 1];
    const cutIn = v && next && vo[b + 1] && next.who !== beat.who ? look.overlap ?? 0 : 0; // the next speaker cuts this one off
    const quick = !v && !beat.text && byId.get(beat.shots[0].item).kind !== 'video'; // a plain photo with no words may flash by
    const dur = v ? Math.max(MIN_SHOT, lead + v.dur + look.gap / 2 - cutIn) : snap(beat.hold, quick ? 0.4 : MIN_SHOT);
    const use = beat.shots.slice(0, Math.max(1, Math.floor(dur / MIN_SHOT)));
    if (v) vos.push({ file: v.file, rate: v.rate, age: v.age, t0: t + lead, dur: v.dur });
    const color = cast[beat.who]?.color;
    if (beat.text) texts.push({ role: hook ? 'hook' : 'caption', text: beat.text, t0: t + (hook ? 0 : look.textLead ?? 0.12), t1: t + dur - 0.08 });
    else if (look.subtitles && v && beat.say) {
      // The spoken line on screen, three words at a time, each group up for its share of the line.
      const words = beat.say.split(' '), groups = [];
      for (let i = 0; i < words.length; i += 3) groups.push(words.slice(i, i + 3).join(' '));
      if (groups.length > 1 && !groups.at(-1).includes(' ')) groups.splice(-2, 2, `${groups.at(-2)} ${groups.at(-1)}`); // no word left alone at the end
      const all = groups.reduce((a, g) => a + g.length, 0);
      let at = t + lead;
      for (const g of groups) { const d = (v.dur * g.length) / all; texts.push({ role: 'caption', text: g, t0: at, t1: at + d, ...(color ? { color } : {}) }); at += d; }
    }
    if (v && cast[beat.who]?.image) faces.push({ file: cast[beat.who].image, side: Object.keys(cast).indexOf(beat.who) % 2, t0: t + lead, t1: t + lead + v.dur });
    // One effect lands where the line lands (its end); several are spread through the beat.
    const cues = (beat.sfx ?? []).filter(name => sfx[name]);
    cues.forEach((name, k) => fx.push({ ...sfx[name], name, t: Math.max(0, !v ? t : cues.length === 1 ? t + lead + v.dur - 0.12 : t + (dur * (k + 0.6)) / cues.length) }));
    const its = use.map(s => byId.get(s.item));
    const lens = share(dur, its.map(it => (it.kind === 'video' ? Math.max(MIN_SHOT, it.dur) : Infinity)));
    use.forEach((s, k) => {
      const it = its[k], each = lens[k];
      // The hook and the payoff play from the second they were pointed at; other shots show the middle of their moment.
      const from = hook || payoff ? s.start : windowStart(it, s.start, each);
      shots.push({ item: it.id, kind: it.kind, src: it.file, clip: it.dur, hdr: !!it.hdr, still: it.frames?.[0]?.file, t0: t, dur: each, start: it.kind === 'video' ? Math.max(0, Math.min(from, it.dur - each)) : 0, hook, payoff, ...((hook || payoff) && !v ? { vol: 1 } : {}) });
      t += each;
    });
  });
  const tail = plan.end_card ? look.tail || 1.6 : look.outro; // the last shot holds while the end card or the sound rings out
  if (plan.end_card) texts.push({ role: 'end', text: plan.end_card, t0: t + 0.1, t1: t + tail });
  const last = shots.at(-1);
  const payoffAt = last.t0;
  last.dur += tail;
  if (last.kind === 'video') last.start = Math.max(0, Math.min(last.start, byId.get(last.item).dur - last.dur)); // the hold needs footage too
  t += tail;
  // Sound staging. Music ducks under the hook clip's own sound, and stops dead for about a second when the payoff starts.
  const music = [], heard = s => s.kind === 'video' && byId.get(s.item).hasAudio;
  if (n > 1 && !vo[0] && heard(shots[0])) music.push({ t0: 0, t1: shots[0].dur, gain: 0.3 });
  if (look.musicStop && n > 1 && heard(last)) music.push({ t0: payoffAt, t1: payoffAt + snap(1, 0.8), gain: 0 });
  // A riser: one bar of rising noise that ends exactly on the cut into the payoff.
  const rise = look.riser && riser && n > 2 && payoffAt - shots[0].dur >= 1 ? { t1: payoffAt, dur: Math.min(Math.max(unit * 4 || 1.6, 1), 2, payoffAt - shots[0].dur) } : null;
  // Overload: on top of the written cues, an effect roughly every second, cycling through everything the style owns.
  const pool = Object.entries(sfx);
  if (overload && pool.length) for (let x = 0.6, k = 0; x < t - 0.6; x += 1.1, k++) { const [name, e] = pool[(k * 7 + 3) % pool.length]; fx.push({ ...e, name, t: x, vol: (e.vol ?? 1) * 0.3 }); } // quiet enough that the voice stays on top
  return { total: +t.toFixed(3), shots, texts, vos, fx, faces, music, riser: rise };
}

// What the phone would do before uploading: cut just the seconds that are used, at most 1080 wide.
export async function cut(tl, dir) {
  await mkdir(dir, { recursive: true });
  const venc = encoder();
  await pool(tl.shots, 4, async (s, i) => {
    if (s.kind === 'video') {
      s.piece = path.join(dir, `p${pad(i)}.mp4`);
      // Never cut past the end of the picture: a clip whose sound runs on longer would become a piece that ends on a frozen frame.
      const take = Math.min(s.dur + 0.25, (s.clip || Infinity) - s.start);
      const run = (enc, sdr) => ffmpeg(['-ss', s.start.toFixed(3), '-t', take.toFixed(3), '-i', s.src,
        '-vf', `scale='min(${W},iw)':'min(${H},ih)':force_original_aspect_ratio=decrease:force_divisible_by=2:out_range=tv${sdr},fps=${FPS},format=yuv420p`,
        ...enc, '-c:a', 'aac', '-b:a', '128k', '-ac', '2', '-ar', '48000', s.piece]);
      // Phones record HDR by default and the reel is ordinary SDR video: convert here, or the clip looks washed out.
      const cutWith = enc => run(enc, s.hdr ? ':out_color_matrix=bt709:out_primaries=bt709:out_transfer=bt709' : '')
        .catch(e => { if (!s.hdr) throw e; return run(enc, ''); }); // an older ffmpeg cannot convert HDR: keep the clip as it is
      try {
        // A hardware encoder that is busy or missing must not turn clips into stills: try the plain software one first.
        await cutWith(venc).catch(e => { if (venc === X264) throw e; return cutWith(X264); });
      } catch (e) {
        // A damaged clip that cannot be cut is shown as a still of its first frame, so one bad file never costs the whole reel.
        if (!s.still) throw e;
        console.error(`could not cut ${path.basename(s.src)} (${e.message.split('\n')[0].slice(0, 100)}): showing a still frame of it instead`);
        s.kind = 'photo'; s.src = s.still;
      }
    }
    if (s.kind === 'photo') {
      s.piece = path.join(dir, `p${pad(i)}.jpg`);
      await still(s.src, "scale='min(1920,iw)':'min(1920,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2", s.piece, 3);
    }
    const p = await probe(s.piece);
    const v = p.streams.find(x => x.codec_type === 'video');
    s.w = v.width; s.h = v.height;
    s.len = Number(v.duration) || Number(p.format.duration) || 0; // how long the picture lasts
    s.hasAudio = p.streams.some(x => x.codec_type === 'audio');
    s.bytes = Number(p.format.size) || 0;
  });
  return tl.shots.reduce((n, s) => n + s.bytes, 0); // upload size
}

// Close enough to 9:16 that cropping loses little: fill the frame.
// Anything else (landscape, 3:4 photos, tall screenshots) is shown whole over a blurred copy of itself.
// (Phone screenshots are a little taller than 9:16; filling the frame costs them only the status bar and the tab bar.)
const fills = (w, h) => { const r = w / h, target = W / H; return r > target * 0.8 && r < target * 1.2; };

function layout(src, tag, w, h, ow, oh) {
  if (fills(w, h)) return `${src}scale=${ow}:${oh}:force_original_aspect_ratio=increase,crop=${ow}:${oh}[lay${tag}]`;
  const bw = Math.round(ow / 20) * 2, bh = Math.round(oh / 20) * 2;
  // A landscape picture shown whole is a thin strip on a phone, so it is enlarged 1.3 times and loses a little of each side.
  const fg = w / h >= 1.2 ? `scale=${Math.round((ow * 1.3) / 2) * 2}:-2,crop=${ow}:ih`
    : `scale=${ow}:${oh}:force_original_aspect_ratio=decrease:force_divisible_by=2`;
  return `${src}split[a${tag}][b${tag}];`
    + `[a${tag}]scale=${bw}:${bh}:force_original_aspect_ratio=increase,crop=${bw}:${bh},gblur=sigma=5,scale=${ow}:${oh},eq=brightness=-0.1[bg${tag}];`
    + `[b${tag}]${fg}[fg${tag}];`
    + `[bg${tag}][fg${tag}]overlay=(W-w)/2:(H-h)/2[lay${tag}]`;
}

export async function render(tl, { dir, out, look, bed }) {
  await mkdir(dir, { recursive: true });
  const sec = x => x.toFixed(3);

  // 1. Stills: lay each out once at twice the frame size, so the slow zoom stays sharp and moves in fine steps.
  await pool(tl.shots, 6, async (s, i) => {
    if (s.kind !== 'photo') return;
    s.comp = path.join(dir, `still${pad(i)}.jpg`);
    await ffmpeg(['-i', s.piece, '-filter_complex', layout('[0:v]', 's', s.w, s.h, W * 2, H * 2), '-map', '[lays]', '-frames:v', '1', '-q:v', '3', s.comp]);
  });

  // 2. Text: draw every title and caption to its own transparent PNG.
  const cards = await Promise.all(tl.texts.map(async (x, i) => {
    const st = { ...(look[x.role] ?? look.caption), ...(x.color ? { color: x.color } : {}) };
    const png = await textPng(path.join(dir, `text${pad(i)}.png`), x.text, st);
    // y is the card's centre unless the style anchors it by its top or bottom edge (so a second line cannot push it into the app's own buttons)
    const top = st.anchor === 'top' ? H * st.y : st.anchor === 'bottom' ? H * st.y - png.h : H * st.y - png.h / 2;
    return { ...x, ...png, x: Math.round((W - png.w) / 2), y: Math.max(0, Math.min(H - png.h, Math.round(top))) };
  }));

  // 3. One ffmpeg run.
  const inputs = [], graph = [], audio = [];
  let n = 0;
  const add = (...args) => { inputs.push(...args); return n++; };

  // Every shot becomes standard video (BT.709, limited range) so a reel looks the same whether it opens on a photo or a clip.
  tl.shots.forEach((s, i) => {
    const frames = frameCount(s.t0, s.dur);
    if (s.kind === 'photo') {
      const k = add('-i', s.comp); // read once; zoompan turns the one picture into `frames` frames
      const zm = +Math.min(0.16, look.zoom * Math.max(1, s.dur / 2.5)).toFixed(4); // a longer hold travels further, so it never feels frozen
      const z = i % 2 ? `${(1 + zm).toFixed(4)}-${zm}*on/${frames}` : `1+${zm}*on/${frames}`; // alternate push in / pull out
      graph.push(`[${k}:v]scale=out_color_matrix=bt709:out_range=tv,format=yuv420p,zoompan=z='${z}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=${W}x${H}:fps=${FPS},setsar=1,format=yuv420p[v${i}]`);
    } else {
      // A clip clearly shorter than its slot plays again from its start; a frozen last frame looks like a stall.
      const k = s.len < s.dur - 0.4 ? add('-stream_loop', '-1', '-i', s.piece) : add('-i', s.piece);
      graph.push(layout(`[${k}:v]fps=${FPS},`, i, s.w, s.h, W, H));
      // tpad holds the last frame for the few frames a clip can still be short of its slot
      graph.push(`[lay${i}]tpad=stop_mode=clone:stop=-1,trim=end_frame=${frames},setpts=PTS-STARTPTS,setsar=1,format=yuv420p[v${i}]`);
      if (s.hasAudio && (s.vol ?? look.clipVol) > 0) {
        graph.push(`[${k}:a]atrim=duration=${sec(s.dur)},asetpts=PTS-STARTPTS,afade=t=in:d=0.06,afade=t=out:st=${sec(Math.max(0, s.dur - (i === tl.shots.length - 1 ? 1.2 : 0.08)))}:d=${i === tl.shots.length - 1 ? 1.2 : 0.08},volume=${s.vol ?? look.clipVol},aformat=channel_layouts=stereo,adelay=${Math.round(s.t0 * 1000)}:all=1[ca${i}]`);
        audio.push(`[ca${i}]`);
      }
    }
  });
  graph.push(`${tl.shots.map((_, i) => `[v${i}]`).join('')}concat=n=${tl.shots.length}:v=1:a=0[cat]`);
  let last = 'cat';
  if (look.fade) {
    graph.push(`[cat]fade=t=out:st=${sec(Math.max(0, tl.total - 0.6))}:d=0.6[faded]`); // no fade in: a black first frame is a black thumbnail
    last = 'faded';
  }
  const tf = look.textFade ?? 0.18;
  cards.forEach((c, i) => {
    // Each card is fed only for the seconds it is visible, shifted to its place in the reel.
    // (Feeding every card for the whole reel made caption-heavy reels the slowest renders.)
    const k = add('-loop', '1', '-framerate', String(FPS), '-t', sec(c.t1 - c.t0 + 0.1), '-i', c.file);
    // A card that is up on the first frame or stays to the last one is solid there (thumbnails and paused players show those frames).
    const fadeIn = c.t0 > 0.01 ? `,fade=t=in:st=${sec(c.t0)}:d=${tf}:alpha=1` : '';
    const fadeOut = c.t1 < tl.total - 0.01 ? `,fade=t=out:st=${sec(Math.max(c.t0, c.t1 - tf))}:d=${tf}:alpha=1` : '';
    graph.push(`[${k}:v]setpts=PTS+${sec(c.t0)}/TB,format=rgba${fadeIn}${fadeOut}[t${i}]`);
    graph.push(`[${last}][t${i}]overlay=${c.x}:${c.y}:eof_action=pass:enable='between(t,${sec(c.t0)},${sec(c.t1)})'[o${i}]`);
    last = `o${i}`;
  });

  // A speaker's picture while they talk: lower corner, under the caption line and above the app's own buttons.
  (tl.faces ?? []).forEach((f, i) => {
    const k = add('-loop', '1', '-framerate', String(FPS), '-t', sec(f.t1 - f.t0 + 0.1), '-i', f.file);
    graph.push(`[${k}:v]scale=-2:440,setpts=PTS+${sec(f.t0)}/TB,format=rgba[f${i}]`);
    graph.push(`[${last}][f${i}]overlay=${f.side ? `${W - 150}-w` : 40}:${H - 300}-h:eof_action=pass:enable='between(t,${sec(f.t0)},${sec(f.t1)})'[fo${i}]`);
    last = `fo${i}`;
  });

  // Sound: narrator (lowered and slowed by `age`), music ducked under the narrator, clip sound underneath.
  const sil = add('-f', 'lavfi', '-t', sec(tl.total), '-i', 'anullsrc=r=48000:cl=stereo');
  audio.push(`[${sil}:a]`);
  // Cloned voices come back at very different levels, so each line is brought to the same average level first.
  const lift = await Promise.all(tl.vos.map(async v => {
    const db = await loudness(v.file).catch(() => NaN);
    return Number.isFinite(db) ? 10 ** (Math.max(-6, Math.min(10, VOICE_DB - db)) / 20) : 1;
  }));
  const voices = tl.vos.map((v, i) => {
    const k = add('-i', v.file);
    graph.push(`[${k}:a]asetrate=${Math.round(v.rate * v.age)},aresample=48000,highpass=f=70,volume=${(look.voVol * lift[i]).toFixed(3)},aformat=channel_layouts=stereo,adelay=${Math.round(v.t0 * 1000)}:all=1[vo${i}]`);
    return `[vo${i}]`;
  });
  if (voices.length) {
    graph.push(`${voices.join('')}amix=inputs=${voices.length}:normalize=0:dropout_transition=0,apad=whole_dur=${sec(tl.total)}${bed ? ',asplit[voice][key]' : '[voice]'}`); // padded to the end: the ducker stops the music when its key track ends
    audio.push('[voice]');
  }
  if (bed) {
    const k = add('-stream_loop', '-1', '-i', bed.file);
    // The music's level over time: ducked under the hook, silent for the music stop, full otherwise.
    const duck = (tl.music ?? []).length ? `,volume=eval=frame:volume='${tl.music.reduce((rest, m) => `if(between(t,${sec(m.t0)},${sec(m.t1)}),${m.gain},${rest})`, '1')}'` : '';
    // Real songs are mastered at very different levels (an orchestra opens far quieter than a pop track), so each is brought to one loudness first.
    graph.push(`[${k}:a]atrim=start=${sec(bed.start ?? 0)}:end=${sec((bed.start ?? 0) + tl.total)},asetpts=PTS-STARTPTS,loudnorm=I=-16:TP=-2:LRA=11,aresample=48000,aformat=channel_layouts=stereo,afade=t=in:d=${look.bedFade ?? 0.4},afade=t=out:st=${sec(Math.max(0, tl.total - 1.2))}:d=1.2,volume=${look.bedVol}${duck}[bed]`);
    if (voices.length) {
      graph.push('[bed][key]sidechaincompress=threshold=0.06:ratio=2:attack=20:release=800[duck]');
      audio.push('[duck]');
    } else audio.push('[bed]');
  }
  if (tl.riser) {
    const B = sec(tl.riser.dur);
    const a = add('-f', 'lavfi', '-t', B, '-i', 'anoisesrc=c=pink:r=48000:a=0.8');
    const b = add('-f', 'lavfi', '-t', B, '-i', 'aevalsrc=0.3*sin(2*PI*(150*t+500*t*t)):s=48000');
    graph.push(`[${a}:a]highpass=f=300[rn];[rn][${b}:a]amix=inputs=2:normalize=0,volume=eval=frame:volume='pow(t/${B},2)',afade=t=out:st=${sec(tl.riser.dur - 0.01)}:d=0.01,volume=${look.riserVol ?? 0.55},aformat=channel_layouts=stereo,adelay=${Math.round((tl.riser.t1 - tl.riser.dur) * 1000)}:all=1[riser]`);
    audio.push('[riser]');
  }
  (tl.fx ?? []).forEach((e, i) => {
    const k = add('-i', e.file);
    graph.push(`[${k}:a]aresample=48000,volume=${e.vol ?? 1},aformat=channel_layouts=stereo,adelay=${Math.round(e.t * 1000)}:all=1[fx${i}]`);
    audio.push(`[fx${i}]`);
  });
  graph.push(`${audio.join('')}amix=inputs=${audio.length}:normalize=0:dropout_transition=0,alimiter=limit=0.89:level=false,atrim=duration=${sec(tl.total)}[aout]`);

  await ffmpeg([...inputs, '-filter_complex', graph.join(';'), '-map', `[${last}]`, '-map', '[aout]',
    ...encoder(), '-pix_fmt', 'yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv', '-r', String(FPS), '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', '-t', sec(tl.total), out]);

  // Every reel leaves at the same loudness, the level the apps play at: measure it, then one plain gain.
  const off = REEL_LUFS - await loudness(out, true).catch(() => NaN);
  if (Math.abs(off) > 0.5) {
    const raw = `${out}.raw.mp4`;
    await rename(out, raw);
    await ffmpeg(['-i', raw, '-c:v', 'copy', '-af', `volume=${Math.max(-12, Math.min(12, off)).toFixed(1)}dB,alimiter=limit=0.89:level=false`, '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', out]);
    await unlink(raw);
  }
  return out;
}
