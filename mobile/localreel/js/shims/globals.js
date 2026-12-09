// What a bare JSContext lacks and the engine's logic touches (checked 2026-12-09: no URL, setTimeout, AbortController, TextEncoder,
// performance, queueMicrotask, structuredClone, crypto). A classic script: build.mjs puts it in front of the bundle. Host hooks come from
// globalThis.RushesHost (README.md); without them timers never fire and now() is Date.now().
(function (g) {
  const host = () => g.RushesHost || {};
  if (!g.console) g.console = { log() {}, info() {}, warn() {}, error() {}, debug() {} };
  if (!g.performance) g.performance = { now: () => (host().now ? host().now() : Date.now()) };
  if (!g.queueMicrotask) g.queueMicrotask = f => { Promise.resolve().then(f); };
  if (!g.structuredClone) g.structuredClone = x => (x === undefined ? x : JSON.parse(JSON.stringify(x))); // ponytail: plain data only

  // Timers: the host's (RushesHost.setTimeout(fn, ms) -> id, clearTimeout(id)). The engine sets them only for deadlines (AbortSignal.timeout).
  if (!g.setTimeout) {
    let next = 1;
    const parked = new Map();
    g.setTimeout = (fn, ms = 0, ...args) => {
      const h = host();
      if (h.setTimeout) return h.setTimeout(() => fn(...args), ms);
      const id = next++; parked.set(id, fn); return id; // no host clock: it never fires
    };
    g.clearTimeout = id => { const h = host(); if (h.clearTimeout) h.clearTimeout(id); else parked.delete(id); };
  }

  if (!g.AbortController) {
    class AbortSignal {
      constructor() { this.aborted = false; this.reason = undefined; this._l = []; this.onabort = null; }
      addEventListener(type, fn) { if (type === 'abort') this._l.push(fn); }
      removeEventListener(type, fn) { this._l = this._l.filter(f => f !== fn); }
      throwIfAborted() { if (this.aborted) throw this.reason; }
      _fire(reason) {
        if (this.aborted) return;
        this.aborted = true;
        this.reason = reason ?? Object.assign(new Error('This operation was aborted'), { name: 'AbortError' });
        for (const f of [...this._l, ...(this.onabort ? [this.onabort] : [])]) try { f.call(this, { type: 'abort', target: this }); } catch { /* a listener never stops the others */ }
      }
      static timeout(ms) { const s = new AbortSignal(); setTimeout(() => s._fire(Object.assign(new Error('The operation timed out'), { name: 'TimeoutError' })), ms); return s; }
      static any(list) { const s = new AbortSignal(); for (const x of list) { if (x.aborted) { s._fire(x.reason); break; } x.addEventListener('abort', () => s._fire(x.reason)); } return s; }
      static abort(reason) { const s = new AbortSignal(); s._fire(reason); return s; }
    }
    g.AbortSignal = AbortSignal;
    g.AbortController = class { constructor() { this.signal = new AbortSignal(); } abort(reason) { this.signal._fire(reason); } };
  }

  if (!g.TextEncoder) {
    g.TextEncoder = class {
      encode(str = '') {
        const out = [];
        for (const ch of String(str)) {
          let c = ch.codePointAt(0);
          if (c >= 0xd800 && c <= 0xdfff) c = 0xfffd; // a lone surrogate, as Node writes it
          if (c < 0x80) out.push(c);
          else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
          else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
          else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
        }
        return new Uint8Array(out);
      }
    };
  }

  // URL: enough for file: URLs the engine builds from import.meta.url (new URL(rel, base), .href, .pathname) and http(s) strings.
  if (!g.URL) {
    const norm = p => { const out = []; for (const s of p.split('/')) { if (s === '..') out.pop(); else if (s !== '.' && s !== '') out.push(s); } return `/${out.join('/')}${/\/\.{0,2}$/.test(p) && out.length ? '/' : ''}`; };
    g.URL = class URL {
      constructor(input, base) {
        const s = String(input instanceof URL ? input.href : input);
        const m = /^([a-z][a-z0-9+.-]*:)(\/\/[^/?#]*)?([^?#]*)(\?[^#]*)?(#.*)?$/i.exec(s);
        if (m) { this.protocol = m[1].toLowerCase(); this.host = (m[2] ?? '').slice(2); this.pathname = norm(m[3] || '/'); this.search = m[4] ?? ''; this.hash = m[5] ?? ''; }
        else {
          if (base == null) throw new TypeError(`Invalid URL: ${s}`);
          const b = new URL(base), [, path = '', search = '', hash = ''] = /^([^?#]*)(\?[^#]*)?(#.*)?$/.exec(s);
          Object.assign(this, { protocol: b.protocol, host: b.host, search, hash });
          this.pathname = norm(path.startsWith('/') ? path : b.pathname.replace(/[^/]*$/, '') + path);
        }
        this.hostname = this.host.replace(/:\d+$/, '');
      }
      get href() { return `${this.protocol}${this.protocol === 'file:' || this.host ? `//${this.host}` : ''}${this.pathname}${this.search}${this.hash}`; }
      toString() { return this.href; }
      toJSON() { return this.href; }
    };
  }
})(globalThis);
