import { promises } from './fs.mjs';
export const { readFile, readdir, stat, lstat, writeFile, appendFile, mkdir, rm, unlink, rename, copyFile, cp, access, open } = promises;
export default promises;
