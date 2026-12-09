// node:util: promisify (with util.promisify.custom, which child_process.execFile carries) and a plain format.
const custom = Symbol.for('nodejs.util.promisify.custom');
export function promisify(fn) {
  if (fn[custom]) return fn[custom];
  return (...args) => new Promise((res, rej) => fn(...args, (e, v) => (e ? rej(e) : res(v))));
}
promisify.custom = custom;
export const format = (...a) => a.map(String).join(' ');
export const inspect = x => { try { return JSON.stringify(x); } catch { return String(x); } };
export default { promisify, format, inspect };
