// Makes site/{privacy,terms,support,credits}.html from Markdown and _src/page.html (docs/site/spec.md 10.2).
//   node site/_src/pages.mjs           writes the four pages
//   node site/_src/pages.mjs --check   writes nothing; exits 1 if a committed page differs from its source
// No dependencies. The legal words are never changed here: privacy and terms come from docs/legal as they are.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const PAGES = [
  ['privacy', '../../docs/legal/privacy.md', 'Privacy Policy · RUSHES', 'What RUSHES collects, where it goes and how to delete it. No ads, no tracking.'],
  ['terms', '../../docs/legal/terms.md', 'Terms of Use · RUSHES', 'The rules for using RUSHES: who can use it, what you can post, the daily three and the Board.'],
  ['support', './support.md', 'Support · RUSHES', 'Get help with RUSHES: getting the app, the daily three, your reel, report and block, deleting your account.'],
  ['credits', './credits.md', 'Credits · RUSHES', 'The music, voices, pictures and fonts in RUSHES, with the credit lines their licences ask for.'],
];

// An apostrophe after a letter ("can't", "friends'") becomes a curly one, as on the home page (the words don't change).
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/(\w)'/g, '$1’');
// "quoted words" get curly quotes too, except on /credits, whose credit lines stay exactly as their licences give them.
const curl = (md) => md.replace(/"([^"\n]+)"/g, '“$1”');
const attr = (s) => esc(s).replace(/"/g, '&quot;');
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const EMAIL = /^[\w.+-]+@[\w-]+(?:\.[\w-]+)+$/;
// The words with a stop after the last one; the last word and its stop never break apart.
function stopped(words, cls = 'stop', extra = '') {
  const i = words.lastIndexOf(' ') + 1;
  return `${esc(words.slice(0, i))}<span class="nw">${esc(words.slice(i))}<span class="${cls}"${extra}><span class="sr">.</span></span></span>`;
}

// [text](url), bare http(s) URLs, email addresses and rushes.day/get become links. Everything else is escaped.
const LINK = /\[([^\]]+)\]\(([^)\s]+)\)|(https?:\/\/[^\s<>"]*[^\s<>".,;:)])|([\w.+-]+@[\w-]+(?:\.[\w-]+)+)|\brushes\.day\/get\b/g;
function inline(text) {
  let out = '';
  let last = 0;
  for (const m of text.matchAll(LINK)) {
    const [all, label, url, bare, mail] = m;
    const [href, words] = label ? [url, label] : bare ? [bare, bare] : mail ? [`mailto:${mail}`, mail] : ['/get', all];
    // A bare URL may break after a slash, never mid-word ("4.0/" stays whole on phones).
    const shown = bare ? esc(words).replace(/\/(?!\/)/g, '/<wbr>') : esc(words);
    out += `${esc(text.slice(last, m.index))}<a href="${attr(href)}">${shown}</a>`;
    last = m.index + all.length;
  }
  return out + esc(text.slice(last));
}

function render(md) {
  const page = { h1: '', updated: '', toc: [], body: [] };
  let run = null; // consecutive lines of one kind: 'ul', 'quote' or 'p'
  let open = false; // inside a <section>
  const flush = () => {
    if (!run) return;
    const { kind, lines } = run;
    if (kind === 'ul') page.body.push(`<ul>\n${lines.map((l) => `<li>${inline(l)}</li>`).join('\n')}\n</ul>`);
    else if (kind === 'quote') page.body.push(`<blockquote>${lines.map(inline).join('<br>\n')}</blockquote>`);
    else {
      const text = lines.join(' ');
      const html = inline(text);
      page.body.push(`<p>${EMAIL.test(text) ? html.replace('<a ', '<a class="big-mail" ') : html}</p>`);
    }
    run = null;
  };
  for (const line of md.replace(/^\s*<!--[\s\S]*?-->\s*/, '').split('\n')) {
    if (line.startsWith('# ')) { flush(); page.h1 = stopped(line.slice(2).replace(/\.$/, ''), 'stop always', ' data-dot'); continue; }
    if (line.startsWith('Last updated')) { flush(); page.updated = `<p class="t-caption updated">${esc(line)}</p>`; continue; }
    if (line.startsWith('## ')) {
      flush();
      const words = line.slice(3).trim();
      const id = slug(words);
      page.body.push(`${open ? '</section>\n' : ''}<section>\n<h2 id="${id}">${esc(words)}</h2>`);
      page.toc.push(`<li><a class="link" href="#${id}">${stopped(words)}</a></li>`);
      open = true;
      continue;
    }
    const kind = line.startsWith('- ') ? 'ul' : line.startsWith('> ') ? 'quote' : line.trim() ? 'p' : null;
    if (run && run.kind !== kind) flush();
    if (kind) (run ??= { kind, lines: [] }).lines.push(kind === 'p' ? line.trim() : line.slice(2));
  }
  flush();
  if (open) page.body.push('</section>');
  return page;
}

const tpl = readFileSync(here('./page.html'), 'utf8');
const check = process.argv.includes('--check');
const stale = [];
for (const [name, src, title, description] of PAGES) {
  const md = readFileSync(here(src), 'utf8');
  const page = render(name === 'credits' ? md : curl(md));
  const nav = name === 'support' ? '<a class="link" href="/">Back to RUSHES</a>' : '<a class="link" href="/support">Support</a>';
  const vals = {
    title: attr(title), description: attr(description), canonical: `https://rushes.day/${name}`, nav,
    h1: page.h1, updated: page.updated, toc: page.toc.join('\n'), body: page.body.join('\n'),
  };
  const html = tpl.replace(/\{\{(\w+)\}\}/g, (_, k) => vals[k]);
  const out = here(`../${name}.html`);
  if (!check) writeFileSync(out, html);
  else if (!existsSync(out) || readFileSync(out, 'utf8') !== html) stale.push(`${name}.html`);
}
if (stale.length) {
  console.error(`stale: ${stale.join(', ')}. Run node site/_src/pages.mjs and commit the result.`);
  process.exit(1);
}
