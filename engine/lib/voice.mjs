// SERVER-SIDE NARRATOR. Two voices:
//   ElevenLabs (paid, cloud): used when ELEVENLABS_API_KEY is set, unless RUSHES_TTS=kokoro.
//   Kokoro (free, local): used when there is no key, and as the automatic fallback if ElevenLabs fails.
// A reel never mixes the two: if any ElevenLabs line fails, the whole reel is re-spoken locally.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pad } from './ingest.mjs';
import { probe, pool } from './ff.mjs';

// The cloud narrator. A style can override any of these with voice.eleven = { voiceId, model, age }.
const ELEVEN = {
  voiceId: process.env.RUSHES_ELEVEN_VOICE || 'JBFqnCBsd6RMkjVDRZzb', // "George", ElevenLabs' stock British storyteller
  model: process.env.RUSHES_ELEVEN_MODEL || 'eleven_v4',
  age: 1, // below 1 lowers and slows the voice, the same way as for the local voice
};
export const cloudVoice = () => !!process.env.ELEVENLABS_API_KEY && process.env.RUSHES_TTS !== 'kokoro';

// What spoke the last reel, for the report: { by, credits } (credits = ElevenLabs characters billed).
export const voiceUse = { by: '', credits: 0 };

async function eleven(lines, cfg, dir) {
  const { voiceId, model, age } = { ...ELEVEN, ...cfg };
  const out = await pool(lines, 3, async (line, i) => {
    if (!line) return null;
    const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}?output_format=mp3_44100_128`, {
      method: 'POST',
      headers: { 'xi-api-key': process.env.ELEVENLABS_API_KEY, 'content-type': 'application/json' },
      body: JSON.stringify({ text: line, model_id: model }),
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) throw new Error(`ElevenLabs said ${res.status}: ${(await res.text()).replace(/\s+/g, ' ').slice(0, 160)}`);
    voiceUse.credits += Number(res.headers.get('character-cost')) || 0; // counted as it is spent, so a failed reel still shows what it cost
    const file = path.join(dir, `vo-${pad(i)}.mp3`);
    await writeFile(file, Buffer.from(await res.arrayBuffer()));
    const p = await probe(file);
    const dur = Number(p.format.duration);
    if (!(dur > 0.2)) throw new Error('ElevenLabs returned an empty clip');
    return { file, rate: Number(p.streams[0].sample_rate) || 44100, age, dur: dur / age };
  });
  voiceUse.by = `elevenlabs ${voiceId} (${model})`;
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

// lines: one string per beat ('' = no narration). Returns one entry per beat: null or { file, dur, rate, age }.
// `age` below 1 lowers and slows the voice (the renderer applies it); dur already accounts for that.
export async function speak(lines, { voice, speed = 1, age = 1, eleven: cloud, dir }) {
  await mkdir(dir, { recursive: true });
  voiceUse.by = '';
  voiceUse.credits = 0;
  if (cloudVoice()) {
    try {
      return await eleven(lines, cloud, dir);
    } catch (e) {
      console.error(`${String(e.message).split('\n')[0]}. Using the local voice for this reel.`);
    }
  }
  const tts = await loadVoice();
  const out = [];
  for (const [i, line] of lines.entries()) { // one at a time: the model already uses every core
    if (!line) { out.push(null); continue; }
    const audio = await tts.generate(line, { voice, speed });
    const file = path.join(dir, `vo-${pad(i)}.wav`);
    await audio.save(file);
    out.push({ file, rate: audio.sampling_rate, age, dur: audio.audio.length / audio.sampling_rate / age });
  }
  voiceUse.by = `kokoro ${voice}`;
  return out;
}
