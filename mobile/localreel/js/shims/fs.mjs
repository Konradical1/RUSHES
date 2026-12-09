// node:fs and node:fs/promises for the logic: an in-memory overlay (files embedded at build time, relative to the root, and whatever the
// logic writes) over the host's files (RushesHost.readFile(path, asText) -> string | Uint8Array | null, exists(path) -> bool,
// list(dir) -> [names] | null). Nothing is ever written to the device's disk from here.
// What the logic really reads (2026-12-09): lib/genres/<id>.json (embedded), the fonts folder's listing and files (embedded: names only), assets/leaks-local/
// manifest.json and its files' existence (transitions), assets/sfx-local message sounds' existence (chatPings), cache/sfx-levels.json and each
// effect's bytes (levelFx hashes them), cache/bleep-3.wav's existence (censor).
import { root } from './root.mjs';
import { fileURLToPath } from './url.mjs';
import EMBED from 'rushes:embedded';

const host = () => globalThis.RushesHost ?? {};
export const mem = new Map(); // absolute path -> string | Uint8Array | anything the logic wrote
const enoent = p => Object.assign(new Error(`ENOENT: no such file or directory, open '${p}'`), { code: 'ENOENT', path: p });
export const toPath = p => (typeof p === 'string' ? (p.startsWith('file:') ? fileURLToPath(p) : p) : p?.href ? fileURLToPath(p.href) : String(p));
const rel = p => (p.startsWith(`${root()}/`) ? p.slice(root().length + 1) : null);
const decode = b => { let s = ''; for (let i = 0; i < b.length;) { const c = b[i++]; const n = c < 0x80 ? c : c < 0xe0 ? ((c & 31) << 6) | (b[i++] & 63) : c < 0xf0 ? ((c & 15) << 12) | ((b[i++] & 63) << 6) | (b[i++] & 63) : ((c & 7) << 18) | ((b[i++] & 63) << 12) | ((b[i++] & 63) << 6) | (b[i++] & 63); s += String.fromCodePoint(n); } return s; };
// Bytes as the logic uses a Buffer: story() sends pictures as readFile(...).toString('base64').
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function base64(b) {
  let s = '';
  for (let i = 0; i < b.length; i += 3) { const n = (b[i] << 16) | ((b[i + 1] ?? 0) << 8) | (b[i + 2] ?? 0); s += B64[n >> 18] + B64[(n >> 12) & 63] + (i + 1 < b.length ? B64[(n >> 6) & 63] : '=') + (i + 2 < b.length ? B64[n & 63] : '='); }
  return s;
}
const bytesOf = v => { const b = typeof v === 'string' ? new TextEncoder().encode(v) : v; b.toString = function (enc) { return enc === 'base64' ? base64(this) : enc ? decode(this) : Uint8Array.prototype.toString.call(this); }; return b; };

function look(p) {
  const f = toPath(p), r = rel(f);
  if (mem.has(f)) return mem.get(f);
  if (r != null && r in EMBED.files) return EMBED.files[r];
  return host().readFile?.(f, true) ?? null;
}
export function readFileSync(p, opts) {
  const enc = typeof opts === 'string' ? opts : opts?.encoding, f = toPath(p), r = rel(f);
  let v = mem.has(f) ? mem.get(f) : r != null && r in EMBED.files ? EMBED.files[r] : host().readFile?.(f, !!enc);
  if (v == null) throw enoent(f);
  return enc ? (typeof v === 'string' ? v : decode(v)) : bytesOf(v);
}
export function existsSync(p) {
  const f = toPath(p), r = rel(f);
  if (mem.has(f) || (r != null && (r in EMBED.files || r in EMBED.dirs || EMBED.exists.includes(r)))) return true;
  return !!host().exists?.(f);
}
export function readdirSync(p) {
  const f = toPath(p), r = rel(f);
  const got = r != null && r in EMBED.dirs ? EMBED.dirs[r] : host().list?.(f);
  if (!got) throw enoent(f);
  return [...got];
}
export const statSync = p => { if (!existsSync(p)) throw enoent(toPath(p)); const v = look(p); return { size: v?.length ?? 0, mtimeMs: 0, isFile: () => v != null, isDirectory: () => v == null }; };
export const writeFileSync = (p, data) => { mem.set(toPath(p), data); };
export const appendFileSync = () => {}; // ff.mjs's run log
export const mkdirSync = () => {}, rmSync = p => { mem.delete(toPath(p)); }, unlinkSync = rmSync;

const later = fn => async (...a) => fn(...a);
export const promises = {
  readFile: later(readFileSync), readdir: later(readdirSync), stat: later(statSync), lstat: later(statSync),
  writeFile: later(writeFileSync), appendFile: later(() => {}), mkdir: later(() => {}), rm: later(rmSync), unlink: later(rmSync),
  // A file the host made (a piece's descriptor written by exec, censor.mjs's -censored / -quiet copies) is renamed by the host: RushesHost.rename(from, to).
  rename: later((a, b) => { if (mem.has(toPath(a))) { mem.set(toPath(b), mem.get(toPath(a))); mem.delete(toPath(a)); } else host().rename?.(toPath(a), toPath(b)); }),
  copyFile: later((a, b) => { mem.set(toPath(b), look(a)); }), cp: later(() => {}),
  access: later(p => { if (!existsSync(p)) throw enoent(toPath(p)); }),
  open: later(p => { throw Object.assign(new Error(`open ${toPath(p)}: no file handles on device`), { code: 'ENOSYS' }); }),
};
export default { readFileSync, existsSync, readdirSync, statSync, writeFileSync, appendFileSync, mkdirSync, rmSync, unlinkSync, promises };
