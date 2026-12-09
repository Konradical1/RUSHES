// SERVER-SIDE NARRATOR. Three voices:
//   Fish Audio (paid, cloud): community voice models for the meme styles, used when a style names one and FISH_API_KEY is set.
//   ElevenLabs (paid, cloud): used when ELEVENLABS_API_KEY is set, unless RUSHES_TTS=kokoro.
//   Kokoro (free, local): used when there is no key, and as the automatic fallback if ElevenLabs fails.
// A reel never mixes the two: if any ElevenLabs line fails, the whole reel is re-spoken locally.
import { mkdir, writeFile, stat, rename } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pad } from './ingest.mjs';
import { ffmpeg, probe, pool } from './ff.mjs';

// The cloud narrator. A style can override any of these with voice.eleven = { voiceId, model, age }, and add speed and voice_settings.
const ELEVEN = {
  voiceId: process.env.RUSHES_ELEVEN_VOICE || 'JBFqnCBsd6RMkjVDRZzb', // "George", ElevenLabs' stock British storyteller
  model: process.env.RUSHES_ELEVEN_MODEL || 'eleven_v4',
  age: 1, // below 1 lowers and slows the voice, the same way as for the local voice
};
export const cloudVoice = () => !!process.env.ELEVENLABS_API_KEY && process.env.RUSHES_TTS !== 'kokoro';

// What spoke the last reel, for the report: { by, credits } (credits = ElevenLabs characters billed).
// fell: why the style's own voice did not speak this reel and the local stand-in did (null when it did).
export const voiceUse = { by: '', credits: 0, fell: null };
// What the voice of a reel cost in dollars (lines from cache/tts cost nothing): Fish bills $15 per million bytes of text (s2.1-pro), and
// an ElevenLabs credit is about $0.0003. ponytail: that is the Creator plan's overage price; a bigger plan pays less, so this errs high.
export const voiceUsd = () => voiceUse.credits * (voiceUse.by.startsWith('fish') ? 15e-6 : voiceUse.by.startsWith('elevenlabs') ? 3e-4 : 0);

// Every spoken line is kept in cache/tts under a hash of everything that shapes it (engine, voice, settings, text),
// so a reel rendered again from a saved plan never pays for the same line twice. make(file) writes a new one.
export const TTS_CACHE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'cache', 'tts');
export const ttsKey = parts => createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 32);
async function remember(parts, ext, make) {
  const file = path.join(TTS_CACHE, `${ttsKey(parts)}.${ext}`);
  if (await stat(file).then(s => s.size > 0, () => false)) return file;
  if (cacheOnly()) throw Object.assign(new Error(`a spoken line is not in cache/tts and RUSHES_TTS_CACHE_ONLY=1 asks for nothing new (${parts[0]})`), { status: 404 });
  await mkdir(TTS_CACHE, { recursive: true });
  const tmp = `${file.slice(0, -ext.length - 1)}.${process.pid}.tmp.${ext}`; // renamed into place only when whole, so a failed call leaves nothing behind
  await make(tmp);
  await rename(tmp, file);
  return file;
}
const heard = async (file, age) => {
  const p = await probe(file);
  return { file, rate: Number(p.streams[0].sample_rate) || 44100, age, dur: Number(p.format.duration) / age };
};

// RUSHES_VOICE_POOL (on unless 0): Fish lines are asked for 5 at once, the most its API took without a 429 (measured 2026-12-05 on fresh
// lines: 4 and 5 at once twice each without one, 6 at once got one 429 both times), and a 429 from Fish or ElevenLabs (a second reel's
// lines at the same moment) is waited out, its Retry-After or 1, 2 then 4 s, and asked again up to 3 times. ElevenLabs stays at 3 at once
// (not measured). Off: 2 Fish lines at once, and a 429 fails the line as before.
export const FISH_AT_ONCE = () => (process.env.RUSHES_VOICE_POOL !== '0' ? 5 : 2);
export async function patient(send, sleep = ms => new Promise(r => setTimeout(r, ms))) {
  for (let k = 0; ; k++) {
    const res = await send();
    if (res.status !== 429 || k >= 3 || process.env.RUSHES_VOICE_POOL === '0') return res;
    const wait = Math.min(10_000, Number(res.headers.get('retry-after')) * 1000 || 1000 * 2 ** k);
    await res.body?.cancel();
    console.log(`voice: too many lines at once (429), asked again in ${(wait / 1000).toFixed(1)} s`);
    await sleep(wait);
  }
}

// speed: only the voice's own (eleven.speed, 0.7 to 1.2), sent only when it is not 1 so the lines already cached keep their keys.
// style.voice.speed was tuned for the local stand-in voice, the way every Fish voice sets its own; it never reaches ElevenLabs.
export const elevenPace = cfg => Math.min(1.2, Math.max(0.7, cfg?.speed ?? 1));
// What goes to ElevenLabs as voice_settings: a style's eleven.voice_settings ({ stability, style }: speed alone barely changed a read) and
// the speed. null when there is neither, so nothing is sent and the lines already cached keep their keys.
export const elevenSettings = cfg => { const s = { ...cfg?.voice_settings, ...(elevenPace(cfg) !== 1 ? { speed: elevenPace(cfg) } : {}) }; return Object.keys(s).length ? s : null; };
async function eleven(lines, cfg, dir) {
  const { voiceId, model, age } = { ...ELEVEN, ...cfg }, pace = elevenPace(cfg), settings = elevenSettings(cfg);
  const out = await pool(lines, 3, async (line, i) => {
    if (!line) return null;
    const file = await remember(['eleven', voiceId, model, ...(pace !== 1 ? [pace] : []), ...(cfg?.voice_settings ? [cfg.voice_settings] : []), line], 'mp3', async to => {
      const res = await patient(() => fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}?output_format=mp3_44100_128`, {
        method: 'POST',
        headers: { 'xi-api-key': process.env.ELEVENLABS_API_KEY, 'content-type': 'application/json' },
        body: JSON.stringify({ text: line, model_id: model, ...(settings ? { voice_settings: settings } : {}) }),
        signal: AbortSignal.timeout(20000),
      }));
      if (!res.ok) throw new Error(`ElevenLabs said ${res.status}: ${(await res.text()).replace(/\s+/g, ' ').slice(0, 160)}`);
      voiceUse.credits += Number(res.headers.get('character-cost')) || 0; // counted as it is spent, so a failed reel still shows what it cost
      await writeFile(to, Buffer.from(await res.arrayBuffer()));
      if (!(Number((await probe(to)).format.duration) > 0.2)) throw new Error('ElevenLabs returned an empty clip');
    });
    return heard(file, age);
  });
  voiceUse.by = `elevenlabs ${voiceId} (${model})`;
  return out;
}

// Fish sometimes stops a line early, as if a [bracket cue] had ended it (a whole line came back as "Tuesday.", 0.57 s). A line shorter than
// 0.22 s a word at speed 1 (cues not counted) is asked for once more without its cues; still short, it fails like any other line and the
// reel is spoken by the local voice. The speed is taken out first: of the 114 Fish lines cached from saved plans (all whole, checked with
// whisper) the fastest ran 0.196 s a word at speed 1.15, which is 0.226 at speed 1.
export const noCues = line => line.replace(/\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();
export const truncated = (dur, line, speed = 1) => dur * speed < 0.22 * noCues(line).split(' ').filter(w => /[\p{L}\p{N}]/u.test(w)).length;

// Fish Audio: one call per line, each line with its own voice model (a style can have several speakers).
// RUSHES_TTS_CACHE_ONLY=1 (off unless 1): every line comes from cache/tts, with no key and no call; a line not there fails the voice.
// For rendering saved plans again for free (the golden set, mobile/localreel). Fish is then the voice even with no FISH_API_KEY.
const cacheOnly = () => process.env.RUSHES_TTS_CACHE_ONLY === '1';
export const fishVoice = () => (!!process.env.FISH_API_KEY || cacheOnly()) && process.env.RUSHES_TTS !== 'kokoro';
async function fish(lines, cfgs, dir, styleSpeed = 1) {
  const out = await pool(lines, FISH_AT_ONCE(), async (line, i) => {
    if (!line) return null;
    const { id, speed = styleSpeed } = cfgs[i].fish; // a Fish voice's own speed, else the style's
    // The model goes in a header. A missing or misspelled one silently becomes the paid default, so it is always sent.
    // s2.1-pro costs $15 per million bytes of text (about half a cent a reel); s2.1-pro-free is the same model at $0 with no speed promise.
    const call = (model, text) => patient(() => fetch('https://api.fish.audio/v1/tts', {
      method: 'POST',
      headers: { authorization: `Bearer ${process.env.FISH_API_KEY}`, 'content-type': 'application/json', model },
      body: JSON.stringify({ text, reference_id: id, format: 'mp3', normalize: true, latency: 'normal', prosody: { speed, volume: 0 } }),
      signal: AbortSignal.timeout(60000),
    }));
    const model = process.env.RUSHES_FISH_MODEL || 's2.1-pro';
    const file = await remember(['fish', model, id, speed, line], 'mp3', async to => {
      const say = async text => { // the clip's length in seconds
        let res = await call(model, text);
        if (res.status === 402) res = await call('s2.1-pro-free', text); // no API credit on the account yet
        if (!res.ok) throw Object.assign(new Error(`Fish Audio said ${res.status}: ${(await res.text()).replace(/\s+/g, ' ').slice(0, 160)}`), { status: res.status });
        voiceUse.credits += Buffer.byteLength(text); // Fish bills by UTF-8 byte, every call
        await writeFile(to, Buffer.from(await res.arrayBuffer()));
        return Number((await probe(to)).format.duration);
      };
      let dur = await say(line);
      if (truncated(dur, line, speed)) dur = await say(noCues(line));
      if (!(dur > 0.2)) throw new Error('Fish Audio returned an empty clip');
      if (truncated(dur, line, speed)) throw new Error(`Fish Audio cut a line short twice (${dur.toFixed(2)} s for "${noCues(line).slice(0, 60)}")`);
    });
    return heard(file, 1);
  });
  voiceUse.by = `fish audio (${[...new Set(cfgs.filter(Boolean).map(c => c.fish.id.slice(0, 8)))].join(', ')})`;
  voiceUse.fell = null; // an earlier try failed and this one spoke every line
  return out;
}

let loading;
export function loadVoice() {
  loading ??= (async () => {
    const { KokoroTTS } = await import('kokoro-js');
    return KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', { dtype: process.env.RUSHES_TTS_DTYPE || 'fp32', device: 'cpu' });
  })().catch(e => { loading = undefined; throw e; }); // a failed load can be tried again
  return loading;
}

// Free the model's worker threads so the process can exit cleanly.
export async function unloadVoice() {
  const was = loading;
  loading = undefined; // the next speak() loads a fresh one
  try { await (await was)?.model?.dispose?.(); } catch { /* already gone */ }
}

// lines: one string per beat ('' = no spoken line). whos: the speaker of each line, cast: { who: { fish, kokoro } } for styles with several voices.
// Returns one entry per beat: null or { file, dur, rate, age }.
// `age` below 1 lowers and slows the voice (the renderer applies it); dur already accounts for that.
export async function speak(lines, opts, whos = [], cast = {}) {
  const out = await raw(lines, opts, whos, cast);
  // An interruption needs someone to interrupt: with one voice (no cast) a line that ends on a dash trails off whole (2026-12-08: the roast's
  // "...keyboard-hogging ass—" lost its "ass").
  const several = Object.keys(cast ?? {}).length > 1;
  return Promise.all(out.map((v, i) => tidy(v, lines[i], i, opts.dir, opts.filter, several)));
}

// A line the writer ended on a dash is an interruption: the next speaker cuts in on that frame.
export const cutOff = line => /[—–-]\s*$/.test(line ?? '');

// Every engine pads its lines with silence, and a pause before each reply is what makes an argument drag,
// so each line is trimmed to the speech itself. An interrupted line also loses its last syllable: it stops mid-word.
// voice.filter 'phone' puts every line through a phone's band (300 to 3400 Hz) with a little compression; the mix levels it afterwards.
const FILTERS = { phone: ',highpass=f=300,lowpass=f=3400,acompressor=threshold=-20dB:ratio=6' };
async function tidy(v, line, i, dir, filter, several = true) {
  if (!v) return v;
  const edge = 'silenceremove=start_periods=1:start_threshold=-42dB:start_silence=0.02';
  const chop = several && cutOff(line) ? `,atrim=start=${Math.min(0.12, v.dur * v.age * 0.12).toFixed(3)},asetpts=PTS-STARTPTS,afade=t=in:d=0.015` : '';
  const file = path.join(dir, `line-${pad(i)}.wav`);
  try {
    await ffmpeg(['-i', v.file, '-af', `${edge},areverse,${edge}${chop},areverse${FILTERS[filter] ?? ''}`, file]);
    const dur = Number((await probe(file)).format.duration) / v.age;
    return dur > 0.15 ? { ...v, file, dur } : v; // trimmed to nothing: the line was nearly silent, keep it as it came
  } catch { return v; }
}

// The Fish voices a style names by default are recognisable community clones the owner chose. --safe-voices (or RUSHES_SAFE_VOICES=1),
// for an App Store build, uses each voice's safeFish = { id, speed } instead; a voice without one is spoken by the free local voice
// (never by ElevenLabs: that would bill a voice nobody chose for the style, and give every speaker of a cast the same one).
export const safeVoices = () => process.env.RUSHES_SAFE_VOICES === '1';
export const fishOf = v => (safeVoices() ? v?.safeFish : v?.fish);

async function raw(lines, { voice, speed = 1, age = 1, eleven: cloud, dir, ...style }, whos = [], cast = {}) {
  await mkdir(dir, { recursive: true });
  voiceUse.by = '';
  voiceUse.credits = 0;
  voiceUse.fell = null;
  const cfgs = lines.map((_, i) => ({ fish: fishOf(cast[whos[i]]) ?? fishOf(style), voice: cast[whos[i]]?.kokoro ?? voice }));
  const wantsFish = cfgs.every(c => c.fish);
  if (wantsFish && fishVoice()) {
    // One failed line used to hand the whole reel to the local stand-in at once (2026-12-08, Konrad on a roast: "I don't like this voice.
    // Should always do the other voice. I don't know why it's doing this voice"). Fish is asked up to three times, 1.5 then 4 s apart: the
    // lines that came back are in cache/tts, so a second round asks only for the ones that failed. FISH_WAIT (ms, comma list) sets the waits.
    const waits = (process.env.RUSHES_FISH_WAIT ?? '1500,4000').split(',').map(Number).filter(n => n >= 0);
    for (let k = 0; ; k++) {
      try {
        return await fish(lines, cfgs, dir, speed);
      } catch (e) {
        voiceUse.fell = String(e.message).split('\n')[0];
        const permanent = e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429; // a bad key or no credit is the same on the next try
        if (k >= waits.length || permanent) { console.error(`${voiceUse.fell}. Using the local voice for this reel.`); break; }
        console.error(`${voiceUse.fell}. Asking Fish Audio again in ${(waits[k] / 1000).toFixed(1)} s.`);
        await new Promise(r => setTimeout(r, waits[k]));
      }
    }
  } else if (wantsFish) {
    voiceUse.fell = 'no FISH_API_KEY';
    console.error('No FISH_API_KEY in .env: this style is spoken by the free local stand-in voice, not its real meme voice.');
  } else if (cloudVoice() && !(safeVoices() && (style.fish || whos.some(w => cast[w]?.fish)))) {
    try {
      return await eleven(lines, cloud, dir);
    } catch (e) {
      console.error(`${String(e.message).split('\n')[0]}. Using the local voice for this reel.`);
    }
  }
  const out = [];
  for (const [i, line] of lines.entries()) { // one at a time: the model already uses every core
    if (!line) { out.push(null); continue; }
    const file = await remember(['kokoro', process.env.RUSHES_TTS_DTYPE || 'fp32', cfgs[i].voice, speed, line], 'wav', async to => (await (await loadVoice()).generate(line, { voice: cfgs[i].voice, speed })).save(to));
    out.push(await heard(file, age));
  }
  voiceUse.by = `kokoro ${[...new Set(cfgs.map(c => c.voice))].join(', ')}`;
  return out;
}
