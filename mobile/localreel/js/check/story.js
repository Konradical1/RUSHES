// rushesStoryCheck(inputs, genre): the skeleton story (RUSHES_STORY_SKELETON) on a golden roll's notes, every model call answered by a
// stand-in that returns canned lines (no API, no cost), as engine/test.mjs answers story() in its own tests. Shared by Node and JavaScriptCore.
// Returns { path, calls, issues, beats, requests }: requests is each kind of request as the host receives it (RushesHost.send), shape only.
globalThis.rushesStoryCheck = async function (inputs, genre) {
  const E = globalThis.RushesEngine, I = typeof inputs === 'string' ? JSON.parse(inputs) : inputs;
  const items = I.items.map(({ frames, ...it }) => it); // no pictures: the stand-in has no eyes, and nothing has to be read from disk
  const usable = items.filter(i => i.desc && !i.desc.sensitive).map(i => i.id);
  const SAY = 'that box goes up the stairs again before the van comes back and nobody asks why'.split(' ');
  const CAP = ['going for it again', 'third try counts', 'nobody asked for this', 'still not done', 'one more, he said', 'worth the wait', 'it had to be tonight', 'the plan held'];
  const seen = {};
  const shape = req => ({
    keys: Object.keys(req).sort(), model: req.model, max_tokens: req.max_tokens, output_config: req.output_config, thinking: req.thinking ?? null, betas: req.betas, fallbacks: req.fallbacks,
    system: Array.isArray(req.system) ? req.system.map(s => ({ type: s.type, chars: s.text.length, cache_control: s.cache_control ?? null })) : { chars: req.system.length },
    content: req.messages[0].content.map(c => ({ type: c.type, ...(c.type === 'text' ? { chars: c.text.length, starts: c.text.slice(0, 48) } : { source: c.source?.type }), ...(c.cache_control ? { cache_control: c.cache_control } : {}) })),
  });
  globalThis.RushesHost.send = async req => {
    const last = req.messages[0].content.at(-1).text;
    const kind = last.startsWith('THIS STEP: THE STORY') ? 'pick' : /^THIS STEP: THE (?:LINES|CAPTIONS)/.test(last) ? 'lines' : last.startsWith('YOUR DRAFT') ? 'patch' : 'draft';
    seen[kind] ??= shape(req);
    let data;
    if (kind === 'pick') data = { payoff: { item: /the item is (c\d+)/.exec(last)?.[1] ?? usable[0], start: 0 }, premise: 'A box goes up, then the van leaves.', angle: 'the box', spine: usable.slice(0, 2), montage: [], cutaway: '' };
    else if (kind === 'lines') data = { title: 'Box', beats: [...last.matchAll(/^(\d+)\. (?!montage)[^|]*\| shows [^|]*\| at most (\d+) words/gm)].map(([, n, cap]) => ({ n: +n, say: SAY.slice(0, Math.max(1, Math.min(+cap, SAY.length))).join(' '), text: CAP[(n - 1) % CAP.length] })) };
    else if (kind === 'patch') data = { beats: [], title: '', end_card: '' };
    else throw new Error('the stand-in writes no full draft: the skeleton was expected');
    return { model: req.model, stop_reason: 'end_turn', usage: { input_tokens: 0, output_tokens: 1 }, content: [{ type: 'text', text: JSON.stringify(data) }] };
  };
  E.setEnv({ RUSHES_STORY_SKELETON: genre });
  const t0 = performance.now();
  const { plan } = await E.writeStory({ items, genre, owner: I.owner ?? '', seed: 20431 });
  return {
    genre, ms: +(performance.now() - t0).toFixed(1), path: plan.path ?? null, calls: (plan.calls ?? []).map(c => c.kind), issues: plan.issues ?? null,
    lint_again: E.checkPlan({ plan, items, genre, owner: I.owner ?? '' }), // the plan as the host gets it, checked once more through the API
    beats: plan.beats.map(b => ({ role: b.role, say: b.say, text: b.text, shots: b.shots.map(s => s.item) })), requests: seen,
  };
};
