// node:crypto createHash for sha1 and sha256, in plain JS. The seeded pickers (effects, transitions, music, arrangement) read the first
// 4 bytes of a sha1, so this must give Node's exact digest: strings are hashed as UTF-8, as Node does. digest() returns the bytes with
// readUInt32BE (all the engine reads of a Buffer), digest('hex') the hex string.
const utf8 = s => new TextEncoder().encode(s);
const rotl = (x, n) => (x << n) | (x >>> (32 - n));
function blocks(bytes) { // padded message as 32-bit big-endian words
  const n = bytes.length, words = new Uint32Array((((n + 9 + 63) >> 6) << 4));
  for (let i = 0; i < n; i++) words[i >> 2] |= bytes[i] << (24 - (i & 3) * 8);
  words[n >> 2] |= 0x80 << (24 - (n & 3) * 8);
  const bits = n * 8;
  words[words.length - 1] = bits >>> 0;
  words[words.length - 2] = Math.floor(bits / 2 ** 32);
  return words;
}
function sha1(bytes) {
  const w = blocks(bytes), W = new Uint32Array(80);
  let [a0, b0, c0, d0, e0] = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0];
  for (let i = 0; i < w.length; i += 16) {
    for (let t = 0; t < 80; t++) W[t] = t < 16 ? w[i + t] : rotl(W[t - 3] ^ W[t - 8] ^ W[t - 14] ^ W[t - 16], 1);
    let a = a0, b = b0, c = c0, d = d0, e = e0;
    for (let t = 0; t < 80; t++) {
      const f = t < 20 ? (b & c) | (~b & d) : t < 40 ? b ^ c ^ d : t < 60 ? (b & c) | (b & d) | (c & d) : b ^ c ^ d;
      const k = t < 20 ? 0x5a827999 : t < 40 ? 0x6ed9eba1 : t < 60 ? 0x8f1bbcdc : 0xca62c1d6;
      const x = (rotl(a, 5) + f + e + k + W[t]) | 0;
      e = d; d = c; c = rotl(b, 30); b = a; a = x;
    }
    a0 = (a0 + a) | 0; b0 = (b0 + b) | 0; c0 = (c0 + c) | 0; d0 = (d0 + d) | 0; e0 = (e0 + e) | 0;
  }
  return [a0, b0, c0, d0, e0];
}
const K = [0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2];
function sha256(bytes) {
  const w = blocks(bytes), W = new Uint32Array(64), H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));
  for (let i = 0; i < w.length; i += 16) {
    for (let t = 0; t < 64; t++) W[t] = t < 16 ? w[i + t] : (W[t - 16] + (rotr(W[t - 15], 7) ^ rotr(W[t - 15], 18) ^ (W[t - 15] >>> 3)) + W[t - 7] + (rotr(W[t - 2], 17) ^ rotr(W[t - 2], 19) ^ (W[t - 2] >>> 10))) | 0;
    let [a, b, c, d, e, f, g, h] = H;
    for (let t = 0; t < 64; t++) {
      const t1 = (h + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[t] + W[t]) | 0, t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    [a, b, c, d, e, f, g, h].forEach((v, k) => { H[k] = (H[k] + v) | 0; });
  }
  return H;
}
const ALGS = { sha1, sha256 };
const toBytes = words => { const out = new Uint8Array(words.length * 4); words.forEach((v, i) => { out[i * 4] = v >>> 24; out[i * 4 + 1] = (v >>> 16) & 255; out[i * 4 + 2] = (v >>> 8) & 255; out[i * 4 + 3] = v & 255; }); return out; };
export function createHash(alg) {
  const fn = ALGS[String(alg).toLowerCase()];
  if (!fn) throw new Error(`createHash: no ${alg} on device (sha1, sha256)`);
  const parts = [];
  return {
    update(x) { parts.push(typeof x === 'string' ? utf8(x) : x instanceof Uint8Array ? x : new Uint8Array(x)); return this; },
    digest(enc) {
      const n = parts.reduce((s, p) => s + p.length, 0), all = new Uint8Array(n);
      let o = 0; for (const p of parts) { all.set(p, o); o += p.length; }
      const out = toBytes(fn(all));
      if (enc === 'hex') return [...out].map(b => b.toString(16).padStart(2, '0')).join('');
      if (enc) throw new Error(`digest('${enc}') is not on device (hex, or none)`);
      return Object.assign(out, { readUInt32BE: (k = 0) => ((out[k] << 24) | (out[k + 1] << 16) | (out[k + 2] << 8) | out[k + 3]) >>> 0 });
    },
  };
}
export const randomUUID = () => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => ((Math.random() * 16) | (c === 'y' ? 8 : 0)).toString(16));
export default { createHash, randomUUID };
