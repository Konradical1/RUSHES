// Packages the logic imports but never calls on the phone (exifr reads EXIF at ingest, kokoro-js is the Mac's stand-in voice, the
// Anthropic client sends the server's calls: on the phone story() gets a host send instead). Any use throws.
const no = name => () => { throw new Error(`${name} is not available on this device`); };
export default class Unavailable {
  constructor() { throw new Error('the Anthropic client is not in the bundle: pass story() a send'); }
  static parse = no('exifr.parse');
}
export const KokoroTTS = { from_pretrained: no('kokoro-js') };
