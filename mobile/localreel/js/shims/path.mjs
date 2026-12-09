// node:path, POSIX only (the engine's paths on the phone are the app's own).
const norm = p => {
  const abs = p.startsWith('/'), out = [];
  for (const s of p.split('/')) { if (s === '..') { if (out.length && out.at(-1) !== '..') out.pop(); else if (!abs) out.push('..'); } else if (s && s !== '.') out.push(s); }
  return (abs ? '/' : '') + out.join('/') || (abs ? '/' : '.');
};
export const sep = '/', delimiter = ':';
export const normalize = norm;
export const join = (...ps) => norm(ps.filter(p => p !== '').join('/'));
export const resolve = (...ps) => { let r = ''; for (const p of ps) r = p.startsWith('/') ? p : `${r}/${p}`; return norm(r.startsWith('/') ? r : `/${r}`); };
export const dirname = p => { const s = p.replace(/\/+$/, ''), i = s.lastIndexOf('/'); return i < 0 ? '.' : i === 0 ? '/' : s.slice(0, i); };
export const basename = (p, ext) => { const b = p.replace(/\/+$/, '').split('/').pop(); return ext && b.endsWith(ext) ? b.slice(0, -ext.length) : b; };
export const extname = p => { const b = basename(p), i = b.lastIndexOf('.'); return i > 0 ? b.slice(i) : ''; };
export const isAbsolute = p => p.startsWith('/');
export const relative = (from, to) => { const a = resolve(from).split('/').filter(Boolean), b = resolve(to).split('/').filter(Boolean); let i = 0; while (i < a.length && a[i] === b[i]) i++; return [...a.slice(i).map(() => '..'), ...b.slice(i)].join('/'); };
const path = { sep, delimiter, normalize, join, resolve, dirname, basename, extname, isAbsolute, relative };
path.posix = path;
export const posix = path;
export default path;
