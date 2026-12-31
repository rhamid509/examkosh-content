'use strict';
/*
 * The "অ্যাপ" pages: notice, ads, syllabus, chapter notes, reports, and taking a paper off the phones.
 * Loaded before app.js; uses its helpers only when called.
 *
 * Published settings live in config.json and notes.json (both repos). Unpublished changes wait in pending.json:
 *   config: only the changed keys (notice, ads, syllabus, reportUrl); null = cleared
 *   remove: {paperId: true (take down) | false (bring back)}
 *   notes:  {topicId: note | null}
 */
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const hasNote = (n) => !!n && !!(n.theme || n.examTrend || (n.keyFacts || []).length);

function mergeConf(published, pending) {
  const out = {...published};
  for (const [k, v] of Object.entries(pending.config || {})) if (v === null) delete out[k]; else out[k] = v;
  const removed = new Set(published.removedPapers || []);
  for (const [id, on] of Object.entries(pending.remove || {})) on ? removed.add(id) : removed.delete(id);
  out.removedPapers = [...removed];
  return out;
}
function mergeNotes(published, changes) {
  const out = {...published};
  for (const [id, n] of Object.entries(changes || {})) if (hasNote(n)) out[id] = n; else delete out[id];
  return out;
}
const conf = () => mergeConf(S.conf, S.pending);
const notes = () => mergeNotes(S.notes, S.pending.notes);
const isRemoved = (id) => conf().removedPapers.includes(id);
const appCount = () => Object.keys(S.pending.config || {}).length + Object.keys(S.pending.remove || {}).length + Object.keys(S.pending.notes || {}).length;

async function setConf(key, value) {
  await changePending((p) => {
    p.config = p.config || {};
    if (same(value, S.conf[key])) delete p.config[key]; else p.config[key] = value;
  }, 'অ্যাডমিন: অ্যাপের সেটিং');
}
async function setRemoved(id, on) {
  await changePending((p) => {
    p.remove = p.remove || {};
    if (on === (S.conf.removedPapers || []).includes(id)) delete p.remove[id]; else p.remove[id] = on;
  }, 'অ্যাডমিন: প্রশ্নপত্র সরানো/ফেরানো');
}
async function setNote(topic, note) {
  await changePending((p) => {
    p.notes = p.notes || {};
    if (same(hasNote(note) ? note : null, S.notes[topic])) delete p.notes[topic]; else p.notes[topic] = hasNote(note) ? note : null;
  }, 'অ্যাডমিন: অধ্যায়ের নোট');
}

/* ---------- screens ---------- */
const topicTitle = (id) => { for (const s of S.tax.subjects) for (const [t, title] of s.topics) if (t === id) return title; return id; };
const backHead = (title) => head(title, '<a class="mut" data-act="page" data-v="app">‹ ফিরে যান</a>');
const CONF_NAMES = {notice: 'নোটিশ', ads: 'বিজ্ঞাপন', syllabus: 'সিলেবাস ও নম্বর', reportUrl: 'রিপোর্টের ঠিকানা'};
const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };

function appScreen(part, arg) {
  if (part === 'notice') return noticeScreen();
  if (part === 'ads') return adsScreen();
  if (part === 'syllabus') return arg ? examScreen(arg) : syllabusList();
  if (part === 'notes') return arg ? noteScreen(arg) : notesList();
  if (part === 'reports') return reportsScreen();
  const c = conf(), ads = c.ads || {enabled: true, setsBetween: 2, minGapSeconds: 90};
  const row = (to, title, sub) => `<a class="line" data-act="page" data-v="${to.startsWith('../') ? to.slice(3) : 'app/' + to}"><div class="grow"><b>${title}</b><div class="mut">${sub}</div></div><span class="arrow">›</span></a>`;
  const n = c.notice && (!c.notice.until || c.notice.until >= today()) ? c.notice.text : 'কোনো নোটিশ নেই';
  return head('অ্যাপ নিয়ন্ত্রণ') + `<div class="narrow"><div class="card">
    ${row('notice', 'হোমের নোটিশ', esc(n))}
    ${row('ads', 'বিজ্ঞাপন', ads.enabled ? `প্রতি ${bn(ads.setsBetween)} সেটে একবার, অন্তত ${bn(ads.minGapSeconds)} সেকেন্ড পরপর` : 'বন্ধ')}
    ${row('syllabus', 'সিলেবাস ও নম্বর', c.syllabus ? `${bn(c.syllabus.length)}টি পরীক্ষার বণ্টন বদলানো` : 'অ্যাপের ভেতরের বণ্টন')}
    ${row('notes', 'অধ্যায়ের নোট', `${bn(Object.keys(notes()).length)}টি অধ্যায়ে নোট আছে`)}
    ${row('reports', 'ব্যবহারকারীর রিপোর্ট', c.reportUrl ? 'Google Sheet-এ আসছে' : 'এখনো চালু করা হয়নি')}
    ${row('../trash', 'সরানো ও মোছা', `${bn(c.removedPapers.length)}টি প্রশ্নপত্র, ${bn(deletedQuestions().length)}টি প্রশ্ন · এখান থেকে ফেরানো যায়`)}
    </div><div class="mut">এখানকার যেকোনো বদল "প্রকাশ" করলে তবেই ফোনে যায়। ফোন সাধারণত এক দিনের মধ্যে পেয়ে যায়।</div></div>`;
}

function noticeScreen() {
  const n = conf().notice || {};
  return backHead('হোমের নোটিশ') + `<div class="narrow"><div class="card pad">
    <div class="lb" style="margin-top:0">এক লাইনের নোটিশ <span class="mut">সর্বোচ্চ ১২০ অক্ষর; ছোট রাখলে ফোনে পুরোটা দেখা যায়</span></div><input type="text" id="ntext" maxlength="120" style="width:100%" value="${esc(n.text)}">
    <div class="lb">বিস্তারিত <span class="mut">চাপ দিলে দেখা যাবে (না দিলেও চলে)</span></div><textarea id="ndetail" rows="4" maxlength="1000">${esc(n.detail)}</textarea>
    <div class="lb">লিংক <span class="mut">https:// দিয়ে শুরু (না দিলেও চলে)</span></div><input type="text" id="nlink" style="width:100%" value="${esc(n.link)}" placeholder="https://">
    <div class="lb">কোন তারিখ পর্যন্ত দেখাবে <span class="mut">ফাঁকা রাখলে সরানো পর্যন্ত</span></div><input type="date" id="nuntil" value="${esc(n.until)}">
    <div class="row" style="margin-top:18px"><button data-act="savenotice">সংরক্ষণ করুন</button>${conf().notice ? '<button class="o red" data-act="dropnotice">নোটিশ সরান</button>' : ''}</div></div></div>`;
}

function adsScreen() {
  const a = conf().ads || {enabled: true, setsBetween: 2, minGapSeconds: 90};
  return backHead('বিজ্ঞাপন') + `<div class="narrow"><div class="card pad">
    <label class="row"><input type="checkbox" id="adon" ${a.enabled ? 'checked' : ''}> ফুল-স্ক্রিন বিজ্ঞাপন চালু</label>
    <div class="lb">কয়টা অনুশীলন সেট পরপর একবার <span class="mut">২ থেকে ২০</span></div><input type="number" id="adsets" min="2" max="20" value="${esc(a.setsBetween)}">
    <div class="lb">দুই বিজ্ঞাপনের মাঝে অন্তত কত সেকেন্ড <span class="mut">৯০ থেকে ৩৬০০</span></div><input type="number" id="adgap" min="90" max="3600" value="${esc(a.minGapSeconds)}">
    <p class="mut" style="margin-top:12px">এখান থেকে বিজ্ঞাপন শুধু কমানো বা বন্ধ করা যায়। ২ সেট ও ৯০ সেকেন্ডের চেয়ে ঘন করা যায় না। পরীক্ষা ও মডেল টেস্ট শেষে আগের মতোই দেখায় (ফাঁকের নিয়ম মেনে)।</p>
    <div class="row" style="margin-top:14px"><button data-act="saveads">সংরক্ষণ করুন</button></div></div></div>`;
}

const builtIn = (id) => window.SYLLABUS.find((e) => e.id === id);
const examNow = (id) => (conf().syllabus || []).find((e) => e.id === id) || builtIn(id);
function syllabusList() {
  const edited = conf().syllabus || [];
  return backHead('সিলেবাস ও নম্বর') + `<div class="narrow"><div class="card">${window.SYLLABUS.map((b) => { const e = examNow(b.id);
    return `<a class="line" data-act="page" data-v="app/syllabus/${b.id}"><div class="grow"><b>${esc(e.name)}</b><div class="mut">${e.total ? `${bn(e.total)} নম্বর · ` : ''}${bn(e.parts.length)}টি ভাগ${edited.some((x) => x.id === b.id) ? ' · বদলানো' : ''}</div></div><span class="arrow">›</span></a>`; }).join('')}</div></div>`;
}
let D = null; /* the exam open in the syllabus editor */
function examScreen(id) {
  if (!builtIn(id)) return syllabusList();
  if (!D || D.id !== id) D = clone(examNow(id));
  return examForm();
}
function examForm() {
  const part = (p, i) => `<div class="card pad" data-part="${i}"><div class="row"><input type="text" class="grow" data-k="title" value="${esc(p.title)}" placeholder="ভাগের নাম">
    <input type="number" data-k="marks" min="0" max="1000" value="${esc(p.marks)}" placeholder="নম্বর" style="width:110px"><button class="o red" data-act="delpart" data-v="${i}">বাদ</button></div>
    <details><summary>কোন কোন বিষয় এই ভাগে: ${esc(p.subjects.map(subjectTitle).join(', ') || 'বাছুন')}</summary>
    ${S.tax.subjects.map((s) => `<label class="row"><input type="checkbox" data-subject="${esc(s.id)}" ${p.subjects.includes(s.id) ? 'checked' : ''}> ${esc(s.title)}</label>`).join('')}</details></div>`;
  return head(esc(D.name), '<a class="mut" data-act="page" data-v="app/syllabus">‹ ফিরে যান</a>') + `<div class="narrow"><div class="card pad">
    <div class="row"><label>মোট নম্বর<br><input type="number" id="stotal" min="1" max="1000" value="${esc(D.total)}" style="width:130px"></label>
    <label>সময়<br><input type="text" id="stime" value="${esc(D.time)}" placeholder="যেমন ২ ঘণ্টা" style="width:150px"></label>
    <label>ভুলে কাটা<br><input type="text" id="spenalty" value="${esc(D.penalty)}" placeholder="যেমন ০.৫০" style="width:120px"></label>
    <label>পাস নম্বর<br><input type="text" id="spass" value="${esc(D.pass)}" style="width:110px"></label></div>
    <div class="lb">নিচের ব্যাখ্যা <span class="mut">কোন বিজ্ঞপ্তি থেকে নেওয়া</span></div><textarea id="snote" rows="4">${esc(D.note)}</textarea>
    <div class="lb">কবে মিলিয়ে দেখা</div><input type="text" id="schecked" value="${esc(D.checked)}" placeholder="যেমন জানুয়ারি ২০২৭">
    <label class="row" style="margin-top:12px"><input type="checkbox" id="sconfirmed" ${D.confirmed ? 'checked' : ''}> সরকারি বিজ্ঞপ্তি থেকে নিশ্চিত</label></div>
    ${D.parts.map(part).join('')}
    <div class="row"><button class="o" data-act="addpart">+ ভাগ যোগ</button><button class="o" data-act="resetexam">অ্যাপের আগেরটায় ফেরান</button><span class="grow"></span><button data-act="saveexam">সংরক্ষণ করুন</button></div></div>`;
}
function readExam() {
  const v = (s) => $(s).value.trim();
  return {
    id: D.id, name: D.name, total: v('#stotal') ? Number(v('#stotal')) : null,
    parts: $$('[data-part]').map((el) => ({
      title: el.querySelector('[data-k=title]').value.trim(),
      marks: el.querySelector('[data-k=marks]').value.trim() === '' ? null : Number(el.querySelector('[data-k=marks]').value),
      subjects: [...el.querySelectorAll('[data-subject]')].filter((x) => x.checked).map((x) => x.dataset.subject),
    })),
    note: v('#snote'), confirmed: $('#sconfirmed').checked, time: v('#stime'), penalty: v('#spenalty'), pass: v('#spass'), checked: v('#schecked'),
  };
}
async function keepExam(exam) {
  const others = (conf().syllabus || []).filter((e) => e.id !== exam.id);
  const changed = same(exam, builtIn(exam.id)) ? others : [...others, exam];
  const order = window.SYLLABUS.map((e) => e.id);
  changed.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  await setConf('syllabus', changed.length ? changed : null);
}

function notesList() {
  const all = notes();
  return backHead('অধ্যায়ের নোট') + `<div class="narrow">${S.tax.subjects.map((s) => `<details class="card pad" ${s.topics.some(([id]) => all[id]) ? 'open' : ''}><summary>${esc(s.title)}</summary>
    ${s.topics.map(([id, title]) => `<a class="line" data-act="page" data-v="app/notes/${esc(id)}"><div class="grow">${esc(title)}</div>${all[id] ? '<span class="pill g">নোট আছে</span>' : ''}<span class="arrow">›</span></a>`).join('')}</details>`).join('')}</div>`;
}
const factLines = (n) => (n.keyFacts || []).map((f) => `${f.label} | ${f.value}`).join('\n');
function noteScreen(topic) {
  const n = notes()[topic] || {};
  return head(esc(topicTitle(topic)), '<a class="mut" data-act="page" data-v="app/notes">‹ ফিরে যান</a>') + `<div class="narrow"><div class="card pad">
    <div class="lb" style="margin-top:0">মূল কথা</div><textarea id="theme" rows="5">${esc(n.theme)}</textarea>
    <div class="lb">মনে রাখার তথ্য <span class="mut">প্রতি লাইনে: তথ্যের নাম | তথ্য</span></div><textarea id="facts" rows="6" placeholder="আবিষ্কারক | হরপ্রসাদ শাস্ত্রী">${esc(factLines(n))}</textarea>
    <div class="lb">পরীক্ষায় যেভাবে আসে</div><textarea id="trend" rows="4">${esc(n.examTrend)}</textarea>
    <div class="row" style="margin-top:14px"><button data-act="savenote" data-v="${esc(topic)}">সংরক্ষণ করুন</button>${notes()[topic] ? `<button class="o red" data-act="dropnotetext" data-v="${esc(topic)}">নোট মুছুন</button>` : ''}</div></div></div>`;
}

const reportKey = () => localStorage.getItem('examkosh-report-key') || '';
async function sheet(body) {
  const url = conf().reportUrl;
  if (!url || !reportKey()) throw new Error('ঠিকানা আর চাবি দিন');
  const r = await fetch(url, {method: 'POST', headers: {'Content-Type': 'text/plain;charset=utf-8'}, body: JSON.stringify({...body, key: reportKey()})});
  const data = await r.json();
  if (!data.ok) throw new Error(data.error === 'key' ? 'চাবিটি ঠিক নয়' : 'শিট থেকে সাড়া ঠিক আসেনি');
  return data;
}
function reportsScreen() {
  const url = conf().reportUrl || '', rows = new Map(allRows().map((r) => [r[R.id], r]));
  const list = (S.reports || []).map((x) => {
    const r = rows.get(x.questionId);
    return `<div class="line"><div class="grow"><div class="q">${r ? esc(r[R.stem]) : esc(x.questionId)}</div><div><span class="pill">${esc(x.reason)}</span></div>
      <div class="mut">${esc(paperMeta(x.paperId)?.title || x.paperId)} · ${x.at ? when(x.at) : ''} · অ্যাপ ${esc(x.appVersion)}</div></div>
      ${r ? `<button class="o" data-act="edit" data-v="${esc(x.questionId)}">ঠিক করুন</button>` : ''}<button class="o" data-act="donereport" data-v="${esc(x.id)}">হয়ে গেছে</button></div>`;
  }).join('');
  return backHead('ব্যবহারকারীর রিপোর্ট') + `<div class="narrow"><div class="card pad">
    <div class="lb" style="margin-top:0">শিটের ঠিকানা <span class="mut">https://script.google.com/… (সেটআপের ধাপ tools/report-sheet/README.md-এ)</span></div><input type="text" id="rurl" style="width:100%" value="${esc(url)}">
    <div class="lb">গোপন চাবি <span class="mut">শুধু এই ব্রাউজারে থাকে, প্রকাশ হয় না</span></div><input type="password" id="rkey" style="width:100%" value="${esc(reportKey())}" autocomplete="off">
    <div class="row" style="margin-top:14px"><button data-act="savereporturl">সংরক্ষণ</button><button class="o" data-act="loadreports">রিপোর্ট আনুন</button></div></div>
    ${S.reports ? `<div class="card">${list || '<div class="pad mut">নতুন কোনো রিপোর্ট নেই</div>'}</div>` : ''}</div>`;
}

/* ---------- removed papers and deleted questions ---------- */
/* Published deletions, newest first; a question that was put back leaves the list. */
function nextTrash(old, log) {
  const out = new Map(old.map((t) => [t.id, t]));
  for (const c of [...log].reverse()) {
    out.delete(c.id);
    if (!c.after && c.before) out.set(c.id, {id: c.id, paper: c.paper, before: c.before, at: c.at});
  }
  return [...out.values()].sort((a, b) => b.at.localeCompare(a.at));
}
/* Everything deleted and not back: waiting to be published, then the published ones. */
function deletedQuestions() {
  const alive = new Set(allRows().map((r) => r[R.id]));
  const waiting = Object.entries(S.pending.edits).filter(([, e]) => !e.after && e.before).map(([id, e]) => ({id, paper: e.paper, before: e.before, at: e.at, waiting: true}));
  /* history.json covers deletions published before trash.json existed. */
  const published = nextTrash(S.trash, S.history.filter((c) => !S.trash.some((t) => t.id === c.id)));
  return [...waiting, ...published.filter((t) => !alive.has(t.id) && !S.pending.edits[t.id])];
}
function trashScreen() {
  const papers = conf().removedPapers, questions = deletedQuestions();
  const note = (id) => (id in (S.pending.remove || {}) ? ' · প্রকাশের অপেক্ষায়' : '');
  return head('সরানো ও মোছা') + `<div class="narrow">
    <div class="lb">সরানো প্রশ্নপত্র ${bn(papers.length)}টি</div><div class="card">${papers.map((id) => `<div class="line"><div class="grow"><b>${esc(paperMeta(id)?.title || id)}</b>
      <div class="mut">ফোন থেকে সরানো${note(id)}</div></div><button class="o" data-act="restorepaper" data-v="${esc(id)}">ফিরিয়ে আনুন</button></div>`).join('') || '<div class="pad mut">কোনো প্রশ্নপত্র সরানো নেই</div>'}</div>
    <div class="lb">মোছা প্রশ্ন ${bn(questions.length)}টি</div><div class="card">${questions.map((t) => `<div class="line"><div class="grow"><div class="q">${esc(t.before.stem)}</div>
      <div class="ok">✓ ${esc(answerText(t.before))}</div><div class="mut">${esc(paperMeta(t.paper)?.title || t.paper)} · ${when(t.at)}${t.waiting ? ' · প্রকাশের অপেক্ষায়' : ''}</div></div>
      <button class="o" data-act="restorequestion" data-v="${esc(t.id)}">ফিরিয়ে আনুন</button></div>`).join('') || '<div class="pad mut">কোনো প্রশ্ন মোছা নেই</div>'}</div>
    <div class="mut">ফিরিয়ে আনার পর "প্রকাশ" করলে ব্যবহারকারীর অ্যাপে ফিরবে।</div></div>`;
}

/* The unpublished app changes, for the publish page. */
function appChanges() {
  const line = (text, act, v) => `<div class="line"><div class="grow">${text}</div><button class="o" data-act="${act}" data-v="${esc(v)}">ফেরত নিন</button></div>`;
  return Object.keys(S.pending.config || {}).map((k) => line(`<b>${CONF_NAMES[k] || esc(k)}</b> বদলানো`, 'dropconf', k)).join('') +
    Object.entries(S.pending.remove || {}).map(([id, on]) => line(`${on ? 'ফোন থেকে সরানো হবে' : 'ফোনে ফিরিয়ে দেওয়া হবে'}: <b>${esc(paperMeta(id)?.title || id)}</b>`, 'dropremove', id)).join('') +
    Object.keys(S.pending.notes || {}).map((id) => line(`অধ্যায়ের নোট: <b>${esc(topicTitle(id))}</b>`, 'dropnote', id)).join('');
}

const APP_ACT = {
  async savenotice() {
    const text = $('#ntext').value.trim().replace(/\s+/g, ' '), detail = $('#ndetail').value.trim(), link = $('#nlink').value.trim(), until = $('#nuntil').value;
    if (!text) return toast('নোটিশের লাইনটি লিখুন');
    if (link && !/^https:\/\/\S+$/.test(link)) return toast('লিংক https:// দিয়ে শুরু হতে হবে');
    if (until && until < today()) return toast('তারিখটা পার হয়ে গেছে');
    await setConf('notice', {text, detail, link, until});
    toast('সংরক্ষণ হয়েছে। অ্যাপে যেতে "প্রকাশ" করুন।'); go('app');
  },
  async dropnotice() { await setConf('notice', null); toast('সরানো হলো। অ্যাপ থেকে যেতে "প্রকাশ" করুন।'); go('app'); },
  async saveads() {
    const sets = Number($('#adsets').value), gap = Number($('#adgap').value);
    if (!Number.isInteger(sets) || sets < 2 || sets > 20) return toast('সেট ২ থেকে ২০-এর মধ্যে দিন');
    if (!Number.isInteger(gap) || gap < 90 || gap > 3600) return toast('সেকেন্ড ৯০ থেকে ৩৬০০-এর মধ্যে দিন');
    const value = {enabled: $('#adon').checked, setsBetween: sets, minGapSeconds: gap};
    await setConf('ads', same(value, {enabled: true, setsBetween: 2, minGapSeconds: 90}) && !S.conf.ads ? null : value);
    toast('সংরক্ষণ হয়েছে। অ্যাপে যেতে "প্রকাশ" করুন।'); go('app');
  },
  addpart() { D = readExam(); D.parts.push({title: '', marks: null, subjects: []}); $('main').innerHTML = examForm(); },
  delpart(v) { D = readExam(); D.parts.splice(Number(v), 1); $('main').innerHTML = examForm(); },
  async saveexam() {
    const e = readExam();
    if (!e.parts.length) return toast('অন্তত একটি ভাগ রাখুন');
    if (e.parts.some((p) => !p.title || !p.subjects.length)) return toast('প্রতিটি ভাগের নাম আর অন্তত একটি বিষয় দিন');
    if (e.parts.some((p) => p.marks !== null && !(Number.isInteger(p.marks) && p.marks >= 0 && p.marks <= 1000))) return toast('নম্বর ০ থেকে ১০০০-এর পূর্ণ সংখ্যা');
    if (e.total !== null && !(Number.isInteger(e.total) && e.total >= 1 && e.total <= 1000)) return toast('মোট নম্বর ঠিক করুন');
    if (!e.checked) return toast('কবে মিলিয়ে দেখলেন তা লিখুন');
    const sum = e.parts.reduce((a, p) => a + (p.marks || 0), 0);
    if (e.total !== null && e.parts.every((p) => p.marks !== null) && sum !== e.total && !confirm(`ভাগগুলোর যোগফল ${bn(sum)}, মোট লিখেছেন ${bn(e.total)}। তবুও রাখবেন?`)) return;
    await keepExam(e); D = null; toast('সংরক্ষণ হয়েছে। অ্যাপে যেতে "প্রকাশ" করুন।'); go('app/syllabus');
  },
  async resetexam() { await keepExam(clone(builtIn(D.id))); D = null; toast('অ্যাপের আগের বণ্টন ফেরানো হলো।'); go('app/syllabus'); },
  async savenote(topic) {
    const all = lines($('#facts').value), bad = all.filter((l) => !/^[^|]+\|.*\S/.test(l));
    if (bad.length) return toast(`এই লাইনে "নাম | তথ্য" নেই: ${bad[0]}`);
    const keyFacts = all.map((l) => { const [label, ...value] = l.split('|'); return {label: label.trim(), value: value.join('|').trim()}; });
    await setNote(topic, {theme: $('#theme').value.trim(), examTrend: $('#trend').value.trim(), keyFacts});
    toast('সংরক্ষণ হয়েছে। অ্যাপে যেতে "প্রকাশ" করুন।'); go('app/notes');
  },
  async dropnotetext(topic) { if (!confirm('এই অধ্যায়ের নোট মুছবেন?')) return; await setNote(topic, null); go('app/notes'); },
  async savereporturl() {
    const url = $('#rurl').value.trim(), key = $('#rkey').value.trim();
    if (url && !url.startsWith('https://script.google.com/')) return toast('ঠিকানা https://script.google.com/ দিয়ে শুরু হবে');
    key ? localStorage.setItem('examkosh-report-key', key) : localStorage.removeItem('examkosh-report-key');
    await setConf('reportUrl', url || null); toast('সংরক্ষণ হয়েছে। অ্যাপে চালু হতে "প্রকাশ" করুন।'); render();
  },
  async loadreports() { S.reports = (await sheet({action: 'list'})).reports; render(); },
  async donereport(id) { await sheet({action: 'done', ids: [id]}); S.reports = (S.reports || []).filter((x) => x.id !== id); render(); },
  async removepaper(id) {
    if (!confirm(`"${paperMeta(id).title}" প্রশ্নপত্রটি সব ফোন থেকে সরবে (প্রকাশ করার পর)। প্যানেলে থেকে যাবে, পরে ফেরানো যাবে। সরাবেন?`)) return;
    await setRemoved(id, true); render();
  },
  async restorepaper(id) { await setRemoved(id, false); render(); },
  async restorequestion(id) {
    const t = deletedQuestions().find((x) => x.id === id);
    if (!t) return;
    if (t.waiting) { await changePending((p) => { delete p.edits[id]; }, 'অ্যাডমিন: মোছা প্রশ্ন ফেরানো'); toast('প্রশ্নটি ফিরে এসেছে।'); }
    else { await saveEdits([{pid: t.paper, id, after: {...t.before, rev: (t.before.rev || 1) + 1}}]); toast('ফিরে এসেছে। অ্যাপে পাঠাতে "প্রকাশ" করুন।'); }
    render();
  },
  async dropconf(k) { await changePending((p) => { delete (p.config || {})[k]; }, 'অ্যাডমিন: বদল ফেলে দেওয়া'); render(); },
  async dropremove(id) { await changePending((p) => { delete (p.remove || {})[id]; }, 'অ্যাডমিন: বদল ফেলে দেওয়া'); render(); },
  async dropnote(id) { await changePending((p) => { delete (p.notes || {})[id]; }, 'অ্যাডমিন: বদল ফেলে দেওয়া'); render(); },
};
