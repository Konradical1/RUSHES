// rushesDiff(got, want): a deep comparison for parity (parity.mjs in Node, jsc-check in JavaScriptCore load this same file).
// { leaves: values compared, diffs: how many differ, maxAbs: the largest gap between two numbers, first: up to `keep` [path, got, want] }.
globalThis.rushesDiff = function (got, want, keep = 12) {
  const r = { leaves: 0, diffs: 0, maxAbs: 0, first: [] };
  const note = (p, a, b) => { r.diffs++; if (r.first.length < keep) r.first.push([p, short(a), short(b)]); };
  const short = x => { const s = JSON.stringify(x); return s === undefined ? 'undefined' : s.length > 120 ? `${s.slice(0, 117)}...` : JSON.parse(s); };
  const walk = (a, b, p) => {
    if (a !== null && b !== null && typeof a === 'object' && typeof b === 'object' && Array.isArray(a) === Array.isArray(b)) {
      const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
      for (const k of keys) {
        if (!(k in a)) { r.leaves++; note(`${p}.${k}`, undefined, b[k]); } else if (!(k in b)) { r.leaves++; note(`${p}.${k}`, a[k], undefined); } else walk(a[k], b[k], `${p}.${k}`);
      }
      return;
    }
    r.leaves++;
    if (typeof a === 'number' && typeof b === 'number') { if (a !== b) { r.maxAbs = Math.max(r.maxAbs, Math.abs(a - b)); note(p, a, b); } return; }
    if (a !== b) note(p, a, b);
  };
  walk(got, want, '$');
  return r;
};
