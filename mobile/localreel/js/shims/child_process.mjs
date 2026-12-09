// node:child_process. No processes in an app: execFile asks the host (RushesHost.exec(cmd, args) -> {stdout, stderr} or a Promise of it),
// and fails when it has none. ff.mjs runs ffmpeg and ffprobe through this, so every media step the logic still calls arrives here as data.
const promised = async (cmd, args = []) => {
  const h = globalThis.RushesHost;
  if (!h?.exec) throw Object.assign(new Error(`no ${cmd} on this device`), { code: 'ENOSYS', stderr: '' });
  const r = await h.exec(String(cmd), (args ?? []).map(String));
  if (r?.error) throw Object.assign(new Error(r.error), { stderr: r.stderr ?? r.error });
  return { stdout: r?.stdout ?? '', stderr: r?.stderr ?? '' };
};
export function execFile(cmd, args, opts, cb) {
  const done = [opts, cb].find(f => typeof f === 'function');
  promised(cmd, args).then(r => done?.(null, r.stdout, r.stderr), e => done?.(e));
}
execFile[Symbol.for('nodejs.util.promisify.custom')] = promised;
const none = name => () => { throw new Error(`child_process.${name} is not available on this device`); };
export const spawn = none('spawn'), exec = none('exec'), execSync = none('execSync'), execFileSync = none('execFileSync'), fork = none('fork');
export default { execFile, spawn, exec, execSync, execFileSync, fork };
