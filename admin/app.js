'use strict';
const CFG = {owner: 'rhamid509', data: 'examkosh-data', pub: 'examkosh-content', branch: 'main'};
const EXAMS = {bcs: 'বিসিএস', primary: 'প্রাথমিক', ntrca: 'NTRCA', bank: 'ব্যাংক'};
const SETS = {gov: 'সরকারি', private: 'বেসরকারি', support: 'IT ও সহায়ক'};
const LETTERS = ['ক', 'খ', 'গ', 'ঘ', 'ঙ'];
const PER = 50;
const S = {token: '', papers: [], rows: [], pending: {edits: {}, papers: {}}, history: [], tax: null,
  conf: {}, notes: {}, trash: [], reports: null, cache: {}, filter: {}, page: 0, sel: new Set(), picking: false, more: false, sub: false, exam: 'bcs', paper: '', skipped: new Set()};

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const bn = (n) => String(n).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[d]);
const num = (n) => bn(Number(n).toLocaleString('en-IN'));
const now = () => new Date().toISOString();
const when = (t) => new Date(t).toLocaleString('bn-BD', {dateStyle: 'medium', timeStyle: 'short'});
const clone = (o) => JSON.parse(JSON.stringify(o));
const hex8 = () => [...crypto.getRandomValues(new Uint8Array(4))].map((b) => b.toString(16).padStart(2, '0')).join('');
function toast(msg, ms = 3500) { const t = $('#toast'); t.textContent = msg; t.style.display = 'block'; clearTimeout(t._h); t._h = setTimeout(() => (t.style.display = 'none'), ms); }

/* ---------- GitHub ---------- */
async function gh(repo, path, opt = {}) {
  const r = await fetch(`https://api.github.com/repos/${CFG.owner}/${repo}${path}`, {
    method: opt.method || 'GET', cache: 'no-store',
    headers: {Authorization: `Bearer ${S.token}`, Accept: opt.raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json'},
    body: opt.body ? JSON.stringify(opt.body) : undefined,
  });
  if (!r.ok) { const e = new Error(`GitHub ${r.status}: ${path}`); e.status = r.status; throw e; }
  if (r.status === 204) return null;
  return opt.raw ? r.text() : r.json();
}
async function readJson(repo, path, fallback) {
  try { return JSON.parse(await gh(repo, `/contents/${path}?ref=${CFG.branch}`, {raw: true})); }
  catch (e) { if (e.status === 404 && fallback !== undefined) return fallback; throw e; }
}
/* One commit with many files. Retried once if someone else (the other device, the bot) committed in between. */
async function commit(repo, files, message, retry = true) {
  for (let attempt = 0; ; attempt++) {
    const head = (await gh(repo, `/git/ref/heads/${CFG.branch}`)).object.sha;
    let tree = (await gh(repo, `/git/commits/${head}`)).tree.sha;
    let batch = [], size = 0;
    const flush = async () => {
      if (!batch.length) return;
      tree = (await gh(repo, '/git/trees', {method: 'POST', body: {base_tree: tree, tree: batch}})).sha;
      batch = []; size = 0;
    };
    for (const [path, content] of Object.entries(files)) {
      batch.push({path, mode: '100644', type: 'blob', content});
      size += content.length;
      if (size > 2500000) await flush();
    }
    await flush();
    const c = await gh(repo, '/git/commits', {method: 'POST', body: {message, tree, parents: [head]}});
    try { await gh(repo, `/git/refs/heads/${CFG.branch}`, {method: 'PATCH', body: {sha: c.sha}}); return; }
    catch (e) { if (!retry || attempt || e.status !== 422) throw e; }
  }
}
/* Read the newest pending list, change it, write it back: edits made on the other device survive. */
async function changePending(mutate, message) {
  for (let attempt = 0; ; attempt++) {
    const p = await readJson(CFG.data, 'pending.json', {edits: {}, papers: {}});
    mutate(p);
    try { await commit(CFG.data, {'pending.json': JSON.stringify(p)}, message, false); S.pending = p; drawNav(); return; }
    catch (e) { if (attempt >= 3 || e.status !== 422) throw e; }
  }
}

/* ---------- data ---------- */
const answerText = (q) => q.options[q.answer] ?? '';
const rowOf = (pid, q) => [q.id, pid, q.order, q.subject, q.topic, q.stem, answerText(q), (q.tags || []).join(','), (q.sources || []).length ? 1 : 0];
const R = {id: 0, paper: 1, order: 2, subject: 3, topic: 4, stem: 5, answer: 6, tags: 7, source: 8};
const paperPath = (p) => `papers/${p.exam}/${p.id}.json`;
const paperMeta = (id) => S.pending.papers[id] || S.papers.find((p) => p.id === id);
function allPapers() {
  const m = new Map(S.papers.map((p) => [p.id, p]));
  Object.values(S.pending.papers).forEach((p) => m.set(p.id, p));
  return [...m.values()];
}
/* The index with the unpublished changes laid over it. */
function allRows() {
  const edits = S.pending.edits, seen = new Set(), out = [];
  for (const r of S.rows) {
    const e = edits[r[R.id]];
    seen.add(r[R.id]);
    if (!e) out.push(r); else if (e.after) out.push(rowOf(e.paper, e.after));
  }
  for (const [id, e] of Object.entries(edits)) if (!seen.has(id) && e.after) out.push(rowOf(e.paper, e.after));
  return out;
}
const has = (r, tag) => r[R.tags].split(',').includes(tag);
async function loadPaper(pid) {
  if (!S.cache[pid]) {
    const meta = paperMeta(pid);
    S.cache[pid] = await readJson(CFG.data, paperPath(meta), {paper: meta, questions: []});
  }
  return S.cache[pid];
}
async function loadQuestion(id) {
  const e = S.pending.edits[id];
  if (e) return {pid: e.paper, q: e.after && clone(e.after)};
  const row = S.rows.find((r) => r[R.id] === id);
  if (!row) return null;
  const q = (await loadPaper(row[R.paper])).questions.find((x) => x.id === id);
  return q && {pid: row[R.paper], q: clone(q)};
}
/* Record a change (after = null deletes). The first "before" is kept until publishing. */
async function saveEdits(list) {
  const originals = {};
  for (const {pid, id} of list) originals[id] = (await loadPaper(pid)).questions.find((x) => x.id === id) || null;
  await changePending((p) => {
    for (const {pid, id, after} of list) {
      const before = p.edits[id] ? p.edits[id].before : originals[id];
      if (JSON.stringify(before) === JSON.stringify(after)) delete p.edits[id];
      else p.edits[id] = {paper: pid, before, after, at: now()};
    }
  }, `অ্যাডমিন: ${list.length}টি বদল জমা`);
}
function withChange(q, change) { const n = clone(q); change(n); n.rev = (q.rev || 1) + 1; return n; }
const setTag = (q, tag, on) => { const t = new Set(q.tags || []); on ? t.add(tag) : t.delete(tag); q.tags = [...t]; };

async function publish() {
  const pending = await readJson(CFG.data, 'pending.json', {edits: {}, papers: {}});
  S.pending = pending;
  const ids = new Set([...Object.values(pending.edits).map((e) => e.paper), ...Object.keys(pending.papers)]);
  const appDirty = appCount() > 0;
  if (!ids.size && !appDirty) return;
  const fresh = await readJson(CFG.data, 'index.json');
  S.papers = fresh.papers; S.rows = fresh.rows;
  const files = {}, rows = new Map(S.rows.map((r) => [r[R.id], r])), papers = new Map(S.papers.map((p) => [p.id, p])), log = [];
  for (const pid of ids) {
    delete S.cache[pid];
    const meta = paperMeta(pid), data = clone(await loadPaper(pid));
    const byId = new Map(data.questions.map((q) => [q.id, q]));
    for (const [id, e] of Object.entries(pending.edits)) {
      if (e.paper !== pid) continue;
      if (e.after) { byId.set(id, e.after); rows.set(id, rowOf(pid, e.after)); }
      else { byId.delete(id); rows.delete(id); }
      log.push({id, paper: pid, before: e.before, after: e.after, at: now()});
    }
    const questions = [...byId.values()].sort((a, b) => a.order - b.order);
    const paper = {...data.paper, ...meta};
    delete paper.count;
    paper.question_count = Math.max(paper.question_count || 0, questions.length);
    papers.set(pid, {...paper, count: questions.length});
    files[paperPath(paper)] = JSON.stringify({paper, questions}, null, 1) + '\n';
    S.cache[pid] = {paper, questions};
  }
  /* The app settings and chapter notes, when any of them changed. */
  let settings = null;
  const appFiles = {};
  if (appDirty) {
    const published = await readJson(CFG.data, 'config.json', {});
    const conf = mergeConf(published, pending), notes = mergeNotes(await readJson(CFG.data, 'notes.json', {}), pending.notes);
    /* A paper brought back must travel to the phones again: they no longer have its questions. */
    for (const pid of (published.removedPapers || []).filter((id) => !conf.removedPapers.includes(id))) {
      if (ids.has(pid) || !paperMeta(pid)) continue;
      delete S.cache[pid];
      const data = clone(await loadPaper(pid));
      if (data.questions.length) files[paperPath(data.paper)] = JSON.stringify(data, null, 1) + '\n';
    }
    appFiles['config.json'] = JSON.stringify(conf, null, 1) + '\n';
    appFiles['notes.json'] = JSON.stringify(notes, null, 1) + '\n';
    settings = {conf, notes};
  }
  const history = [...log, ...await readJson(CFG.data, 'history.json', [])].slice(0, 2000);
  const index = {papers: [...papers.values()], rows: [...rows.values()]};
  const trash = nextTrash(await readJson(CFG.data, 'trash.json', []), log);
  /* Public repo first: if it fails, the changes are still waiting in the panel. */
  await commit(CFG.pub, {...files, ...appFiles}, `অ্যাডমিন প্যানেল থেকে ${log.length}টি বদল`);
  await commit(CFG.data, {...files, ...appFiles, 'index.json': JSON.stringify(index), 'history.json': JSON.stringify(history), 'trash.json': JSON.stringify(trash)}, `প্রকাশ: ${log.length}টি বদল`);
  S.papers = index.papers; S.rows = index.rows; S.history = history; S.trash = trash;
  if (settings) { S.conf = settings.conf; S.notes = settings.notes; }
  /* Only what was published leaves the waiting list; anything saved meanwhile stays. */
  await changePending((p) => {
    for (const [id, e] of Object.entries(pending.edits)) if (same(p.edits[id], e)) delete p.edits[id];
    for (const [id, m] of Object.entries(pending.papers)) if (same(p.papers[id], m)) delete p.papers[id];
    for (const part of ['config', 'remove', 'notes']) {
      for (const [k, v] of Object.entries(pending[part] || {})) if (p[part] && same(p[part][k], v)) delete p[part][k];
    }
  }, 'অ্যাডমিন: প্রকাশিত বদল সরানো');
  await buildPack();
}
const buildPack = () => gh(CFG.pub, '/actions/workflows/publish.yml/dispatches', {method: 'POST', body: {ref: CFG.branch}});

/* ---------- screens ---------- */
const TABS = [['dash', 'সারাংশ'], ['list', 'প্রশ্ন'], ['verify', 'যাচাই'], ['app', 'অ্যাপ'], ['publish', 'প্রকাশ'], ['history', 'ইতিহাস'], ['trash', 'সরানো ও মোছা']];
const icon = (d) => `<svg viewBox="0 0 24 24">${d}</svg>`;
const ICONS = {
  list: icon('<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>'),
  verify: icon('<path d="M12 3l8 3v6c0 5-3.500 8-8 9-4.500-1-8-4-8-9V6z"/><path d="M8.500 12l2.500 2.500 4.500-5"/>'),
  publish: icon('<path d="M12 16V4M7 9l5-5 5 5M4 17v3h16v-3"/>'),
  dash: icon('<path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z"/>'),
  history: icon('<path d="M3 12a9 9 0 1 0 3-6.700L3 8M3 3v5h5M12 7v5l3 2"/>'),
  plus: icon('<path d="M12 5v14M5 12h14"/>'),
  trash: icon('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>'),
  app: icon('<path d="M7 3h10v18H7zM11 18h2"/>'),
};
const route = () =>
 location.hash.slice(1).split('/').map(decodeURIComponent);
const go = (h) => { if (location.hash === '#' + h) render(); else location.hash = h; };
function drawNav() {
  const nav = $('nav'); if (!nav) return;
  const at = route()[0] || 'list', n = Object.keys(S.pending.edits).length + appCount();
  const tab = TABS.some(([k]) => k === at) ? at : 'list';
  const item = (act, v, t) => `<a data-act="${act}" data-v="${v}">${t}</a>`;
  /* The question pages: a submenu under "প্রশ্ন" on a computer, part of the ⋯ menu on a phone. */
  const sub = `${item('page', 'papers', 'সব প্রশ্নপত্র')}${item('page', 'newpaper', 'নতুন প্রশ্নপত্র')}<hr>
    ${item('quick', 'nosource', 'সূত্র নেই এমন প্রশ্ন')}${item('quick', 'cancelled', 'বাতিল প্রশ্ন')}${item('quick', 'changed', 'বদলানো প্রশ্ন')}${item('quick', 'dup', 'একই প্রশ্ন একাধিকবার')}
    ${item('morefilters', '', 'বছর ও বিষয় দিয়ে বাছাই')}${item('picking', '', 'একসাথে অনেক বাছাই')}<hr>${item('excel', '', 'এক্সেল আপলোড')}`;
  const link = ([k, t]) => `<a href="#${k}" ${k === 'list' ? `data-act="sub" aria-expanded="${S.sub}"` : ''} class="${tab === k ? 'on' : ''}">${ICONS[k]}<span>${t}</span>${k === 'publish' && n ? `<b class="badge">${bn(n)}</b>` : ''}${k === 'list' ? `<i class="chev">${S.sub ? '▴' : '▾'}</i>` : ''}</a>`;
  nav.innerHTML = `<div class="brand"><img src="logo.png" alt="">ExamKosh</div>
    <div class="tabs">${link(TABS[0])}<button class="fab" data-act="new">${ICONS.plus}নতুন প্রশ্ন</button>${link(TABS[1])}${S.sub ? `<div class="sub">${sub}</div>` : ''}${TABS.slice(2).map(link).join('')}</div>
    <div class="more"><button class="dots" data-act="menu" aria-label="আরও অপশন">⋯</button><div id="menu">
      <div class="phone">${item('page', 'trash', 'সরানো ও মোছা')}<hr>${sub}<hr></div>${item('rebuild', '', 'প্যাক আবার বানান')}${item('logout', '', 'বের হন')}</div></div>`;
}
const head = (title, extra = '') => `<header><h1>${title}</h1>${extra}</header>`;
function pills(r) {
  let h = '';
  if (S.pending.edits[r[R.id]]) h += '<span class="pill g">বদলানো</span> ';
  if (has(r, 'cancelled')) h += '<span class="pill r">বাতিল</span> ';
  if (has(r, 'disputed')) h += '<span class="pill">অমীমাংসিত</span>';
  return h;
}
const subjectTitle = (id) => S.tax.subjects.find((s) => s.id === id)?.title || id;

function dash() {
  const rows = allRows(), n = (f) => rows.filter(f).length;
  const stat = (t, v, f, color) => `<div class="card" style="border-top-color:${color}" data-act="quick" data-v="${f}"><span class="mut">${t}</span><b>${num(v)}</b></div>`;
  return head('ড্যাশবোর্ড', '<button class="o" data-act="excel">এক্সেল আপলোড</button><button data-act="new">+ নতুন প্রশ্ন</button>') +
    `<div class="g4">${stat('মোট প্রশ্ন', rows.length, 'all', '#3454DB')}${stat('অমীমাংসিত', n((r) => has(r, 'disputed')), 'disputed', '#D99A1B')}
    ${stat('সূত্র নেই', n((r) => !r[R.source]), 'nosource', '#6E56CF')}${stat('প্রকাশের অপেক্ষায়', Object.keys(S.pending.edits).length, 'changed', '#2E8B57')}</div>
    <div class="card pad"><b>প্রশ্নপত্র ${num(allPapers().length)}টি</b><div class="mut">${Object.entries(EXAMS).map(([k, t]) => `${t} ${num(allPapers().filter((p) => p.exam === k).length)}`).join(' · ')}</div>
    <div class="row" style="margin-top:12px"><button data-act="verify">যাচাই শুরু করুন</button><button class="o" data-act="rebuild">প্যাক আবার বানান</button></div></div>`;
}

function filtered() {
  const f = S.filter, papers = new Map(allPapers().map((p) => [p.id, p]));
  let rows = allRows();
  const text = (f.text || '').trim().toLowerCase();
  if (text) rows = rows.filter((r) => (r[R.id] + ' ' + r[R.stem] + ' ' + r[R.answer]).toLowerCase().includes(text));
  if (f.paper) rows = rows.filter((r) => r[R.paper] === f.paper).sort((a, b) => a[R.order] - b[R.order]);
  if (f.exam) rows = rows.filter((r) => papers.get(r[R.paper])?.exam === f.exam);
  if (f.year) rows = rows.filter((r) => String(papers.get(r[R.paper])?.year) === f.year);
  if (f.subject) rows = rows.filter((r) => r[R.subject] === f.subject);
  if (f.topic) rows = rows.filter((r) => r[R.topic] === f.topic);
  if (f.tag === 'disputed' || f.tag === 'cancelled') rows = rows.filter((r) => has(r, f.tag));
  if (f.tag === 'nosource') rows = rows.filter((r) => !r[R.source]);
  if (f.tag === 'changed') rows = rows.filter((r) => S.pending.edits[r[R.id]]);
  if (f.tag === 'dup') {
    const key = (r) => r[R.stem].replace(/[\s?।:,'‘’"()-]/g, '').toLowerCase(), count = new Map();
    rows.forEach((r) => count.set(key(r), (count.get(key(r)) || 0) + 1));
    rows = rows.filter((r) => count.get(key(r)) > 1).sort((a, b) => key(a).localeCompare(key(b)));
  }
  return rows;
}
const options = (pairs, value, first) => (first ? `<option value="">${first}</option>` : '') +
  pairs.map(([v, t]) => `<option value="${esc(v)}" ${String(v) === String(value) ? 'selected' : ''}>${esc(t)}</option>`).join('');
const topicsOf = (sid) => S.tax.subjects.find((s) => s.id === sid)?.topics || [];
function listBody() {
  const rows = filtered(), shown = rows.slice(0, (S.page + 1) * PER);
  const papers = new Map(allPapers().map((p) => [p.id, p]));
  const bulk = S.picking ? `<div class="line row sel"><b class="grow">${bn(S.sel.size)}টি বাছাই করা</b>
    <button class="o" data-act="bulk" data-v="disputed+">অমীমাংসিত চিহ্ন দিন</button><button class="o" data-act="bulk" data-v="disputed-">চিহ্ন সরান</button>
    <button class="o" data-act="bulk" data-v="cancelled+">বাতিল করুন</button><button class="o" data-act="bulk" data-v="topic">অধ্যায় বদলান</button><button class="o" data-act="picking">বন্ধ</button></div>` : '';
  const line = (r) => {
    const inner = `<div class="grow"><div class="q">${esc(r[R.stem])}</div><div class="mut"><span class="ok">✓ ${esc(r[R.answer])}</span> · ${esc(papers.get(r[R.paper])?.title)}</div></div>
      ${S.pending.edits[r[R.id]] ? '<span class="pill g">বদলানো</span>' : ''}${has(r, 'cancelled') ? '<span class="pill r">বাতিল</span>' : ''}${has(r, 'disputed') ? '<span class="dot" title="অমীমাংসিত"></span>' : ''}`;
    return S.picking ? `<label class="line"><input type="checkbox" data-sel="${esc(r[R.id])}" ${S.sel.has(r[R.id]) ? 'checked' : ''}>${inner}</label>`
      : `<a class="line" data-act="edit" data-v="${esc(r[R.id])}">${inner}<span class="arrow">›</span></a>`;
  };
  return `<div class="card">${bulk}${shown.map(line).join('') || '<div class="pad mut">কিছু পাওয়া যায়নি</div>'}</div>
    <div class="center">${shown.length < rows.length ? `<button class="o" data-act="showmore">আরও দেখুন</button>` : ''}</div><div class="center mut">${num(rows.length)}টির মধ্যে ${num(shown.length)}টি</div>`;
}
function list() {
  const f = S.filter, years = [...new Set(allPapers().map((p) => p.year))].sort((a, b) => b - a);
  const papers = allPapers().filter((p) => !f.exam || p.exam === f.exam).sort((a, b) => b.year - a.year || a.title.localeCompare(b.title, 'bn'));
  const disputed = allRows().filter((r) => has(r, 'disputed')).length;
  const extra = {nosource: 'সূত্র নেই', cancelled: 'বাতিল', changed: 'বদলানো', dup: 'একই প্রশ্ন একাধিকবার'}[f.tag];
  const chip = (k, t) => `<a class="chip ${(f.tag || '') === k ? 'on' : ''}" data-act="tag" data-v="${k}">${t}</a>`;
  const all = allRows(), count = (fn) => num(all.filter(fn).length);
  const stat = (act, v, t, n) => `<div class="card" data-act="${act}" data-v="${v}"><span class="mut">${t}</span><b>${n}</b></div>`;
  return `<div class="g4">${stat('quick', 'all', 'মোট প্রশ্ন', num(all.length))}${stat('quick', 'disputed', 'অমীমাংসিত', num(disputed))}${stat('page', 'papers', 'প্রশ্নপত্র', num(allPapers().length))}${stat('page', 'publish', 'প্রকাশের অপেক্ষায়', num(Object.keys(S.pending.edits).length))}</div><div class="search"><input data-f="text" value="${esc(f.text)}" placeholder="প্রশ্ন বা আইডি লিখে খুঁজুন"><button data-act="new">+ নতুন</button></div>
    <div class="row filters" style="margin-bottom:14px">${chip('', 'সব')}${chip('disputed', `অমীমাংসিত ${num(disputed)}`)}${extra ? chip(f.tag, extra) : ''}<span class="grow"></span>
    <select data-f="exam">${options(Object.entries(EXAMS), f.exam, 'সব পরীক্ষা')}</select>
    <select data-f="paper">${options(papers.map((p) => [p.id, p.title]), f.paper, 'সব প্রশ্নপত্র')}</select>
    ${S.more ? `<select data-f="year">${options(years.map((y) => [y, bn(y)]), f.year, 'সব বছর')}</select>
    <select data-f="subject">${options(S.tax.subjects.map((s) => [s.id, s.title]), f.subject, 'সব বিষয়')}</select>
    <select data-f="topic">${options(topicsOf(f.subject), f.topic, 'সব অধ্যায়')}</select>` : ''}</div>
    <div id="results">${listBody()}</div>`;
}

function papersScreen() {
  const list = allPapers().filter((p) => p.exam === S.exam).sort((a, b) => b.year - a.year || a.title.localeCompare(b.title, 'bn'));
  if (!list.some((p) => p.id === S.paper)) S.paper = list[0]?.id || '';
  const p = paperMeta(S.paper), rows = p ? allRows().filter((r) => r[R.paper] === p.id).sort((a, b) => a[R.order] - b[R.order]) : [];
  let subject = '';
  return head('প্রশ্নপত্র', '<button data-act="newpaper">+ নতুন প্রশ্নপত্র</button>') +
    `<div class="row" style="margin-bottom:12px">${Object.entries(EXAMS).map(([k, t]) => `<a class="pill ${S.exam === k ? 'sel b' : ''}" data-act="exam" data-v="${k}">${t} ${bn(allPapers().filter((x) => x.exam === k).length)}</a>`).join('')}</div>
    <div class="side"><div class="card list" style="max-height:75vh;overflow:auto">${list.map((x) => `<a class="line" data-act="paper" data-v="${esc(x.id)}" style="${x.id === S.paper ? 'background:var(--sc)' : ''}"><div class="grow"><b>${esc(x.title)}</b>
      <div class="mut">${bn(x.year)}${x.set ? ' · ' + esc(SETS[x.set] || x.set) : ''}</div></div>${isRemoved(x.id) ? '<span class="pill r">সরানো</span>' : ''}</a>`).join('')}</div>
    <div>${p ? `<div class="card"><div class="pad row ph"><div class="grow"><b class="q big">${esc(p.title)}</b><div class="mut">${num(rows.length)}টি প্রশ্ন</div></div>
      ${isRemoved(p.id) ? `<button class="o" data-act="restorepaper" data-v="${esc(p.id)}">ফোনে ফিরিয়ে দিন</button>` : `<button class="o red" data-act="removepaper" data-v="${esc(p.id)}">ফোন থেকে সরান</button>`}<button class="o" data-act="renpaper">নাম ও বছর বদলান</button><button data-act="addto">+ প্রশ্ন যোগ</button></div>
      ${rows.map((r) => { const h = r[R.subject] !== subject ? `<div class="line head"><b>${esc(subjectTitle(subject = r[R.subject]))}</b></div>` : '';
        return `${h}<div class="line"><b class="mut">${bn(r[R.order])}</b><div class="grow"><div class="q">${esc(r[R.stem])}</div><div class="ok">✓ ${esc(r[R.answer])}</div></div><div>${pills(r)}</div><button class="o" data-act="edit" data-v="${esc(r[R.id])}">সম্পাদনা</button></div>`; }).join('')}</div>` : ''}</div></div>`;
}

const sourceText = (q) => (q.sources || []).map((s) => s.url ? `${s.title} | ${s.url}` : s.title).join('\n');
const lines = (v) => v.split('\n').map((s) => s.trim()).filter(Boolean);
let E = null; /* the question open in the editor */
async function edit(id, pidForNew) {
  if (id === 'new') {
    const p = paperMeta(pidForNew), order = Math.max(0, ...allRows().filter((r) => r[R.paper] === pidForNew).map((r) => r[R.order])) + 1;
    const s = S.tax.subjects[0];
    E = {pid: pidForNew, isNew: true, q: {id: `${p.id}-q${hex8()}`, order, subject: s.id, topic: s.topics[0][0], stem: '', options: ['', '', '', ''], answer: -1,
      explanation: '', related: [], sources: [], answer_sources: [], tags: ['single_source'], status: 'published', rev: 1}};
  } else {
    const found = await loadQuestion(id);
    if (!found || !found.q) return head('প্রশ্ন পাওয়া যায়নি');
    E = {...found, isNew: false};
  }
  return editForm();
}
function editForm() {
  const {q, pid, isNew} = E, p = paperMeta(pid);
  return `<div class="narrow"><div class="row" style="margin-bottom:12px"><a class="mut" data-act="back">‹ ফিরে যান</a><span class="grow"></span><span class="mut">${esc(p.title)}</span></div>
    <div class="card pad"><div class="lb" style="margin-top:0">প্রশ্ন</div><textarea id="stem" class="q" rows="2">${esc(q.stem)}</textarea>
    <div class="lb">অপশন লিখুন, সঠিক উত্তরের অক্ষরে চাপ দিন</div>
    ${q.options.map((o, i) => `<div class="opt ${i === q.answer ? 'right' : ''}"><label><input type="radio" name="ans" value="${i}" ${i === q.answer ? 'checked' : ''}><i>${LETTERS[i]}</i></label><input type="text" data-o="${i}" value="${esc(o)}"></div>`).join('')}
    <div class="lb">ব্যাখ্যা</div><textarea id="explanation" rows="4">${esc(q.explanation)}</textarea>
    <label class="row" style="margin-top:14px"><input type="checkbox" id="disputed" ${(q.tags || []).includes('disputed') ? 'checked' : ''}> অমীমাংসিত</label>
    <details ${isNew ? 'open' : ''}><summary>আরও (বিষয়, অধ্যায়, সূত্র, আরও জানুন, ক্রম, বাতিল)</summary>
      <div class="row" style="margin-top:10px"><select id="subject">${options(S.tax.subjects.map((s) => [s.id, s.title]), q.subject)}</select><select id="topic">${options(topicsOf(q.subject), q.topic)}</select>
      <label>ক্রম <input type="number" id="order" min="1" value="${esc(q.order)}" style="width:100px"></label></div>
      <button class="o" style="margin-top:12px" data-act="fifth">${q.options.length === 4 ? '+ ৫ম অপশন' : '৫ম অপশন সরান'}</button>
      <div class="lb">আরও জানুন <span class="mut">প্রতি লাইনে একটি তথ্য</span></div><textarea id="related" rows="3">${esc((q.related || []).join('\n'))}</textarea>
      <div class="lb">সূত্র <span class="mut">প্রতি লাইনে: নাম | লিংক</span></div><textarea id="sources" rows="2">${esc(sourceText(q))}</textarea>
      <div class="row" style="margin-top:12px"><label class="row"><input type="checkbox" id="cancelled" ${(q.tags || []).includes('cancelled') ? 'checked' : ''}> বাতিল প্রশ্ন</label><span class="grow"></span>
      ${isNew ? '' : '<button class="o red" data-act="delete">মুছে ফেলুন</button>'}</div><div class="mut" style="margin-top:8px">${esc(q.id)}</div></details>
    <div id="checks" style="margin:14px 0"></div>
    <button class="wide" data-act="save">সংরক্ষণ করুন</button>
    <div class="center" style="margin-bottom:0"><button class="o" data-act="${isNew ? 'savenew' : 'savenext'}">সংরক্ষণ করে ${isNew ? 'আরেকটি' : 'পরেরটি'}</button></div></div></div>`;
}
function readForm() {
  const q = clone(E.q);
  q.order = Number($('#order').value) || q.order;
  q.subject = $('#subject').value; q.topic = $('#topic').value;
  q.stem = $('#stem').value.trim();
  q.options = $$('[data-o]').map((i) => i.value.trim());
  const picked = $('input[name=ans]:checked'); q.answer = picked ? Number(picked.value) : -1;
  q.explanation = $('#explanation').value.trim();
  q.related = lines($('#related').value);
  if ($('#sources').value.trim() !== sourceText(E.q).trim()) q.sources = lines($('#sources').value).map((l) => { const [title, ...url] = l.split('|'); return url.length ? {title: title.trim(), url: url.join('|').trim()} : {title: title.trim()}; });
  setTag(q, 'disputed', $('#disputed').checked); setTag(q, 'cancelled', $('#cancelled').checked);
  return q;
}
function problems(q) {
  const bad = [];
  if (!q.stem) bad.push('প্রশ্ন ফাঁকা');
  if (q.options.some((o) => !o)) bad.push('কোনো অপশন ফাঁকা');
  if (q.answer < 0 || q.answer >= q.options.length) bad.push('সঠিক উত্তর বাছা হয়নি');
  if (!q.explanation) bad.push('ব্যাখ্যা ফাঁকা');
  return bad;
}
function checks() {
  if (!$('#checks')) return;
  const q = readForm(), warn = [];
  if (new Set(q.options.filter(Boolean)).size < q.options.filter(Boolean).length) warn.push('দুটি অপশন একই');
  if (!q.sources.length) warn.push('সূত্র দেওয়া হয়নি');
  const same = q.stem ? allRows().filter((r) => r[R.id] !== q.id && r[R.stem] === q.stem).length : 0;
  if (same) warn.push(`একই প্রশ্ন আরও ${bn(same)}টি আছে`);
  const bad = problems(q);
  $('#checks').innerHTML = bad.map((t) => `<div style="color:var(--err)">✗ ${t}</div>`).join('') + warn.map((t) => `<div style="color:var(--warn)">⚠ ${t}</div>`).join('') || '<div class="ok">✓ সব ঠিক আছে</div>';
  $$('.opt').forEach((el, i) => el.classList.toggle('right', i === q.answer));
}
async function save(then) {
  const q = readForm(), bad = problems(q);
  if (bad.length) return toast(bad.join(', '));
  if (!E.isNew && JSON.stringify(q) !== JSON.stringify(E.q)) q.rev = (E.q.rev || 1) + 1;
  let order = filtered().map((r) => r[R.id]);
  if (!order.includes(q.id)) order = allRows().filter((r) => r[R.paper] === E.pid).sort((a, b) => a[R.order] - b[R.order]).map((r) => r[R.id]);
  const at = order.indexOf(q.id), next = at < 0 ? undefined : order[at + 1];
  await saveEdits([{pid: E.pid, id: q.id, after: q}]);
  toast('সংরক্ষণ হয়েছে। অ্যাপে যেতে "প্রকাশ" করুন।');
  if (then === 'next' && next) go('edit/' + encodeURIComponent(next));
  else if (then === 'new') go(`edit/new/${encodeURIComponent(E.pid)}/${hex8()}`);
  else history.back();
}

async function verifyScreen() {
  const queue = allRows().filter((r) => has(r, 'disputed') && !has(r, 'cancelled'));
  const row = queue.find((r) => !S.skipped.has(r[R.id]));
  if (!row) return head('যাচাই মোড') + `<div class="card pad">${queue.length ? `বাকিগুলো "পরে দেখব" করা। <button class="o" data-act="unskip">আবার দেখান</button>` : 'যাচাইয়ের আর কিছু নেই।'}</div>`;
  const found = await loadQuestion(row[R.id]);
  E = {...found, isNew: false};
  const q = E.q;
  const total = allRows().filter((r) => has(r, 'disputed')).length;
  return `<div class="narrow"><b>বাকি ${num(queue.length)}টি</b><div class="bar"><div style="width:${S.skipped.size * 100 / Math.max(1, total)}%"></div></div>` +
    `<div class="card pad"><div class="mut">${esc(paperMeta(E.pid).title)} · ${esc(subjectTitle(q.subject))}</div>
    <div class="q big" style="margin:8px 0">${esc(q.stem)}</div>
    ${q.options.map((o, i) => `<button class="opt pick ${i === q.answer ? 'right' : ''}" data-act="choose" data-v="${i}"><i>${LETTERS[i]}</i><span>${esc(o)}</span></button>`).join('')}
    <div class="lb">ব্যাখ্যা</div><textarea id="vexp" rows="4">${esc(q.explanation)}</textarea>
    <div class="mut">উত্তর বদলাতে সঠিক অপশনে চাপুন, দরকার হলে ব্যাখ্যাও ঠিক করুন।</div></div>
    <div class="row"><button class="o" data-act="vskip">পরে দেখব</button><button class="o" data-act="edit" data-v="${esc(q.id)}">সম্পাদনা</button>
    <button class="green grow" data-act="vok">✓ উত্তর ঠিক আছে, পরেরটি</button></div></div>`;
}

function diff(c) {
  if (!c.before) return '<span class="new">নতুন প্রশ্ন</span>';
  if (!c.after) return '<span class="old">মুছে ফেলা</span>';
  const b = c.before, a = c.after, out = [];
  const pair = (label, x, y) => { if (x !== y) out.push(`<div><span class="mut">${label}:</span> <span class="old">${esc(x)}</span> → <span class="new">${esc(y)}</span></div>`); };
  pair('প্রশ্ন', b.stem, a.stem);
  pair('সঠিক উত্তর', answerText(b), answerText(a));
  pair('অপশন', b.options.join(' / '), a.options.join(' / '));
  pair('চিহ্ন', (b.tags || []).join(', '), (a.tags || []).join(', '));
  const other = [['explanation', 'ব্যাখ্যা'], ['related', 'আরও জানুন'], ['sources', 'সূত্র'], ['subject', 'বিষয়'], ['topic', 'অধ্যায়'], ['order', 'ক্রম']]
    .filter(([k]) => JSON.stringify(b[k]) !== JSON.stringify(a[k])).map(([, t]) => t);
  if (other.length) out.push(`<div class="mut">আরও বদল: ${other.join(', ')}</div>`);
  return out.join('');
}
const changeLine = (id, c, button, note) => `<div class="line"><div class="grow"><div class="q">${esc((c.after || c.before).stem)}</div>${diff(c)}<div class="mut">${when(c.at)}${note || ''}</div></div>${button}</div>`;
function publishScreen() {
  const edits = Object.entries(S.pending.edits), n = edits.length, np = Object.keys(S.pending.papers).length, na = appCount();
  return `<div class="narrow"><div class="card pad row"><div class="grow"><h1>${n || np || na ? `${bn(n + na)}টি বদল তৈরি` : 'সব প্রকাশ করা আছে'}</h1>
      <div class="mut">প্রকাশ করলে ব্যবহারকারীর অ্যাপে যাবে (Wi-Fi পেলে, দিনে একবার)</div></div><button data-act="publish" ${n || np || na ? '' : 'disabled'}>প্রকাশ করুন</button></div>
    ${n || np || na ? `<div class="card">${appChanges()}${edits.map(([id, c]) => changeLine(id, c, `<button class="o" data-act="drop" data-v="${esc(id)}">ফেরত নিন</button>`)).join('')}
    ${Object.values(S.pending.papers).map((p) => `<div class="line"><div class="grow">প্রশ্নপত্র: <b>${esc(p.title)}</b></div></div>`).join('')}</div>` : ''}
    ${S.history.length ? `<div class="lb">আগে প্রকাশিত</div><div class="card">${S.history.slice(0, 5).map((c, i) => changeLine(c.id, c, `<button class="o" data-act="undo" data-v="${i}">আগেরটায় ফেরান</button>`)).join('')}
    <a class="line" data-act="page" data-v="history"><div class="grow">পুরো ইতিহাস</div><span class="arrow">›</span></a></div>` : ''}</div>`;
}
function historyScreen() {
  return head('ইতিহাস') + `<div class="card">${S.history.slice(0, 200).map((c, i) => changeLine(c.id, c, `<button class="o" data-act="undo" data-v="${i}">আগেরটায় ফেরান</button>`, ' · প্রকাশিত')).join('') || '<div class="pad mut">এখনো কিছু প্রকাশ হয়নি</div>'}</div>`;
}

function newPaperForm(p) {
  return head(p ? 'প্রশ্নপত্রের নাম ও বছর' : 'নতুন প্রশ্নপত্র', '<button class="o" data-act="back">‹ ফিরে যান</button>') +
    `<div class="card pad" style="max-width:560px"><div class="lb">পরীক্ষা</div><select id="pexam" ${p ? 'disabled' : ''}>${options(Object.entries(EXAMS), p?.exam || S.exam)}</select>
    <div class="lb">নাম</div><input id="ptitle" style="width:100%" value="${esc(p?.title)}"><div class="lb">বছর</div><input type="number" id="pyear" value="${esc(p?.year || new Date().getFullYear())}">
    <div class="lb">ব্যাংকের ভাগ <span class="mut">শুধু ব্যাংক হলে</span></div><select id="pset">${options(Object.entries(SETS), p?.set, '—')}</select>
    ${p ? '' : '<div class="lb">সময় (মিনিট)</div><input type="number" id="pmin" value="60"><div class="lb">প্রতি ভুলে কাটা নম্বর</div><input type="number" id="pneg" step="0.05" value="0.5">'}
    <div style="margin-top:16px"><button data-act="savepaper" data-v="${esc(p?.id || '')}">সংরক্ষণ</button></div></div>`;
}
async function savePaper(id) {
  const old = id && paperMeta(id), exam = old ? old.exam : $('#pexam').value;
  const title = $('#ptitle').value.trim(), year = Number($('#pyear').value), set = $('#pset').value || null;
  if (!title || !year) return toast('নাম আর বছর লিখুন');
  if (exam === 'bank' && !SETS[set]) return toast('ব্যাংকের ভাগ বাছুন');
  const p = old ? {...old, title, year, set: exam === 'bank' ? set : old.set} : {id: `${exam}-${year}-${hex8().slice(0, 6)}`, exam, title, year, date: null,
    set: exam === 'bank' ? set : null, question_count: 0, minutes: Number($('#pmin').value) || 60, marks_per_question: 1, negative_per_wrong: Number($('#pneg').value) || 0, count: 0};
  await changePending((x) => { x.papers[p.id] = p; }, 'অ্যাডমিন: প্রশ্নপত্র');
  S.exam = exam; S.paper = p.id; go('papers');
}
function pickPaper() {
  return head('কোন প্রশ্নপত্রে যোগ করবেন?', '<button class="o" data-act="back">‹ ফিরে যান</button>') +
    `<div class="card pad"><input id="pfind" style="width:100%" placeholder="প্রশ্নপত্রের নাম লিখুন"></div><div class="card" id="plist">${paperChoices('')}</div>`;
}
const paperChoices = (text) => allPapers().filter((p) => p.title.toLowerCase().includes(text.toLowerCase())).sort((a, b) => b.year - a.year).slice(0, 30)
  .map((p) => `<a class="line" data-act="addpaper" data-v="${esc(p.id)}"><div class="grow">${esc(p.title)} <span class="mut">${EXAMS[p.exam]} · ${bn(p.year)}</span></div></a>`).join('');

/* First run: fill the private repo from the app's content/papers folder. */
function setupScreen() {
  return head('প্রথমবারের সেটআপ') + `<div class="card pad"><p>গোপন রিপোতে এখনো প্রশ্ন নেই। কম্পিউটার থেকে অ্যাপের <b>content/papers</b> ফোল্ডারটি বাছুন। একবারই করতে হবে।</p>
    <div class="lb">ফোল্ডার</div><input type="file" id="folder" webkitdirectory multiple><div class="mut" id="setup"></div></div>`;
}
async function importFolder(fileList) {
  const note = (t) => { $('#setup').textContent = t; };
  const files = {}, papers = [], rows = [];
  const list = [...fileList].filter((f) => f.name.endsWith('.json'));
  for (const [i, f] of list.entries()) {
    const text = await f.text(), d = JSON.parse(text);
    if (!d.paper || !d.questions) continue;
    const qs = d.questions.filter((q) => q.status === 'published');
    files[paperPath(d.paper)] = text;
    papers.push({...d.paper, count: qs.length});
    qs.forEach((q) => rows.push(rowOf(d.paper.id, q)));
    if (i % 50 === 0) note(`পড়া হচ্ছে ${bn(i)}/${bn(list.length)}`);
  }
  if (!papers.length) return note('এই ফোল্ডারে কোনো প্রশ্নপত্র নেই');
  note(`${num(rows.length)}টি প্রশ্ন আপলোড হচ্ছে, কয়েক মিনিট লাগবে…`);
  await commit(CFG.data, {...files, 'index.json': JSON.stringify({papers, rows}), 'pending.json': JSON.stringify({edits: {}, papers: {}}), 'history.json': '[]'}, 'প্রথম আপলোড');
  S.papers = papers; S.rows = rows;
  go('dash'); render();
}
async function uploadExcel(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let bin = ''; for (let i = 0; i < bytes.length; i += 30000) bin += String.fromCharCode(...bytes.subarray(i, i + 30000));
  await gh(CFG.pub, `/contents/inbox/${Date.now()}.xlsx`, {method: 'PUT', body: {message: 'অ্যাডমিন: এক্সেল আপলোড', content: btoa(bin), branch: CFG.branch}});
  toast('আপলোড হয়েছে। এক্সেলের প্রশ্ন সরাসরি প্রকাশ হবে; ভুল থাকলে GitHub-এ Issue আসবে।', 8000);
}

/* Papers that the spreadsheet upload added live only in the public repo: copy them into the panel's data. */
async function syncExcel() {
  if (!S.papers.length) return;
  const tree = (repo) => gh(repo, `/git/trees/${CFG.branch}?recursive=1`).then((t) => t.tree);
  const mine = new Map((await tree(CFG.data)).map((f) => [f.path, f.sha]));
  const fresh = (await tree(CFG.pub)).filter((f) => /^papers\/[^/]+\/[^/]+\.json$/.test(f.path) && mine.get(f.path) !== f.sha);
  if (!fresh.length) return;
  const files = {};
  for (const f of fresh) {
    const data = await readJson(CFG.pub, f.path), qs = data.questions.filter((q) => q.status === 'published');
    files[f.path] = await gh(CFG.pub, `/contents/${f.path}?ref=${CFG.branch}`, {raw: true});
    S.papers = S.papers.filter((p) => p.id !== data.paper.id);
    S.rows = S.rows.filter((r) => r[R.paper] !== data.paper.id);
    S.papers.push({...data.paper, count: qs.length});
    qs.forEach((q) => S.rows.push(rowOf(data.paper.id, q)));
  }
  files['index.json'] = JSON.stringify({papers: S.papers, rows: S.rows});
  await commit(CFG.data, files, `এক্সেল থেকে আসা ${fresh.length}টি প্রশ্নপত্র`);
}

/* ---------- login, render, events ---------- */
function login(error = '') {
  $('#app').innerHTML = `<div class="login"><div class="card"><img src="logo.png" alt=""><h1 style="margin:14px 0 2px">ExamKosh অ্যাডমিন</h1><div class="mut">প্রশ্নব্যাংক পরিচালনা</div>
    <form id="login"><div class="lb" style="text-align:left">গোপন চাবি (GitHub টোকেন)</div><input type="password" id="token" autocomplete="current-password"><button>প্রবেশ করুন</button></form>
    <div class="mut" style="margin-top:12px;color:var(--err)">${esc(error)}</div><div class="mut">চাবি শুধু এই ব্রাউজারেই থাকবে</div></div></div>`;
}
async function start() {
  S.token = localStorage.getItem('examkosh-token') || '';
  if (!S.token) return login();
  $('#app').innerHTML = '<div class="login"><div class="card">প্রশ্ন আনা হচ্ছে…</div></div>';
  try {
    S.tax = S.tax || window.TAXONOMY || await (await fetch('taxonomy.json')).json();
    await gh(CFG.data, '');
    const index = await readJson(CFG.data, 'index.json', null);
    if (index) { S.papers = index.papers; S.rows = index.rows; }
    S.pending = await readJson(CFG.data, 'pending.json', {edits: {}, papers: {}});
    S.history = await readJson(CFG.data, 'history.json', []);
    S.conf = await readJson(CFG.data, 'config.json', {});
    S.notes = await readJson(CFG.data, 'notes.json', {});
    S.trash = await readJson(CFG.data, 'trash.json', []);
    await syncExcel();
    $('#app').innerHTML = '<nav></nav><main></main>';
    await render();
  } catch (e) {
    if ([401, 403, 404].includes(e.status)) localStorage.removeItem('examkosh-token');
    login(e.status === 401 ? 'চাবিটি ঠিক নয়' : e.status === 404 ? 'গোপন রিপো পাওয়া যায়নি বা চাবিতে অনুমতি নেই' : 'সংযোগ হয়নি: ' + e.message);
  }
}
let drawing = 0;
async function render() {
  const main = $('main'); if (!main) return;
  const [at = 'list', a, b] = route(), ticket = ++drawing;
  /* A syllabus draft lives only while its page is open: left behind, it would hide later changes. */
  if (!(at === 'app' && a === 'syllabus' && b)) D = null;
  drawNav();
  let html;
  if (!S.papers.length) html = setupScreen();
  else if (at === 'dash') html = dash();
  else if (at === 'papers') html = papersScreen();
  else if (at === 'edit') html = await edit(a, b);
  else if (at === 'verify') html = await verifyScreen();
  else if (at === 'publish') html = publishScreen();
  else if (at === 'history') html = historyScreen();
  else if (at === 'app') html = appScreen(a, b);
  else if (at === 'trash') html = trashScreen();
  else if (at === 'newpaper') html = newPaperForm(a && paperMeta(a));
  else if (at === 'pick') html = pickPaper();
  else html = list();
  if (ticket !== drawing) return;
  main.innerHTML = html;
  checks();
}

const ACT = {
  logout() { localStorage.removeItem('examkosh-token'); location.hash = ''; location.reload(); },
  quick(v) { closeMenu(); S.filter = v === 'all' ? {} : {tag: v}; S.page = 0; S.sel.clear(); go('list'); },
  tag(v) { S.filter.tag = v; S.page = 0; S.sel.clear(); render(); },
  page(v) { closeMenu(); go(v); },
  showmore() { S.page++; $('#results').innerHTML = listBody(); },
  sub() { S.sub = (route()[0] || 'list') === 'list' ? !S.sub : true; drawNav(); },
  menu() { $('#menu').classList.toggle('open'); },
  morefilters() { closeMenu(); S.more = !S.more; if (!S.more) { delete S.filter.year; delete S.filter.subject; delete S.filter.topic; } go('list'); },
  picking() { closeMenu(); S.picking = !S.picking; S.sel.clear(); go('list'); },

  edit(v) { go('edit/' + encodeURIComponent(v)); },
  new() { go('pick'); },
  addpaper(v) { go('edit/new/' + encodeURIComponent(v)); },
  addto() { go('edit/new/' + encodeURIComponent(S.paper)); },
  newpaper() { go('newpaper'); },
  renpaper() { go('newpaper/' + encodeURIComponent(S.paper)); },
  savepaper: savePaper,
  exam(v) { S.exam = v; S.paper = ''; render(); },
  paper(v) { S.paper = v; render(); },
  back() { history.back(); },
  verify() { go('verify'); },
  save: () => save(),
  savenext: () => save('next'),
  savenew: () => save('new'),
  fifth() { E.q = readForm(); if (E.q.options.length === 4) E.q.options.push(''); else { E.q.options.pop(); if (E.q.answer === 4) E.q.answer = -1; } $('main').innerHTML = editForm(); checks(); },
  async delete() { if (!confirm('প্রশ্নটি মুছে ফেলবেন? প্রকাশ করলে ব্যবহারকারীর অ্যাপ থেকেও মুছে যাবে।')) return; await saveEdits([{pid: E.pid, id: E.q.id, after: null}]); history.back(); },
  async bulk(v) {
    const topic = v === 'topic' ? prompt('অধ্যায়ের আইডি লিখুন (যেমন bangla_language.sandhi)') : '';
    const subject = topic && S.tax.subjects.find((s) => s.topics.some(([id]) => id === topic));
    if (v === 'topic' && !subject) return topic === null ? null : toast('এই অধ্যায় নেই');
    const list = [];
    for (const id of S.sel) {
      const found = await loadQuestion(id);
      if (found?.q) list.push({pid: found.pid, id, after: withChange(found.q, (q) => subject ? (q.subject = subject.id, q.topic = topic) : setTag(q, v.slice(0, -1), v.endsWith('+')))});
    }
    await saveEdits(list); S.sel.clear(); toast(`${bn(list.length)}টি বদল জমা হয়েছে`); render();
  },
  async vok() {
    const exp = $('#vexp').value.trim(); if (!exp) return toast('ব্যাখ্যা ফাঁকা');
    await saveEdits([{pid: E.pid, id: E.q.id, after: withChange(E.q, (q) => { q.explanation = exp; setTag(q, 'disputed', false); })}]); render(); window.scrollTo(0, 0);
  },
  vskip() { S.skipped.add(E.q.id); render(); },
  unskip() { S.skipped.clear(); render(); },
  choose(v) { E.q.answer = Number(v); $$('.pick').forEach((b, i) => b.classList.toggle('right', i === E.q.answer)); },
  async drop(v) { await changePending((p) => { delete p.edits[v]; }, 'অ্যাডমিন: বদল ফেলে দেওয়া'); render(); },
  async publish() {
    if (!confirm('সব বদল ব্যবহারকারীদের কাছে পাঠাবেন?')) return;
    toast('প্রকাশ হচ্ছে…', 60000);
    await publish(); toast('প্রকাশ হয়েছে। কয়েক মিনিটে প্যাক তৈরি হবে।', 6000); render();
  },
  async rebuild() { closeMenu(); await buildPack(); toast('প্যাক বানানো শুরু হয়েছে'); },
  async undo(v) {
    const c = S.history[Number(v)];
    await saveEdits([{pid: c.paper, id: c.id, after: c.before && {...c.before, rev: (c.after?.rev || c.before.rev || 1) + 1}}]);
    toast('আগের লেখা জমা হয়েছে। অ্যাপে ফেরাতে প্রকাশ করুন।'); go('publish');
  },
  excel() { closeMenu(); const i = document.createElement('input'); i.type = 'file'; i.accept = '.xlsx'; i.onchange = () => run(() => uploadExcel(i.files[0])); i.click(); },
};
Object.assign(ACT, APP_ACT);
const closeMenu = () => $('#menu')?.classList.remove('open');
let busy = false;
async function run(fn) {
  if (busy) return;
  busy = true; document.body.style.cursor = 'wait';
  try { await fn(); }
  catch (e) { console.error(e); toast('হয়নি: ' + e.message, 7000); }
  finally { busy = false; document.body.style.cursor = ''; }
}
document.addEventListener('click', (e) => { if (!e.target.closest('.more')) closeMenu(); const el = e.target.closest('[data-act]'); if (el) run(() => ACT[el.dataset.act](el.dataset.v)); });
document.addEventListener('submit', (e) => { e.preventDefault(); const t = $('#token').value.trim(); if (t) { localStorage.setItem('examkosh-token', t); start(); } });
document.addEventListener('input', (e) => {
  const t = e.target;
  if (t.dataset.f === 'text') { S.filter.text = t.value; S.page = 0; S.sel.clear(); clearTimeout(S.typing); S.typing = setTimeout(() => { $('#results').innerHTML = listBody(); }, 250); }
  else if (t.id === 'pfind') $('#plist').innerHTML = paperChoices(t.value);
  else if (E && $('#checks')) checks();
});
document.addEventListener('change', (e) => {
  const t = e.target;
  if (t.dataset.f && t.dataset.f !== 'text') { S.filter[t.dataset.f] = t.value; S.sel.clear(); if (t.dataset.f === 'subject') S.filter.topic = ''; if (t.dataset.f === 'exam') S.filter.paper = ''; S.page = 0; render(); }
  else if (t.dataset.sel) { t.checked ? S.sel.add(t.dataset.sel) : S.sel.delete(t.dataset.sel); $('#results').innerHTML = listBody(); }
  else if (t.id === 'subject') { $('#topic').innerHTML = options(topicsOf(t.value)); checks(); }
  else if (t.id === 'folder') run(() => importFolder(t.files));
});
window.addEventListener('hashchange', () => render().catch((e) => toast('হয়নি: ' + e.message, 7000)));
start();
