// process: env (the engine's RUSHES_* switches, set by the host through RushesEngine.env), platform, and the handful of calls the logic makes.
export const env = {};
const process = {
  env, platform: 'ios', argv: [], pid: 1, versions: {}, exitCode: 0,
  cwd: () => '/', exit: code => { throw new Error(`process.exit(${code}) on device`); }, nextTick: (f, ...a) => queueMicrotask(() => f(...a)),
  loadEnvFile() { throw new Error('no .env on device'); }, setUncaughtExceptionCaptureCallback() {}, on() { return process; }, hrtime: { bigint: () => BigInt(Math.round(performance.now() * 1e6)) },
};
export default process;
