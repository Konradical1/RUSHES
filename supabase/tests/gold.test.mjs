import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { before, test } from 'node:test';

import { PGlite } from '@electric-sql/pglite';
import { citext } from '@electric-sql/pglite/contrib/citext';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';

// As rls.test.mjs: what a Supabase project already has.
const PRELUDE = `
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
create schema extensions;
create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable
  as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth, public, extensions to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
set search_path = public, extensions;
`;

const db = new PGlite({ extensions: { citext, pg_trgm } });
const U = Object.fromEntries(['a', 'b', 'c', 'd', 'e', 'dev', 'h1', 'h2'].map((k) => [k, crypto.randomUUID()]));
const S = {}; // entry ids the tests pass along

/** As the owner (setup and peeking). */
const sql = async (text, params = []) => (await db.query(text, params)).rows;
/** As a signed-in user (a uuid; '' for none) or as 'service', in a transaction that rolls back if it throws. */
const q = (who, text, params = []) =>
  db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [who === 'service' ? '' : who]);
    await tx.exec(`set local role ${who === 'service' ? 'service_role' : 'authenticated'}`);
    return (await tx.query(text, params)).rows;
  });
const state = async who => (await q(U[who], 'select gold_state_v1() s'))[0].s;
const act = async (who,op,args={}) => (await q(U[who],'select gold_action_v1($1,$2) s',[op,JSON.stringify(args)]))[0].s;
const get = async (who,id,write=false) => q(U[who],'select * from gold_keys_v1($1,$2)',[[id],write]);
const friend = async (a,b) => {
  await q(U[a],'select request_friend($1)',[U[b]]);
  await q(U[b],'select respond_friend($1,true)',[U[a]]);
};
let crew, entry;
before(async () => {
  await db.exec(PRELUDE);
  const dir = new URL('../migrations/',import.meta.url);
  for(const f of readdirSync(dir).sort()) await db.exec(readFileSync(new URL(f,dir),'utf8'));
  await sql("select set_config('rushes.now','2026-12-10T15:00:00Z',false)");
  for (const [name,id] of Object.entries(U)) {
    await sql('insert into auth.users (id) values ($1)',[id]);
    await q(id, "select create_profile($1,'2000-01-01','UTC')",['tester.'+name]);
  }
  await sql('update profile_private set dev=(id=$1),ai_consent_at=now()',[U.dev]);
  await friend('a','dev');
  await friend('a','b');
});
test('no update gate, no account escalation, code joins free, host controls prompts', async () => {
  assert.deepEqual((await sql('select rushes_ios_release() s'))[0].s,{minimum:0,latest:0});
  assert.equal((await state('a')).tester,false);
  await assert.rejects(act('a','trial'),/invite_only/);
  await assert.rejects(act('a','join',{text:'wrong'}),/no_crew/);
  await assert.rejects(q(U.a,'select * from private.gold_testers'),/permission denied/);
  assert.equal((await state('dev')).paid,true);
  crew=(await act('dev','create',{text:'After Hours'})).crew;
  const {code}=(await state('dev')).crews[0];
  for (const who of ['a','b']) await act(who,'join',{text:code});
  assert.equal((await state('a')).crews[0].code,null);
  await assert.rejects(act('a','create',{text:'Oops'}),/gold_required/);
  await act('dev','prompt',{crew,text:'Find a shadow'});
  assert.equal((await state('a')).crews[0].prompt,'Find a shadow');
});
test('fourth photo is private, heart is reversible, prompt locks and old boards remain unchanged', async () => {
  const before = await q(U.a,'select * from board(null)');
  const {file}=await act('a','prepare',{crew});
  assert.equal((await get('b',file,true)).length,0);
  assert.equal((await get('a',file,true)).length,1);
  await act('a','publish',{file});
  assert.equal((await get('c',file)).length,0);
  assert.equal((await get('b',file)).length,1);
  assert.equal((await get('a',file,true)).length,0);
  await assert.rejects(act('a','heart',{file}),/no_photo/);
  await act('b','heart',{file});
  assert.equal((await state('a')).crews[0].photos[0].hearts,1);
  await act('b','heart',{file});
  assert.equal((await state('a')).crews[0].photos[0].hearts,0);
  await assert.rejects(act('dev','prompt',{crew,text:'New one'}),/prompt_locked/);
  assert.deepEqual(await q(U.a,'select * from board(null)'),before);
});
test('the ordinary still scores, a friend sees motion only after voting, free week survives a swap', async () => {
  const enter = async () => (await q(U.a,"select * from enter(0,'2026-12-10T14:00:00Z')"))[0].entry_id;
  entry=await enter();
  await q('service',"select score_entry($1,7,6,5,8,'good',null,null)",[entry]);
  const {file}=await act('a','prepare',{entry});
  await act('a','publish',{file});
  assert.equal((await state('a')).freeMotion,false);
  assert.equal((await get('a',entry)).length,1);
  assert.equal((await get('b',entry)).length,0);
  await q(U.b,'select vote_stars($1,4,1000)',[entry]);
  assert.equal((await get('b',entry)).length,1);
  assert.equal((await get('d',entry)).length,0);
  assert.equal((await q(U.b,'select * from board_page(null)')).some(r=>r.entry_id===entry),true);
  const stories = async k => (await q(U[k],'select rushes_friend_shots_v1() items'))[0].items;
  // Gold changes only World identity, across old and paged clients. Existing friends still see stories.
  await assert.rejects(act('a','incognito',{on:true}),/gold_required/);
  await sql("update private.gold_testers set until_at=now()+interval '1 hour' where uid=$1",[U.a]);
  await q(U.a, "select gold_action_v2('incognito',$1)",[JSON.stringify({on:true})]);
  const [hidden] = await q(U.b,'select * from board_page(0)');
  assert.equal(hidden.username,'Incognito');
  assert.equal(hidden.color,'#534767');
  assert.equal(hidden.house,false);
  assert.match(hidden.user_id,/^00000000-/);
  assert.notEqual(hidden.user_id,U.a);
  assert.equal(hidden.entry_id,entry);
  assert.equal(hidden.is_me,false);
  const photoKey = async () => (await q(U.b,'select * from entry_keys($1)',[[entry]]))[0].photo_key;
  const link = await photoKey();
  assert.match(link,/^masked\/[0-9a-f-]{36}$/);
  assert.equal(link.includes(U.a),false);
  const receipt = link.slice(7);
  const resolve = async who => (await q(who,'select resolve_world_photo($1) k',[receipt]))[0].k;
  await assert.rejects(resolve(U.b),/permission denied/);
  assert.equal(await resolve('service'),(await sql('select photo_key from entries where id=$1',[entry]))[0].photo_key);
  await sql("update private.world_photos set expires_at=now()-interval '1 second' where token=$1",[receipt]);
  assert.equal(await resolve('service'),null);
  assert.notEqual(await photoKey(),link);
  assert.equal((await q(U.a,'select * from board_page(null)'))[0].is_me,true);
  assert.deepEqual(await q(U.b,'select * from board_page(0,0,$1)',[U.a]),[]);
  assert.equal((await q(U.b,'select * from board(null)'))[0].user_id,hidden.user_id);
  assert.equal((await stories('b'))[0].user_id,U.a);
  await assert.rejects(q(U.a,'select block_world_entry($1)',[entry]),/not_visible/);
  await sql('update private.gold_testers set until_at=null where uid=$1',[U.a]);
  const [expired] = await q(U.b,'select * from board_page(0)');
  assert.equal(expired.user_id,U.a);
  assert.equal(expired.score,hidden.score);
  assert.doesNotMatch(await photoKey(),/^masked/);
  await sql('update private.gold_testers set incognito=false where uid=$1',[U.a]);
  const shot = (await stories('b')).find(r=>r.entry_id===entry);
  assert.equal(shot.rank,(await q(U.b,'select * from board_page(0)')).find(r=>r.entry_id===entry).rank);
  assert.deepEqual(await stories('c'),[]);
  await sql('update entries set face=true where id=$1',[entry]);
  await assert.rejects(q(U.d,'select block_world_entry($1)',[entry]),/not_visible/);
  assert.equal((await stories('b')).length,1);
  await q(U.b,'select block_world_entry($1)',[entry]);
  assert.deepEqual(await stories('b'),[]);
  await sql('delete from blocks where blocker=$1 and blocked=$2',[U.b,U.a]);
  await friend("a","b");
  const next=await enter();
  assert.equal((await get('a',entry)).length,0);
  await assert.rejects(act('a','prepare',{entry:next}),/weekly_limit/);
});
test('trials, tickets, challenges, wars and host expiry are enforced on the server', async () => {
  await act('a','trial');
  await assert.rejects(act('a','prompt',{crew,text:'Mine now'}),/host_only/);
  await act('a','incognito',{on:true});
  assert.equal((await state('a')).incognito,true);
  await act('a','ticket',{target:U.b});
  assert.equal((await state('b')).paid,true);
  assert.equal((await state('a')).ticket,false);
  await assert.rejects(act('a','ticket',{target:U.c}),/friend_required/);
  await act('a','challenge',{target:U.dev,slot:1});
  assert.equal((await state('dev')).challenges[0].slot,1);
  const team=(await act('a','create',{text:'Tide'})).crew;
  const code=(await state('a')).crews.find(c=>c.id===team).code;
  await act('dev','war',{crew,text:code});
  const war=(await state('a')).crews.find(c=>c.id===team).wars[0].id;
  await act('a','accept',{crew:team,war});
  assert.equal((await state('dev')).crews[0].wars[0].accepted,true);
  await sql("update private.gold_testers set until_at=now()-interval '1 day' where uid=$1",[U.a]);
  assert.equal((await state('a')).crews.some(c=>c.id===team),false);
  assert.equal((await state('a')).incognito,false);
  await assert.rejects(act('a','trial'),/trial_used/);
  await assert.rejects(act('b','join',{text:code}),/no_crew/);
});

const v2 = async (k,op,args={}) => (await q(U[k],'select gold_action_v2($1,$2) s',[op,JSON.stringify(args)]))[0].s;
const me2 = async k => (await q(U[k],'select gold_state_v2() s'))[0].s;
const search = async (k,term='',war=null) => (await q(U[k],'select crew_search_v1($1,0,$2) s',[term,war]))[0].s;

test('directory keeps both join modes discoverable without disclosing private data or granting Gold',async()=>{
  await sql('insert into private.gold_testers(uid) values($1)',[U.c]);
  assert.deepEqual(await search('d'),[]);
  assert.deepEqual((await me2('c')).crews,[]);
  const [row]=await search('c','HOURS');
  assert.equal(row.id,crew);
  assert.equal(row.public,false);
  assert.deepEqual(Object.keys(row).sort(),['art','cover','id','joined','name','players','public','removed']);
  await assert.rejects(v2('c','join_public',{crew}),/code_required/);
  await assert.rejects(v2('b','customize',{crew,public:true}),/host_only/);
  await v2('dev','customize',{crew,public:true,art:'swell'});
  await v2('c','join_public',{crew});
  const guest=await me2('c');
  assert.equal(guest.crews[0].code,null);
  assert.equal(guest.crews[0].art,'swell');
  assert.equal(guest.paid,false);
  await v2('dev','remove',{crew,target:U.c});
  await assert.rejects(v2('c','join_public',{crew}),/code_required/);
  await v2('dev','customize',{crew,public:false});
  const pin=(await me2('dev')).crews[0].code;
  const legacy=(await state('dev')).crews[0].code;
  assert.match(pin,/^[A-Z2-9]{6}$/);
  assert.equal(legacy.length,12);
  await v2('c','join',{text:pin.toLowerCase()});
  await act('dev','rotate',{crew});
  assert.equal((await v2('d','join',{text:pin})).error,'no_crew');
  await assert.rejects(v2('d','join',{text:legacy}),/no_crew/);
  assert.notEqual((await me2('dev')).crews[0].code,pin);
  for(let i=0;i<11;i++) await v2('d','join',{text:'WRONG!'});
  assert.equal((await v2('d','join',{text:pin})).error,'slow_down');
});
test('only hosts can set staged photos and trophies. Only current banners can be signed',async()=>{
  const {file}=await v2('dev','stage_cover');
  assert.equal((await get('dev',file,true)).length,1);
  assert.equal((await get('b',file,true)).length,0);
  assert.equal((await get('dev',file)).length,0);
  await assert.rejects(v2('b','customize',{crew,cover:file}),/host_only/);
  await assert.rejects(v2('b','create',{text:'Another',cover:file}),/bad_art/);
  await v2('dev','customize',{crew,cover:file});
  assert.equal((await get('dev',file,true)).length,0);
  assert.equal((await get('a',file)).length,1);
  assert.equal((await get('d',file)).length,0);
  assert.equal((await me2('a')).crews[0].photos.length,1);
  await v2('dev','customize',{crew,art:'orbit',cover:null});
  assert.equal((await get('a',file)).length,0);
  await v2('dev','trophy',{crew,text:'Afterglow'});
  assert.equal((await me2('a')).crews[0].trophy,'Afterglow');
  assert.equal((await me2('dev')).weekScores.length,7);
});
test('challenge by id, decline, rematch and accept, without revealing a private code', async()=>{
  const other=(await v2('b','create',{text:'High Tide',art:'alpine'})).crew;
  assert.equal((await search('dev','',crew))[0].id,other);
  await assert.rejects(v2('b','duel',{crew:other,target:other}),/no_crew/);
  await v2('dev','duel',{crew,target:other});
  assert.deepEqual(await search('dev','',crew),[]);
  const rival=async()=> (await me2('b')).crews.find(x=>x.id===other).wars;
  let [war]=await rival();
  assert.equal(war.incoming,true);
  assert.equal(war.art,'orbit');
  await v2('b','decline',{crew:other,war:war.id});
  assert.deepEqual(await rival(),[]);
  await v2('dev','duel',{crew,target:other});
  await v2('b','duel',{crew:other,target:crew});
  assert.equal((await rival()).length,1);
  await v2('b','accept',{crew:other,war:(await rival())[0].id});
  assert.equal((await me2('dev')).crews[0].wars[0].accepted,true);
  await v2('b','close',{crew:other});
});

test('weeklong wars keep their accepted roster, cross midnight, finish, and allow a rematch',async()=>{
  const match=async(k,op,args)=>(await q(U[k],'select crew_match_v1($1,$2) s',[op,JSON.stringify(args)]))[0].s;
  const opponent=(await v2('b','create',{text:'Night Shift',art:'dusk'})).crew;
  await match('dev','duel',{crew,target:opponent,duration:7});
  await assert.rejects(match('b','duel',{crew:opponent,target:crew}),/already_matched/);
  const card=async()=> (await me2('dev')).crews.find(c=>c.id===crew).wars.find(w=>w.other===opponent);
  let war=(await card()).id;
  await assert.rejects(match('dev','accept',{crew,war}),/match_closed/);
  await sql("select set_config('rushes.now','2026-12-12T02:20:00Z',false)");
  await match('b','accept',{crew:opponent,war});
  assert.equal((await card()).round,0);
  const n=(await sql('select * from private.war_players where war=$1',[war])).length;
  await v2('c','leave',{crew});
  assert.equal((await sql('select * from private.war_players where war=$1',[war])).length,n);
  await sql("select set_config('rushes.now','2026-12-14T15:00:00Z',false)");
  assert.equal((await card()).round,3);
  assert.equal((await card()).finished,false);
  await sql("select set_config('rushes.now','2026-12-19T14:00:00Z',false)");
  assert.equal((await card()).finished,true);
  await match('b','duel',{crew:opponent,target:crew,duration:1});
  war=(await card()).id;
  await match('dev','decline',{crew,war});
  await v2('b','close',{crew:opponent});
});
