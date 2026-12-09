// Free names in the engine's files that esbuild points here (build.mjs inject): process, and the file URL that stands for import.meta.url.
import proc from './process.mjs';
import { urlOf } from './root.mjs';
export const process = proc;
export const __rushes_url = rel => urlOf(rel);
