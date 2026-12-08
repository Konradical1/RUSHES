// node --test src/lib/: the in-app Terms and Privacy (app/terms.tsx, app/privacy.tsx) must say exactly what the reviewed
// copies in docs/legal/*.md say. They drifted once; this fails the moment one is edited without the other.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const lines = (text: string) => text.split('\n').map((l) => l.trimEnd()).filter(Boolean);

for (const name of ['terms', 'privacy']) {
  test(`${name}: the app's text is docs/legal/${name}.md`, () => {
    const app = /const TEXT = `([^`]*)`/.exec(read(`../app/${name}.tsx`))?.[1];
    assert.ok(app, `no TEXT in app/${name}.tsx`);
    const doc = read(`../../../docs/legal/${name}.md`).replace(/^<!--[\s\S]*?-->/, '');
    assert.deepEqual(lines(app), lines(doc));
    assert.doesNotMatch(app, /DRAFT|GOVERNING_LAW/);
  });
}
