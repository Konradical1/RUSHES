// Where a reel's music and a genre's own sounds come from (rushes.mjs uses both).
import path from 'node:path';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';

// A style's bed in assets/music/beds.json is one track or a list. From a list each roll gets one track (the same roll keeps it),
// and a track marked rare comes up for about one roll in ten. A track whose file is missing is skipped: assets/music/local/
// is not in git (tools/get-music.sh fetches it). has(file) says whether a file is there.
export function pickBed(beds, roll, has = () => true) {
  const all = [beds ?? []].flat().filter(b => has(b.file));
  const h = createHash('sha1').update(roll).digest().readUInt32BE(0), usual = all.filter(x => !x.rare), rare = all.filter(x => x.rare);
  const k = Math.floor(h / 10); // the last digit says rare or not, the rest which track: from the same digits, rare rolls left some tracks short
  return rare.length && (h % 10 === 0 || !usual.length) ? rare[k % rare.length] : usual[k % usual.length];
}

// A genre's sound is a recording, { file } in assets/sfx/<genre id>/ (committed with its credits), or a lavfi recipe, { synth, secs },
// made on first use into assets/genres/<genre id>/<name>-<recipe hash>.wav (not committed; made again when the recipe changes).
export const soundFile = (root, genre, name, e) => (e.file
  ? path.join(root, 'assets', 'sfx', genre, e.file)
  : path.join(root, 'assets', 'genres', genre, `${name}-${createHash('sha1').update(`${e.synth}|${e.secs ?? 2}`).digest('hex').slice(0, 8)}.wav`));

// The credit line a CC BY recording needs: its row in the CREDITS.md beside it (the row naming the file), the line in backticks. Else null.
export function soundCredit(file) {
  let md = '';
  try { md = readFileSync(path.join(path.dirname(file), 'CREDITS.md'), 'utf8'); } catch { return null; }
  const row = md.split('\n').find(r => r.startsWith('|') && r.split('|')[1].split(',').map(f => f.trim()).includes(path.basename(file)));
  return /CC[ -]BY/i.test(row ?? '') ? row.match(/`([^`]+)`/)?.[1] ?? null : null;
}

// iOS message sounds on a chat's bubbles: the received ding as each friend's message lands, the sent whoosh for the owner's own.
// Apple's, so only in the gitignored assets/sfx-local (README, "Message sounds"); missing there, a chat is silent as before. Levels by
// ffmpeg: received -19 LUFS, sent -25 LUFS (both peak -13 dBFS), so 1.6 (+4 dB) and 2 (+6 dB) put them just over the bed (-16 LUFS at 0.95).
export const PINGS = { received: { file: 'message-received.wav', vol: 1.6 }, sent: { file: 'message-sent.wav', vol: 2 } };
const wordsOf = s => String(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean);
// Was a chat line sent by the phone's owner? The screenshot's text boxes (item.text from tools/sense.swift: [{ s, b: [x, y, w, h] }], 0..1)
// say: the OCR lines that are mostly this line's words sit right of the middle (every messaging app puts your own bubbles on the right).
// No boxes, or no match: received.
export function sentLine(line, ocr) {
  const want = new Set(wordsOf(line));
  const hit = (ocr ?? []).filter(l => { const w = wordsOf(l.s); return w.length && w.filter(x => want.has(x)).length / w.length >= 0.6; });
  return hit.length > 0 && hit.filter(l => l.b[0] + l.b[2] / 2 > 0.5).length * 2 > hit.length;
}
// The sounds for every chat card in a timeline (fx entries), each on its bubble's contact frame, as chatThread lays the bubbles out in
// the render. byId: the items (their OCR); chat: the look's chat style; dir: assets/sfx-local.
export async function chatPings(tl, byId, chat, dir) {
  const { chatThread } = await import('./dress.mjs'), { soundTime } = await import('./text.mjs');
  const have = Object.fromEntries(Object.entries(PINGS).filter(([, e]) => existsSync(path.join(dir, e.file))).map(([k, e]) => [k, { ...e, file: path.join(dir, e.file) }]));
  if (!have.received) return [];
  return tl.shots.filter(s => s.card?.kind === 'chat').flatMap(s => chatThread(s.card.lines, { ...chat, t0: s.t0, dur: s.dur }).filter(l => l.said).map(l => {
    const kind = have.sent && sentLine(l.said, byId.get(s.item)?.text) ? 'sent' : 'received';
    return { ...have[kind], name: `message-${kind}`, t: +soundTime(l).toFixed(3) };
  }));
}
