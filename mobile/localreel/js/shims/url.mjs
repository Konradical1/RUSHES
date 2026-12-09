// node:url: file URLs only.
export const URL = globalThis.URL;
export const fileURLToPath = u => decodeURIComponent(new URL(String(u?.href ?? u)).pathname);
export const pathToFileURL = p => new URL(`file://${encodeURI(p)}`);
export default { URL, fileURLToPath, pathToFileURL };
