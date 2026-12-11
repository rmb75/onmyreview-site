/* store.js — découpage de l'état de l'outil en lignes (une par personne, compte, accès à revoir, décision, entrée de journal…)
   pour la base multi-organisations (table omr_records), et reconstitution de l'état à partir des lignes visibles.
   La base décide ligne par ligne qui peut lire et modifier quoi (voir supabase-v2.sql). */
'use strict';
(function (root) {
  const ARR = ['people', 'apps', 'roles', 'sod', 'accounts', 'campaigns', 'remediation', 'audit', 'reminders', 'exceptions', 'imports', 'autoQueue', 'team', 'delegReqs'];
  const SKIP = { savedAt: 1, version: 1 };
  const SEP = '\u0001';
  /* JSON à clés triées : la base (jsonb) ne garde pas l'ordre des clés, on compare donc sur une forme stable */
  function canon(v) {
    if (Array.isArray(v)) return '[' + v.map(x => x === undefined ? 'null' : canon(x)).join(',') + ']';
    if (v && typeof v === 'object') return '{' + Object.keys(v).sort().filter(k => v[k] !== undefined).map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
    return JSON.stringify(v === undefined ? null : v);
  }
  function hash(s) { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); }
  function keyOf(coll, x) {
    if (x && x.id != null && x.id !== '') return String(x.id);
    if (coll === 'roles' && x) return String(x.appId) + '|' + String(x.role);
    if (coll === 'team' && x && x.pid) return String(x.pid);
    return 'h' + hash(JSON.stringify(x));
  }

  /* état → Map(clé → {coll, id, pos, data}) */
  function decompose(st) {
    const out = new Map();
    const add = (coll, id, data, pos) => {
      let k = id, n = 1;
      while (out.has(coll + SEP + k)) k = id + '#' + (++n);
      out.set(coll + SEP + k, { coll, id: k, pos, data });
    };
    Object.keys(st).forEach(key => {
      if (key[0] === '_' || SKIP[key]) return;
      const v = st[key];
      if (v === undefined) return;
      if (ARR.includes(key) && Array.isArray(v)) {
        v.forEach((x, i) => {
          if (key === 'campaigns') {
            const h = {}; Object.keys(x).forEach(f => { if (f !== 'items' && f !== 'attest') h[f] = x[f]; });
            add('campaigns', keyOf('campaigns', x), h, i);
            (x.items || []).forEach((it, j) => add('items', it.id ? String(it.id) : x.id + '#' + j, Object.assign({ _cid: x.id }, it), j));
            Object.keys(x.attest || {}).forEach(pid => add('attests', x.id + '|' + pid, { cid: x.id, pid, v: x.attest[pid] }, 0));
          } else add(key, keyOf(key, x), x, i);
        });
      } else add('meta', key, { v }, 0);
    });
    return out;
  }

  /* lignes → état (seulement ce que la base a laissé voir) */
  function assemble(rows) {
    const by = {};
    rows.forEach(r => (by[r.coll] = by[r.coll] || []).push(r));
    const sorted = c => (by[c] || []).slice().sort((a, b) => (a.pos - b.pos) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)).map(r => r.data);
    const st = {};
    (by.meta || []).forEach(r => { st[r.id] = r.data && r.data.v; });
    ARR.forEach(c => { if (c !== 'campaigns') st[c] = sorted(c); });
    const items = {}, att = {};
    sorted('items').forEach(it => { const c = Object.assign({}, it); const cid = c._cid; delete c._cid; (items[cid] = items[cid] || []).push(c); });
    (by.attests || []).forEach(r => { const d = r.data || {}; (att[d.cid] = att[d.cid] || {})[d.pid] = d.v; });
    st.campaigns = sorted('campaigns').map(h => Object.assign({}, h, { items: items[h.id] || [], attest: att[h.id] || {} }));
    st.version = st.version || 1;
    return st;
  }

  /* Différences entre deux découpages : lignes à écrire et à supprimer */
  function diff(prev, next) {
    const put = [], del = [];
    const maxPos = {};
    prev.forEach(r => { maxPos[r.coll] = Math.max(maxPos[r.coll] || 0, r.pos || 0); });
    next.forEach((r, k) => {
      const p = prev.get(k);
      const js = canon(r.data);
      if (p && p.json === undefined) p.json = canon(p.data);
      if (p && p.json === js) return;
      let pos = p ? p.pos : r.pos;
      if (!p && prev.size && pos <= (maxPos[r.coll] || 0) && (maxPos[r.coll] || 0) > 0) { pos = (maxPos[r.coll] || 0) + 1; maxPos[r.coll] = pos; }
      put.push({ coll: r.coll, id: r.id, pos, data: r.data, json: js });
    });
    prev.forEach((r, k) => { if (!next.has(k)) del.push({ coll: r.coll, id: r.id }); });
    return { put, del };
  }

  const api = { ARR, SEP, decompose, assemble, diff, keyOf, canon };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.OMR_STORE = api;
})(typeof window !== 'undefined' ? window : globalThis);
