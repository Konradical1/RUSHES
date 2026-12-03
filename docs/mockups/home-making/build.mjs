#!/usr/bin/env node
// Joins the mockup parts in src/ into one page.
//   node build.mjs            -> index.html (every board)
//   node build.mjs home       -> preview-home.html (that part alone, for working on it)
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const read = (p) => readFileSync(join(here, p), 'utf8');

// A board is one row of phones. Each part file holds one or more <article class="concept"> with its own <style> and <script>.
const BOARDS = [
  {
    id: 'home-layouts', title: 'home', parts: ['home'],
    intro: "Three other ways to lay out your day. In all three you swipe sideways through today's pictures, the countdown to 9 stays in view, and one orange button makes the reel early.",
  },
  {
    id: 'style-pick', title: 'pick a style', parts: ['genre'],
    intro: 'Make it early (or Make my reel at 9) always lands here first. With nothing picked, the button says Surprise me.',
  },
  {
    id: 'making', title: 'making it', parts: ['making-dot', 'making-room'],
    intro: 'Making the reel gets its own screen. The dot and the wink act out each real step and the words always say which step it is on. A step loops for as long as the work takes, then the dot moves on.',
  },
  {
    id: 'games', title: 'while you wait', parts: ['games'],
    intro: 'Optional and one thumb. The current step stays pinned on top, and the reel cuts in the moment it is ready.',
  },
];

const only = process.argv.slice(2);
const wordmark = read('../../../mobile/assets/brand/wordmark.svg')
  .replace(/ id="[^"]*"/g, '')
  .replace(/<svg[^>]*>/, '<symbol id="wordmark" viewBox="0 0 482.4 100" fill="#FF6A13" fill-rule="evenodd">')
  .replace('</svg>', '</symbol>');

const boards = BOARDS.map((b) => {
  const parts = b.parts.filter((p) => (!only.length || only.includes(p)) && existsSync(join(here, 'src', `${p}.html`)));
  if (!parts.length) return '';
  return `<section class="board" id="${b.id}">
<div class="board-head"><h2 class="big">${b.title}<i>.</i></h2><p>${b.intro}</p></div>
<div class="row">
${parts.map((p) => read(`src/${p}.html`)).join('\n')}
</div>
</section>`;
}).join('\n');

const out = only.length ? `preview-${only.join('-')}.html` : 'index.html';
writeFileSync(join(here, out), read('src/shell.html').replace('<!--WORDMARK-->', wordmark).replace('<!--BOARDS-->', () => boards));
console.log(`wrote ${out}`);
