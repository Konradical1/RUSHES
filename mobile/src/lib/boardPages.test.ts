import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergePage, pageOf } from './boardPages.ts';

const page = (start: number) => Array.from({ length: 50 }, (_, i) => ({ userId: String(start+i), position: start+i+1 }));
test('visible positions, including a far jump, are independent of ranks', () => {
  assert.deepEqual([1,50,51,100,101,1456].map(pageOf), [0,0,50,50,100,1450]);
  const got = mergePage(page(0), page(1450), 1450, 1500, [0]);
  assert.equal(got.rows[55].position, 1456);
  assert.deepEqual(got.loaded, [1450,0]);
});
test('pages evict distant rows but retain podium, deduplicate moving players and accept a short last page', () => {
  let state = { rows: page(0), loaded: [0] };
  for (let i=50; i<=550; i+=50) state = mergePage(state.rows, page(i), i, 601, state.loaded);
  const got = mergePage(state.rows, [{ position:601,userId:'595' }],600,601,state.loaded);
  assert.equal(got.rows[0].position,1);
  assert.equal(got.rows.at(-1)?.position,601);
  assert.equal(got.rows.filter(r=>r.userId==='595').length,1);
  assert.ok(got.rows.length<=350 && !got.loaded.includes(50));
});
