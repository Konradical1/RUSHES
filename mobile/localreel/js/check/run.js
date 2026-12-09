// rushesParity(golden): one golden reel through RushesEngine, every result diffed with what the Mac's make wrote (RUSHES_DUMP).
// golden: { inputs, stages, tl, mix, overlays, catalog } as JSON text (the files in engine/work/golden/<name>, catalog: sfx-local/sfx.json).
// The same checks in Node (parity.mjs) and in JavaScriptCore (jsc-check): it needs only RushesEngine, rushesDiff and performance.now.
globalThis.rushesParity = async function (golden) {
  const E = globalThis.RushesEngine, diff = globalThis.rushesDiff, J = x => (typeof x === 'string' ? JSON.parse(x) : x);
  const I = J(golden.inputs), S = J(golden.stages), T = J(golden.tl), M = J(golden.mix), O = J(golden.overlays), catalog = J(golden.catalog ?? '{}');
  const compact = d => ({ leaves: d.leaves, diffs: d.diffs, maxAbs: d.maxAbs, ...(d.diffs ? { first: d.first.slice(0, 4) } : {}) });
  const copy = x => JSON.parse(JSON.stringify(x)); // as a host would pass it back
  E.setEnv(Object.fromEntries(Object.entries(I.env ?? {}).filter(([k]) => !['RUSHES_DUMP', 'RUSHES_FF_LOG'].includes(k))));
  const sounds = E.soundsFor({ genre: I.genre, catalog });
  const input = {
    genre: I.genre, plan: I.plan, items: I.items, vo: I.vo.map(v => v && Object.fromEntries(Object.entries(v).filter(([k]) => k !== 'text'))), bed: I.bed, roll: I.seeds.roll,
    muted: I.muted, work: T.tl.pieces.replace(/\/pieces$/, ''), owner: I.owner, sfx: I.timeline_opts.sfx, cast: I.timeline_opts.cast, riser: I.timeline_opts.riser, own: sounds.own, stages: true,
  };
  const t0 = performance.now();
  const R = await E.timeline(input);
  const timelineMs = performance.now() - t0;
  const c = {};
  c.look = compact(diff(copy(E.genres().find(x => x.id === I.genre).look), I.look));
  c.soundsFor = compact(diff({ sfx: sounds.sfx, cast: sounds.cast, riser: sounds.riser }, { sfx: I.timeline_opts.sfx, cast: I.timeline_opts.cast, riser: I.timeline_opts.riser }));
  for (const st of S.filter(s => s.stage !== 'render')) c[`stage:${st.stage}`] = compact(diff(R.stages.find(x => x.stage === st.stage)?.tl, st.tl));
  c['tl.json'] = compact(diff(R.tl, T.tl));
  c.arrange = compact(diff(R.arrange, I.arrange));
  c.knob = compact(diff(R.knob, I.transitions_knob));
  // What render() decides before ffmpeg: each shot's grade, every caption's sprite and place, every sound in the mix.
  const t1 = performance.now();
  const P = await E.renderPlan({ genre: I.genre, tl: copy(R.tl), bed: copy(R.bed), lift: M.sources.filter(s => s.kind === 'voice').map(s => s.lift ?? 1) });
  const renderPlanMs = performance.now() - t1;
  const RS = S.find(s => s.stage === 'render').tl;
  c['render:grades'] = compact(diff(P.grades, RS.shots.map(s => s.grade ?? null)));
  c['render:placed.texts'] = compact(diff(P.placed.texts, RS.placed.texts));
  c['render:placed.shots.faces'] = compact(diff(P.placed.shots.map(s => s.faces), RS.placed.shots.map(s => s.faces)));
  const pick = x => ({ role: x.role, text: x.text, t0: x.t0, t1: x.t1, box: x.box, at: x.at, fadeOut: x.fadeOut, pop: x.pop, style: x.style, sprite: { w: x.sprite.w, h: x.sprite.h, padX: x.sprite.padX, padY: x.sprite.padY, intro: x.sprite.intro, exit: x.sprite.exit, frames: x.sprite.frames } });
  c['overlays:captions'] = compact(diff(P.captions.map(pick), O.overlays.filter(o => o.kind === 'caption').map(pick)));
  c['mix:sources'] = compact(diff(P.mix.sources, M.sources));
  // Every layer (a chat's bubbles, a genre's dress) and speaker as render() drew it, and the order every overlay goes on.
  const pickL = x => ({ over: !!x.over, x: x.x, y: x.y, t0: x.t0, t1: x.t1, sprite: { w: x.sprite.w, h: x.sprite.h, padX: x.sprite.padX, padY: x.sprite.padY, intro: x.sprite.intro, exit: x.sprite.exit, cycle: x.sprite.cycle, frames: x.sprite.frames }, at: x.at });
  c['overlays:layers'] = compact(diff(P.layers.map(pickL), O.overlays.filter(o => o.kind === 'layer').map(pickL)));
  const ids = O.overlays.map(o => o.kind);
  c['overlays:order'] = compact(diff(P.order.map(o => o.id.split(':')[0]), ids));
  const pickS = x => ({ w: x.sprite.w, h: x.sprite.h, intro: x.sprite.intro, exit: x.sprite.exit, frames: x.sprite.frames });
  c['overlays:speakers'] = compact(diff(P.order.filter(o => o.id.startsWith('speaker:')).map(o => ({ ...pickS(P.speakers[+o.id.split(':')[1]]), at: { x: o.at.x, y: o.at.y } })), O.overlays.filter(o => o.kind === 'speaker').map(o => ({ ...pickS(o), at: o.at }))));
  // The timeline as the app would run it: no step-by-step copies (stages), on fresh inputs.
  const fresh = J(golden.inputs), t2 = performance.now();
  const again = await E.timeline({ ...input, items: fresh.items, plan: fresh.plan, bed: fresh.bed, stages: false });
  const timelineAppMs = performance.now() - t2;
  c['tl (run again, no stages)'] = compact(diff(again.tl, T.tl));
  const failed = Object.keys(c).filter(k => c[k].diffs);
  return { genre: I.genre, timelineMs: +timelineMs.toFixed(1), timelineAppMs: +timelineAppMs.toFixed(1), renderPlanMs: +renderPlanMs.toFixed(1), checks: c, failed, leaves: Object.values(c).reduce((n, x) => n + x.leaves, 0), diffs: Object.values(c).reduce((n, x) => n + x.diffs, 0), tl: R.tl };
};
