// Where the engine "lives" on this device: every path the logic builds from import.meta.url starts here (build.mjs puts
// __rushesUrl('lib/<file>') in place of import.meta.url). The host sets globalThis.RUSHES_ROOT before the bundle loads; parity uses the
// worktree's engine folder, so every path in a timeline is the one the Mac wrote.
export const root = () => String(globalThis.RUSHES_ROOT ?? '/engine').replace(/\/+$/, '');
export const urlOf = rel => `file://${root()}/${rel}`;
