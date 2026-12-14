// Local preview: `npm run dev` in dashboard/ -> http://127.0.0.1:4870. Serves public/ and runs the api/ handlers the way Vercel
// does (req.body, res.status().json()), with vercel.json's content policy so anything it would block shows here first.
// Here you are signed in already (a session is put on every request); SIGNED_OUT=1 shows the sign-in page instead.
// Not part of the deployed site: Vercel serves public/ and api/ only.
import http from 'node:http';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { mint } from './lib/session.mjs';

const dir = path.dirname(fileURLToPath(import.meta.url)), pub = path.join(dir, 'public');
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript', css: 'text/css', woff2: 'font/woff2', svg: 'image/svg+xml', txt: 'text/plain' };
const CSP = "default-src 'self'; img-src 'self' data:; font-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";
process.env.SESSION_SECRET ??= randomBytes(32).toString('hex');

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname.startsWith('/api/')) {
      const { default: handler } = await import(`./api/${path.basename(url.pathname)}.js`);
      let raw = ''; for await (const c of req) raw += c;
      try { req.body = raw ? JSON.parse(raw) : undefined; } catch { req.body = undefined; }
      if (!process.env.SIGNED_OUT) req.headers.cookie = `s=${mint(process.env.SESSION_SECRET)}`;
      res.status = c => { res.statusCode = c; return res; };
      res.json = o => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(o)); };
      return await handler(req, res);
    }
    const file = path.join(pub, path.normalize(url.pathname === '/' ? '/index.html' : url.pathname));
    if (!file.startsWith(pub)) throw new Error('outside');
    const body = await readFile(file);
    res.setHeader('content-type', TYPES[path.extname(file).slice(1)] ?? 'application/octet-stream');
    res.setHeader('Content-Security-Policy', CSP);
    res.end(body);
  } catch { res.statusCode = 404; res.end('not found'); }
}).listen(4870, '127.0.0.1', () => console.log('http://127.0.0.1:4870'));
