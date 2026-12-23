/* Жолооны шалгалт: learning path, lessons, serious exam mode, status.
   Question data comes from data.js (window.QDATA), built by tools/build.py. */
(() => {
'use strict';
const D = window.QDATA;
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
// A data.js from an older version (cached by the browser) has no units.
if (!D || !D.units) { $('#col').innerHTML = '<p style="padding:24px">Асуултын файл ачаалагдсангүй эсвэл хуучин байна. Хуудсыг дахин ачаална уу (Ctrl+F5).</p>'; return; }

/* The real theory exam (журам 4.3, 6.1): 20 questions, 20 minutes, 90% (18+) correct to pass. */
const EXAM_N = 20, EXAM_MIN = 20, PASS_WRONG = 2;
const LESSON_N = 10, PER_NODE = 12, MAX_NODES = 10, TEST_N = 10, TEST_PASS = 0.8, GOAL = 30;
const K = {stats: 'zhd.v1.stats', exams: 'zhd.v1.exams', tickets: 'zhd.v1.tickets', cards: 'zhd.v1.cards',
  prog: 'zhd.v2.prog', seen: 'zhd.v2.seen', meta: 'zhd.v2.meta', deck: 'zhd.v2.deck', prefs: 'zhd.v2.prefs', sess: 'zhd.v2.sess'};
const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

/* ---------- data ---------- */
// Categories look like road information signs: blue while open, green once done, grey while locked.
const UC = [['var(--blue)', 'var(--blue-d)']];
const DECO = ['s_5_5', 's_2_5', 's_3_5', 's_6_16', 's_2_1', 's_5_14', 's_1_7', 's_1_28', 's_5_16', 's_4_1_a', 's_2_24', 's_2_20',
  's_2_28', 's_3_1', 's_5_19_a', 's_1_1', 's_1_27', 's_5_23', 's_5_1', 's_2_4', 's_5_21', 's_6_4', 's_1_17', 's_6_1', 's_4_4'];
const UNITS = D.units.map((u, i) => ({...u, i, ids: [], c: UC[i % UC.length]}));
const Q = new Map();
for (const q of D.questions) { Q.set(q.id, {...q, real: false}); UNITS[q.u].ids.push(q.id); }
for (const r of D.real) { Q.set(r.id, {...r, real: true, a: r.a - 1}); UNITS[r.u].ids.push(r.id); }
for (const u of UNITS) u.nodes = Math.max(1, Math.min(MAX_NODES, Math.ceil(u.ids.length / PER_NODE)));
const TEXT_IDS = D.questions.map(q => q.id), REAL_IDS = D.real.map(r => r.id), ALL = [...Q.keys()];
const CARDS = [...new Set(D.real.map(r => r.c))].sort((a, b) => a - b);
// Glossary: q.tm lists the terms a question uses, q.tw where they stand in its text, q.df marks a definition question.
const TERMS = D.terms || [], TERM = new Map(TERMS.map(t => [t.id, t])), TERM_Q = new Map();
for (const q of Q.values()) for (const k of q.tm || []) { const id = TERMS[k].id; if (!TERM_Q.has(id)) TERM_Q.set(id, []); TERM_Q.get(id).push(q.id); }

/* ---------- saved state ---------- */
let stats, exams, tbest, cbest, prog, seen, meta, prefs;
function loadState() {
  stats = load(K.stats, {});          // id -> [times seen, times correct, last answer: 1 right, 0 wrong, 2 cleared by the old site]
  exams = load(K.exams, []);          // [{d, s, n, sec, r}]
  tbest = load(K.tickets, {}); cbest = load(K.cards, {});
  prog = Object.assign({u: {}}, load(K.prog, {}));    // u[i] = {l: lessons done, t: unit test passed}
  seen = load(K.seen, {});            // id -> session number when last shown
  meta = Object.assign({tick: 0, xp: 0, days: {}, streak: 0, last: ''}, load(K.meta, {}));
  prefs = Object.assign({sound: true, cardExam: false, cardTab: 'real', sort: 'path'}, load(K.prefs, {}));
}
loadState();
let S = null, timer = null;

/* ---------- helpers ---------- */
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const pad2 = n => String(n).padStart(2, '0');
const dayKey = (d = new Date()) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const dayBefore = () => { const d = new Date(); d.setDate(d.getDate() - 1); return dayKey(d); };
const fmtTime = ms => { const s = Math.max(0, Math.round(ms / 1000)); return Math.floor(s / 60) + ':' + pad2(s % 60); };
const stamp = () => { const d = new Date(); return `${d.getFullYear()}.${pad2(d.getMonth() + 1)}.${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };
const refText = r => /^MNS/.test(r) ? r : 'ЗХД ' + r;
const pct = (a, b) => b ? Math.round(100 * a / b) : 0;
// Overall progress moves slowly across 1600 questions, so below 10% it keeps one decimal.
const pctf = (a, b) => { const p = b ? 100 * a / b : 0; return p > 0 && p < 10 ? Math.round(p * 10) / 10 : Math.round(p); };
const any = a => a[Math.floor(Math.random() * a.length)];
function toast(msg) {
  $$('.toast').forEach(t => t.remove());
  const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; t.setAttribute('role', 'status');
  document.body.append(t); setTimeout(() => t.remove(), 2600);
}
/* A small confirm box that resolves true or false. During the exam it takes the plain exam look. */
let askDone = null;
function ask({title, text = '', yes, no = 'Болих', mood = 'sad'}) {
  askDone?.(false);
  const exam = document.body.classList.contains('serious');
  return new Promise(res => {
    const d = document.createElement('dialog');
    d.className = 'ask' + (exam ? ' plain' : '');
    d.innerHTML = (exam ? '' : turtle(mood)) + `<h3>${esc(title)}</h3>${text ? `<p>${esc(text)}</p>` : ''}<div class="acts">` +
      `<button class="${exam ? 'ebtn' : 'btn wide'}" type="button" data-v="0">${esc(no)}</button><button class="${exam ? 'ebtn end' : 'btn ghost wide warn'}" type="button" data-v="1">${esc(yes)}</button></div>`;
    const done = v => { if (askDone !== done) return; askDone = null; d.close(); d.remove(); res(v); };
    askDone = done;
    // A click on the dark backdrop cancels; a click on the box's own padding does not.
    const outside = e => { const r = d.getBoundingClientRect(); return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom; };
    d.addEventListener('click', e => { const b = e.target.closest('button[data-v]'); if (b) done(b.dataset.v === '1'); else if (e.target === d && outside(e)) done(false); });
    d.addEventListener('cancel', e => { e.preventDefault(); done(false); });
    document.body.append(d); d.showModal(); d.querySelector('[data-v="0"]').focus();
  });
}

/* ---------- icons ---------- */
const svg = (body, vb = '0 0 24 24', cls = 'ico') => `<svg class="${cls}" viewBox="${vb}" aria-hidden="true">${body}</svg>`;
const IC = {
  sun: svg('<circle cx="12" cy="12" r="4.4" fill="currentColor"/><path d="M12 2.4v2.6M12 19v2.6M2.4 12H5M19 12h2.6M5.2 5.2l1.9 1.9M16.9 16.9l1.9 1.9M5.2 18.8l1.9-1.9M16.9 7.1l1.9-1.9" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>'),
  road: svg('<path fill="currentColor" d="M9 3h2.1l-1 18H3.6zM12.9 3H15l5.4 18h-6.5z"/><path d="M12 3.6v2.6M12 9.4v3M12 15.8v3.6" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>'),
  wheel: svg('<circle cx="12" cy="12" r="8.4" fill="none" stroke="currentColor" stroke-width="2.6"/><circle cx="12" cy="12.6" r="2.6" fill="currentColor"/><path d="M3.8 11.2c2.7-.9 5.4-1.3 8.2-1.3s5.5.4 8.2 1.3M12 15.2v5.2" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>'),
  gauge: svg('<path d="M3.6 17.4a8.4 8.4 0 1 1 16.8 0" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/><path d="M12 17.2l4-5.4" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/><circle cx="12" cy="17.2" r="1.9" fill="currentColor"/>'),
  tol: svg('<path fill="currentColor" d="M5 4.6A2.6 2.6 0 0 1 7.6 2H19v15.4H7.6A2.6 2.6 0 0 0 5 20z"/><path d="M5 19.4A2.6 2.6 0 0 1 7.6 17H19v4.6H7.6A2.6 2.6 0 0 1 5 19.4z" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M9.4 6.6h6M9.4 10h4" stroke="var(--bg)" stroke-width="1.9" stroke-linecap="round"/>'),
  star: svg('<path fill="currentColor" d="M12 2.6l2.9 5.9 6.5.9-4.7 4.6 1.1 6.5L12 17.4l-5.8 3.1 1.1-6.5-4.7-4.6 6.5-.9z"/>'),
  check: svg('<path d="M5 12.6l4.4 4.4L19.2 7.4" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>'),
  lock: svg('<rect x="5" y="10.5" width="14" height="10" rx="2.6" fill="currentColor"/><path d="M8.2 10.5V8a3.8 3.8 0 0 1 7.6 0v2.5" fill="none" stroke="currentColor" stroke-width="2.6"/>'),
  trophy: svg('<path fill="currentColor" d="M6.5 3.5h11v4.7a5.5 5.5 0 0 1-11 0z"/><path d="M6.6 5.5H3.8v1.4a3.4 3.4 0 0 0 3.4 3.4M17.4 5.5h2.8v1.4a3.4 3.4 0 0 1-3.4 3.4" fill="none" stroke="currentColor" stroke-width="2"/><path fill="currentColor" d="M10.6 13.4h2.8v3.4h-2.8zM7.5 17h9a1 1 0 0 1 1 1v2.5h-11V18a1 1 0 0 1 1-1z"/>'),
  book: svg('<path d="M3 5.6c3-1.6 6-1.4 9 .6 3-2 6-2.2 9-.6v13c-3-1.6-6-1.4-9 .6-3-2-6-2.2-9-.6z" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/><path d="M12 6.4v12.8" stroke="currentColor" stroke-width="2.2"/>'),
  flame: svg('<path fill="currentColor" d="M12.6 2.2c.6 3.6 5.4 5.4 5.4 10.6a6 6 0 0 1-12 0c0-2.3 1-4 2.4-5.2.2 1.8 1 2.9 2.2 3.3-.5-3.3.4-6.3 2-8.7z"/><path fill="#ffd35b" d="M12 20a2.8 2.8 0 0 1-2.8-2.8c0-1.9 1.9-3 2.6-5 1.3 1.6 3 2.9 3 5A2.8 2.8 0 0 1 12 20z"/>'),
  bolt: svg('<path fill="currentColor" d="M13.3 2 4.6 13.4h6.2L9.6 22l9.8-12.3h-6.6z"/>'),
  target: svg('<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2.6"/><circle cx="12" cy="12" r="4.6" fill="none" stroke="currentColor" stroke-width="2.6"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/>'),
  clock: svg('<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2.6"/><path d="M12 7v5.2l3.2 2" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>'),
  x: svg('<path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>'),
  vol: svg('<path fill="currentColor" d="M4 9.2h3.6L12.4 5v14l-4.8-4.2H4z"/><path d="M15.6 8.6a4.8 4.8 0 0 1 0 6.8M18.2 6a8.6 8.6 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>'),
  mute: svg('<path fill="currentColor" d="M4 9.2h3.6L12.4 5v14l-4.8-4.2H4z"/><path d="M15.8 9.4l5 5M20.8 9.4l-5 5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>'),
  redo: svg('<path d="M19 12a7 7 0 1 1-2-4.9" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/><path fill="currentColor" d="M20.4 3.6v6h-6z"/>'),
  card: svg('<rect x="3.5" y="6.5" width="13" height="15" rx="2.4" fill="currentColor" opacity=".45"/><rect x="7.5" y="2.5" width="13" height="15" rx="2.4" fill="currentColor"/>'),
  path: svg('<path d="M8.6 18.4 15.2 13M14.8 9.8 9.6 6.8" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" opacity=".55"/><circle cx="7" cy="19" r="3.4" fill="currentColor"/><circle cx="17" cy="11.6" r="3.4" fill="currentColor"/><circle cx="7.6" cy="5" r="3.4" fill="currentColor"/>'),
  exam: svg('<rect x="4.5" y="3.5" width="15" height="18" rx="2.4" fill="currentColor"/><rect x="8.2" y="1.8" width="7.6" height="4" rx="1.4" fill="currentColor" style="stroke:var(--bg)" stroke-width="1.4"/><path d="M8 11.4l2.4 2.4 4.8-4.8M8 17h8" stroke="#fff" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>'),
  chart: svg('<rect x="3.5" y="12" width="4.4" height="8.5" rx="1.4" fill="currentColor" opacity=".6"/><rect x="9.8" y="7" width="4.4" height="13.5" rx="1.4" fill="currentColor"/><rect x="16.1" y="3.5" width="4.4" height="17" rx="1.4" fill="currentColor" opacity=".8"/>'),
  sign: svg('<path fill="currentColor" d="M12 2.6 22 20H2z"/><path fill="#fff" d="M12 7.2 18.3 18H5.7z"/><path d="M12 10.4v3.8M12 16v.2" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>')
};

/* ---------- roadside art: the path is a road across the steppe ---------- */
const ART = {
  ger: '<svg viewBox="0 0 80 58" aria-hidden="true"><ellipse cx="40" cy="54" rx="38" ry="3.5" fill="#b8d08a"/><path d="M6 31Q40 3 74 31Z" fill="#fff" stroke="#cdbe9f" stroke-width="2"/><path d="M15 22Q40 8 65 22" fill="none" stroke="#c8102e" stroke-width="2.5"/><rect x="10" y="30" width="60" height="23" fill="#fbf8f1" stroke="#cdbe9f" stroke-width="2"/><path d="M10 37H70" stroke="#1d5fb4" stroke-width="3"/><rect x="34" y="36" width="12" height="17" fill="#e2762b" stroke="#b3561a" stroke-width="1.5"/><path d="M40 36V53" stroke="#b3561a" stroke-width="1.2"/><circle cx="40" cy="9" r="3.5" fill="#c8102e"/></svg>',
  mountains: '<svg viewBox="0 0 140 60" aria-hidden="true"><path d="M0 60L34 18L52 34L78 6L110 44L124 32L140 50V60Z" fill="#d5dee8"/><path d="M78 6L70 17L78 14L84 21L90 14Z" fill="#fff"/><path d="M34 18L28 27L34 24L41 31Z" fill="#fff"/></svg>',
  trees: '<svg viewBox="0 0 64 52" aria-hidden="true"><path d="M18 4L30 36H6Z" fill="#6fa040"/><path d="M18 14L28 42H8Z" fill="#5c8f33"/><rect x="16" y="40" width="4" height="10" fill="#8b5a2b"/><path d="M46 12L56 38H36Z" fill="#6fa040"/><path d="M46 20L54 44H38Z" fill="#5c8f33"/><rect x="44" y="42" width="4" height="8" fill="#8b5a2b"/></svg>',
  post: '<svg viewBox="0 0 30 60" aria-hidden="true"><rect x="13.5" y="22" width="3" height="36" fill="#8e97a3"/><path d="M15 2L29 26H1Z" fill="#fff" stroke="#c8102e" stroke-width="3" stroke-linejoin="round"/><path d="M15 9V18" stroke="#1f2633" stroke-width="2.6" stroke-linecap="round"/><circle cx="15" cy="21.5" r="1.6" fill="#1f2633"/></svg>',
  km: n => `<svg viewBox="0 0 24 46" aria-hidden="true"><rect x="1" y="1" width="22" height="44" rx="3" fill="#fff" stroke="#c9bfa9" stroke-width="1.4"/><path d="M1 4a3 3 0 0 1 3-3h16a3 3 0 0 1 3 3v8H1z" fill="#c8102e"/><text x="12" y="30" text-anchor="middle" font-size="11" font-weight="900" fill="#1f2633" font-family="Nunito,Arial,sans-serif">${n}</text></svg>`
};
const SCENES = [['ger', 96], ['mountains', 150], ['trees', 72], ['km', 28], ['post', 36]];
// The category test is an ovoo, the stone cairn travellers stop at.
function ovoo(st) {
  const c = st === 'lock' ? ['#b7bec8', '#9aa3ae', '#c9cfd7', '#8e97a3', '#aeb6c0', '#c3c9d1'] : ['#9aa3ad', '#7e8894', '#b5bcc5', '#8b5a2b', '#2f7dd3', '#7fb8f0'];
  return `<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M31 6h3l1 32h-5z" fill="${c[3]}"/><path d="M34 9q11 2 17 10q-9-3-17-3z" fill="${c[4]}"/><path d="M34 17q9 3 13 10q-7-4-13-4z" fill="${c[5]}"/><path d="M6 58q3-14 13-17q4-9 13-9q10 0 14 8q11 3 12 18z" fill="${c[0]}"/><ellipse cx="20" cy="50" rx="8" ry="5" fill="${c[1]}"/><ellipse cx="34" cy="46" rx="9" ry="6" fill="${c[2]}"/><ellipse cx="46" cy="52" rx="8" ry="5" fill="${c[1]}"/><ellipse cx="30" cy="38" rx="7" ry="4.5" fill="${c[1]}"/><path d="M4 58h56" stroke="${c[1]}" stroke-width="3" stroke-linecap="round"/></svg>`;
}
// A traffic light for the answer feedback: red on top for wrong, green below for right.
const light = ok => `<svg class="tl" viewBox="0 0 24 58" aria-hidden="true"><rect x="2" y="2" width="20" height="54" rx="7" fill="#2b3440"/><circle cx="12" cy="14" r="6.2" fill="${ok ? '#4a5361' : '#ff4d5e'}"/><circle cx="12" cy="29" r="6.2" fill="#4a5361"/><circle cx="12" cy="44" r="6.2" fill="${ok ? '#4cd964' : '#4a5361'}"/></svg>`;

/* ---------- Аажим, the turtle ---------- */
let uid = 0;
const TC = {skin: '#8fd14f', skinD: '#5a9e2c', skinL: '#c3ec8d', shell: '#f4a73b', shellD: '#c27719', belly: '#ffe9a6', bellyD: '#dcae52', ink: '#24323b'};
function turtle(mood = 'happy', cls = '', head = false) {
  const c = TC, ink = c.ink, n = ++uid;
  const arm = (x, y, r) => `<ellipse cx="${x}" cy="${y}" rx="12" ry="21" transform="rotate(${r} ${x} ${y})" fill="${c.skin}" stroke="${c.skinD}" stroke-width="4"/>`;
  const up = mood === 'joy' || mood === 'cheer';
  let armsBack = '', armsFront = '';
  if (up) armsBack = arm(40, 104, -40) + arm(160, 104, 40);
  else if (mood === 'wave') armsBack = arm(46, 140, 20) + arm(161, 100, 34);
  else if (mood === 'drive') armsFront = arm(66, 132, -46) + arm(134, 132, 46);
  else if (mood === 'serious') { armsBack = arm(46, 140, 20); armsFront = arm(152, 152, -14); }
  else armsBack = arm(46, 140, 20) + arm(154, 140, -20);
  // shell scutes peeking out around the belly
  let scutes = '';
  for (const a of [150, 172, 196, 344, 8, 30]) {
    const r = a * Math.PI / 180, x1 = 100 + 66 * Math.cos(r) * .74, y1 = 132 + 56 * Math.sin(r) * .74, x2 = 100 + 66 * Math.cos(r) * .99, y2 = 132 + 56 * Math.sin(r) * .99;
    scutes += `<path d="M${x1.toFixed(1)} ${y1.toFixed(1)}L${x2.toFixed(1)} ${y2.toFixed(1)}"/>`;
  }
  const look = {sad: [0, 3], think: [3, -4], drive: [0, -1]}[mood] || [0, 2];
  const eye = cx => `<ellipse cx="${cx}" cy="64" rx="14" ry="16" fill="#fff" stroke="${ink}" stroke-width="3"/><circle cx="${cx + look[0]}" cy="${66 + look[1]}" r="8.5" fill="${ink}"/><circle cx="${cx + look[0] - 3}" cy="${62 + look[1]}" r="3.2" fill="#fff"/><circle cx="${cx + look[0] + 3}" cy="${70 + look[1]}" r="1.5" fill="#fff"/>`;
  let eyes;
  if (up) eyes = `<path d="M66 68 Q80 52 94 68 M106 68 Q120 52 134 68" fill="none" stroke="${ink}" stroke-width="5" stroke-linecap="round"/>`;
  else if (mood === 'sleep') eyes = `<path d="M68 66 Q80 74 92 66 M108 66 Q120 74 132 66" fill="none" stroke="${ink}" stroke-width="4.5" stroke-linecap="round"/>`;
  else if (mood === 'serious') {
    // half-closed lids: a focused look behind the glasses
    eyes = `<clipPath id="tl${n}"><ellipse cx="80" cy="64" rx="14" ry="16"/><ellipse cx="120" cy="64" rx="14" ry="16"/></clipPath>${eye(80)}${eye(120)}<g clip-path="url(#tl${n})"><rect x="60" y="44" width="80" height="14" fill="${c.skin}"/></g><path d="M66 58 H94 M106 58 H134" stroke="${ink}" stroke-width="3.4" stroke-linecap="round"/>`;
  } else eyes = `<g class="m-eyes">${eye(80)}${eye(120)}</g>`;
  const brows = {sad: 'M66 47 L90 41 M134 47 L110 41', think: 'M68 45 Q80 39 92 44 M108 39 Q120 32 132 38'}[mood];
  const mouth = {
    joy: `<path d="M82 92 Q100 120 118 92 Z" fill="#8c2232" stroke="${ink}" stroke-width="3" stroke-linejoin="round"/><path d="M90 106 Q100 100 110 106 Q106 114 100 114 Q94 114 90 106Z" fill="#ff7d8f"/>`,
    sad: `<path d="M88 103 Q100 93 112 103" fill="none" stroke="${ink}" stroke-width="4" stroke-linecap="round"/>`,
    serious: `<path d="M90 100 H110" stroke="${ink}" stroke-width="4" stroke-linecap="round"/>`,
    think: `<path d="M92 100 Q103 103 112 96" fill="none" stroke="${ink}" stroke-width="4" stroke-linecap="round"/>`,
    sleep: `<ellipse cx="100" cy="99" rx="4.5" ry="4" fill="${ink}"/>`
  };
  mouth.cheer = mouth.joy;
  const smile = `<path d="M86 95 Q100 107 114 95" fill="none" stroke="${ink}" stroke-width="4" stroke-linecap="round"/>`;
  let extra = '', top = '';
  if (mood === 'cheer') {
    const conf = [[22, 34, 20, '#f2b300'], [172, 26, -24, '#1d5fb4'], [10, 92, 40, '#c8102e'], [186, 86, -10, '#7fb8f0'], [44, 8, -30, '#3e9b3a'], [150, 4, 16, '#e07b00'], [178, 140, 30, '#f2b300'], [16, 146, -18, '#1d5fb4']];
    top = conf.map(([x, y, r, f]) => `<rect x="${x}" y="${y}" width="11" height="6" rx="2" fill="${f}" transform="rotate(${r} ${x} ${y})"/>`).join('');
  }
  if (mood === 'sad') top = `<path d="M63 79 Q58 88 63 93 Q68 88 63 79Z" fill="#5bc0f8" stroke="#2f9bd6" stroke-width="1.2"/>`;
  if (mood === 'sleep') top = `<text x="146" y="40" font-size="20" font-weight="900" fill="#1d5fb4" font-family="Nunito,Arial">z</text><text x="160" y="22" font-size="27" font-weight="900" fill="#1d5fb4" font-family="Nunito,Arial">Z</text>`;
  if (mood === 'think') top = `<text x="148" y="40" font-size="34" font-weight="900" fill="#1d5fb4" font-family="Nunito,Arial">?</text>`;
  if (mood === 'serious') {
    top = `<g fill="rgba(200,235,255,.25)" stroke="#1d2b36" stroke-width="4"><rect x="61" y="46" width="38" height="36" rx="11"/><rect x="101" y="46" width="38" height="36" rx="11"/></g><path d="M99 60 Q100 57 101 60 M61 60 L52 55 M139 60 L148 55" stroke="#1d2b36" stroke-width="4" fill="none" stroke-linecap="round"/>` +
      `<path d="M50 40 C50 4 150 4 150 40 Z" fill="#26476b" stroke="#16304b" stroke-width="3"/><rect x="47" y="33" width="106" height="11" rx="5" fill="#16304b"/><path d="M58 43 Q100 56 142 43 L138 49 Q100 61 62 49 Z" fill="#0e2236"/><circle cx="100" cy="22" r="7" fill="#ffc800" stroke="#c99a00" stroke-width="2"/>`;
    extra = `<g transform="rotate(-8 133 150)"><rect x="112" y="122" width="42" height="54" rx="5" fill="#c98d4e" stroke="#8d5a26" stroke-width="3"/><rect x="117" y="130" width="32" height="41" rx="2" fill="#fff"/><path d="M121 140h22M121 148h22M121 156h22M121 164h14" stroke="#9aa5b1" stroke-width="2.4" stroke-linecap="round"/><rect x="124" y="117" width="18" height="9" rx="3" fill="#9aa5b1" stroke="#6b7683" stroke-width="2"/></g>`;
  }
  if (mood === 'drive') extra = `<g stroke="#37474f" fill="none"><circle cx="100" cy="150" r="29" stroke-width="9"/><path d="M100 150 L75 160 M100 150 L125 160 M100 150 V178" stroke-width="7"/></g><circle cx="100" cy="150" r="9" fill="#37474f"/><circle cx="100" cy="150" r="3.5" fill="#ffc800"/>`;
  const body = head ? '' : `<ellipse cx="100" cy="192" rx="54" ry="6" fill="#000" opacity=".1"/>` +
    `<ellipse cx="100" cy="132" rx="66" ry="56" fill="${c.shell}" stroke="${c.shellD}" stroke-width="5"/><g stroke="${c.shellD}" stroke-width="4" stroke-linecap="round">${scutes}</g>` +
    `<ellipse cx="72" cy="178" rx="18" ry="11" fill="${c.skin}" stroke="${c.skinD}" stroke-width="4"/><ellipse cx="128" cy="178" rx="18" ry="11" fill="${c.skin}" stroke="${c.skinD}" stroke-width="4"/>` +
    armsBack +
    `<ellipse cx="100" cy="140" rx="42" ry="42" fill="${c.belly}" stroke="${c.bellyD}" stroke-width="3"/><path d="M100 102 V180 M62 128 Q100 136 138 128 M60 154 Q100 162 140 154" stroke="${c.bellyD}" stroke-width="2.6" fill="none" opacity=".75"/>` +
    extra + armsFront;
  const face = `<circle cx="100" cy="70" r="48" fill="${c.skin}" stroke="${c.skinD}" stroke-width="4"/>` +
    `<circle cx="78" cy="38" r="6" fill="${c.skinL}" opacity=".85"/><circle cx="100" cy="30" r="4.5" fill="${c.skinL}" opacity=".85"/><circle cx="121" cy="40" r="5.5" fill="${c.skinL}" opacity=".85"/>` +
    `<ellipse cx="100" cy="92" rx="30" ry="17" fill="${c.skinL}"/><ellipse cx="94" cy="86" rx="2.2" ry="1.6" fill="${c.skinD}"/><ellipse cx="106" cy="86" rx="2.2" ry="1.6" fill="${c.skinD}"/>` +
    `<ellipse cx="64" cy="88" rx="9" ry="6" fill="#ff9dbb" opacity=".85"/><ellipse cx="136" cy="88" rx="9" ry="6" fill="#ff9dbb" opacity=".85"/>` +
    eyes + (brows ? `<path d="${brows}" fill="none" stroke="${ink}" stroke-width="4.5" stroke-linecap="round"/>` : '') + (mouth[mood] || smile);
  return `<svg class="mascot ${cls}" viewBox="${head ? '46 12 108 108' : '0 0 200 200'}" role="img" aria-label="Аажим яст мэлхий">${body}${face}${top}</svg>`;
}

/* ---------- sounds ---------- */
let AC = null;
function sfx(kind) {
  if (!prefs.sound) return;
  try {
    AC ||= new (window.AudioContext || window.webkitAudioContext)();
    if (AC.state === 'suspended') AC.resume();
    const seq = {ok: [[880, 0, .1], [1318.5, .09, .18]], no: [[233, 0, .16], [185, .14, .24]], done: [[523.3, 0, .12], [659.3, .11, .12], [784, .22, .12], [1046.5, .33, .32]]}[kind];
    const t0 = AC.currentTime + .01;
    for (const [f, at, dur] of seq) {
      const o = AC.createOscillator(), g = AC.createGain();
      o.type = kind === 'no' ? 'triangle' : 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(.0001, t0 + at); g.gain.exponentialRampToValueAtTime(.2, t0 + at + .015); g.gain.exponentialRampToValueAtTime(.0001, t0 + at + dur);
      o.connect(g).connect(AC.destination); o.start(t0 + at); o.stop(t0 + at + dur + .03);
    }
  } catch {}
}

/* ---------- progress ---------- */
function record(id, ok) { const s = stats[id] || [0, 0, 0]; s[0]++; if (ok) s[1]++; s[2] = ok ? 1 : 0; stats[id] = s; seen[id] = meta.tick; }
function saveAll() { save(K.stats, stats); save(K.seen, seen); save(K.meta, meta); save(K.prog, prog); }
const mastered = id => stats[id]?.[2] === 1;
const wrongs = id => stats[id] ? stats[id][0] - stats[id][1] : 0;
const lastWrong = () => ALL.filter(id => stats[id]?.[2] === 0);
function addXP(n) {
  meta.xp += n; const d = dayKey(); meta.days[d] = (meta.days[d] || 0) + n;
  const keys = Object.keys(meta.days).sort(); while (keys.length > 60) delete meta.days[keys.shift()];
}
function touchStreak() { const d = dayKey(); if (meta.last === d) return; meta.streak = meta.last === dayBefore() ? meta.streak + 1 : 1; meta.last = d; }
const streakNow = () => (meta.last === dayKey() || meta.last === dayBefore()) ? meta.streak : 0;
const todayXP = () => meta.days[dayKey()] || 0;
const uprog = i => prog.u[i] || (prog.u[i] = {l: 0, t: 0});
function ust(i) {
  const u = UNITS[i], p = prog.u[i] || {l: 0, t: 0};
  const done = !!p.t, lessons = done ? u.nodes : Math.min(p.l || 0, u.nodes);
  const open = i === 0 || done || lessons > 0 || !!prog.u[i - 1]?.t;
  const m = u.ids.filter(mastered).length;
  return {u, done, lessons, open, m, mp: pct(m, u.ids.length)};
}
function currentUnit() { for (let i = 0; i < UNITS.length; i++) { const s = ust(i); if (s.open && !s.done) return i; } return -1; }
function overall() { let done = 0, m = 0; UNITS.forEach((u, i) => { const s = ust(i); if (s.done) done++; m += s.m; }); return {done, m, total: ALL.length}; }
function unitAcc(u) { let a = 0, b = 0; for (const id of u.ids) if (stats[id]) { a += stats[id][1]; b += stats[id][0]; } return b ? pct(a, b) : null; }

/* A lesson takes up to `review` questions that were answered wrong last time, fills the rest with questions
   never seen, then with the ones seen longest ago. So the same set does not keep coming back, and mistakes return. */
function pickFor(pool, n, review = 3) {
  const rnd = new Map(pool.map(id => [id, Math.random()]));
  const older = (a, b) => (seen[a] || 0) - (seen[b] || 0) || rnd.get(a) - rnd.get(b);
  const back = pool.filter(id => stats[id]?.[2] === 0).sort(older).slice(0, review), took = new Set(back);
  const fresh = pool.filter(id => !stats[id]).sort(older);
  const rest = pool.filter(id => stats[id] && !took.has(id)).sort((a, b) => mastered(a) - mastered(b) || older(a, b));
  return shuffle([...back, ...fresh, ...rest].slice(0, n));
}
/* Exams deal from a shuffled deck that is saved between visits: no question comes back until the whole pool has been dealt. */
function drawDeck(name, pool, n) {
  const decks = load(K.deck, {}), inPool = new Set(pool);
  let d = (decks[name] || []).filter(id => inPool.has(id));
  if (d.length < n) { const have = new Set(d); d = d.concat(shuffle(pool.filter(id => !have.has(id)))); }
  decks[name] = d.slice(n); save(K.deck, decks);
  return d.slice(0, n);
}
// Questions of an exam that was left unanswered go back to the front of their deck.
function undeal(name, ids) {
  if (!ids.length) return;
  const decks = load(K.deck, {}), back = new Set(ids);
  decks[name] = ids.concat((decks[name] || []).filter(id => !back.has(id))); save(K.deck, decks);
}
/* Every real card follows one plan: question 1 is about terms and vehicle classes, 3 to 5 about signs, 6 markings,
   7 traffic lights, and so on to first aid at 20. A practice exam takes its k-th question from all cards' k-th questions. */
const BY_POS = Array.from({length: EXAM_N}, (_, k) => REAL_IDS.filter(id => Q.get(id).n === k + 1));
const deckOf = id => { const q = Q.get(id); return q.real ? 'real' + q.n : 'text'; };

/* ---------- sessions ---------- */
const optCount = q => q.real ? Math.max(q.k || 5, q.a + 1) : q.o.length;
const permFor = q => q.real ? [...Array(optCount(q)).keys()] : shuffle(q.o.map((_, i) => i));
function persist() { save(K.sess, S && !S.done ? S : null); }
const answeredAny = s => s.type === 'exam' ? s.ans.some(a => a != null) : Object.keys(s.first).length > 0;
/* Ends the open session without results. A real exam's unanswered questions return to the deck. */
function dropSession() {
  if (S && !S.done && S.type === 'exam' && S.mode === 'exam') {
    const left = S.ids.filter((id, k) => S.ans[k] == null), by = {};
    for (const id of left) (by[deckOf(id)] ||= []).push(id);
    for (const [name, ids] of Object.entries(by)) undeal(name, ids);
  }
  clearInterval(timer); S = null; persist();
}
/* Starting something new while a lesson or exam is half done asks first. */
async function canStart() {
  if (!S || S.done) return true;
  if (answeredAny(S)) {
    const exam = S.type === 'exam';
    if (!await ask({title: `Дуусаагүй ${exam ? 'шалгалт' : 'хичээл'} байна`, text: `«${S.title}» дуусаагүй байна. Шинийг эхлүүлбэл ${exam ? 'энэ шалгалтын хариултууд' : 'энэ хичээлийн явц'} устна.`, yes: 'Шинийг эхлүүлэх', no: 'Болих', mood: 'think'})) return false;
  }
  dropSession();
  return true;
}
function begin(s) {
  meta.tick++; save(K.meta, meta);
  const ov = overall();
  S = Object.assign({start: Date.now(), done: false, pre: {ovDone: ov.done, ovM: ov.m}}, s);
  if (S.unit != null) {
    const u = ust(S.unit), nx = UNITS[S.unit + 1] ? ust(S.unit + 1) : null;
    Object.assign(S.pre, {lessons: u.lessons, mp: u.mp, done: u.done, open: u.open, nextOpen: nx ? nx.open : true});
  }
  S.perm = Object.fromEntries(S.ids.map(id => [id, permFor(Q.get(id))]));
  persist();
}
function startLearn(o) {
  if (!o.ids.length) return toast('Энэ хэсэгт асуулт алга.');
  begin({type: 'learn', retry: true, ...o, queue: o.ids.slice(), pos: 0, first: {}, chosen: {}, okIds: [], sel: null, checked: false, combo: 0, best: 0});
  go('learn');
}
function startExam(o) {
  begin({type: 'exam', ...o, ans: o.ids.map(() => null), idx: 0});
  go('test');
}
function startNode(i, n) {
  const u = UNITS[i], test = n >= u.nodes;
  const ids = pickFor(u.ids, Math.min(test ? TEST_N : LESSON_N, u.ids.length));
  startLearn({mode: test ? 'test' : 'lesson', title: u.s, unit: i, node: n, test, retry: !test, ids});
}
const startPractice = (title, ids, o = {}) => startLearn({mode: 'practice', title, ids, retry: false, ...o});
function startCard(c) {
  const ids = shuffle(REAL_IDS.filter(id => Q.get(id).c === c));
  if (prefs.cardExam) startExam({mode: 'card', ref: c, title: `Карт ${c}`, ids, limit: EXAM_MIN * 60000});
  else startPractice(`Карт ${c}`, ids, {mode: 'card', ref: c});
}
function startTicket(t) {
  const ids = shuffle(D.tickets[t - 1]);
  if (prefs.cardExam) startExam({mode: 'ticket', ref: t, title: `Билет ${t}`, ids, limit: EXAM_MIN * 60000});
  else startPractice(`Билет ${t}`, ids, {mode: 'ticket', ref: t});
}
const startRealExam = () => startExam({mode: 'exam', src: 'real', title: 'Ерөнхий мэдлэгийн тест', limit: EXAM_MIN * 60000,
  ids: BY_POS.map((pool, k) => drawDeck('real' + (k + 1), pool.length ? pool : REAL_IDS, 1)[0])});
const startTextExam = () => startExam({mode: 'exam', src: 'text', title: 'Дүрмийн асуултын тест', ids: drawDeck('text', TEXT_IDS, EXAM_N), limit: EXAM_MIN * 60000});
const mostMissed = () => ALL.filter(id => wrongs(id) > 0).sort((a, b) => wrongs(b) - wrongs(a) || wrongs(b) / stats[b][0] - wrongs(a) / stats[a][0] || (seen[b] || 0) - (seen[a] || 0));

function lSelect(oi) { if (!S || S.type !== 'learn' || S.checked) return; S.sel = oi; persist(); paintLearn(); }
function lCheck(skip) {
  if (!S || S.type !== 'learn' || S.checked || (S.sel == null && !skip)) return;
  const id = S.queue[S.pos], q = Q.get(id), ok = !skip && S.sel === q.a;
  if (skip) S.sel = null;
  S.checked = true; S.lastOk = ok;
  if (!(id in S.first)) { S.first[id] = ok ? 1 : 0; S.chosen[id] = S.sel; record(id, ok); }
  if (ok || !S.retry) { if (!S.okIds.includes(id)) S.okIds.push(id); }
  if (!ok && S.retry) S.queue.push(id);
  S.combo = ok ? S.combo + 1 : 0; S.best = Math.max(S.best, S.combo);
  saveAll(); persist(); sfx(ok ? 'ok' : 'no'); paintLearn();
}
function lNext() {
  if (!S || S.type !== 'learn' || !S.checked) return;
  S.pos++; S.sel = null; S.checked = false;
  if (S.pos >= S.queue.length) return finishLearn();
  persist(); renderLearn();
}
function finishLearn() {
  const n = S.ids.length, score = S.ids.filter(id => S.first[id] === 1).length;
  S.done = true; S.end = Date.now(); S.score = score;
  let xp = Math.max(1, score);
  if (S.unit != null) {
    const u = UNITS[S.unit], p = uprog(S.unit);
    if (S.mode === 'lesson') { if (S.node >= (p.l || 0)) p.l = Math.min(u.nodes, S.node + 1); xp = 10 + (score === n ? 5 : 0); }
    else {
      S.passed = score >= Math.ceil(TEST_PASS * n);
      if (S.passed) { p.t = 1; p.l = u.nodes; xp = 20; } else xp = 5;
    }
  } else if (S.mode === 'card' || S.mode === 'ticket') {
    const best = S.mode === 'card' ? cbest : tbest;
    best[S.ref] = Math.max(best[S.ref] ?? 0, score); save(S.mode === 'card' ? K.cards : K.tickets, best);
  }
  S.xp = xp; addXP(xp); touchStreak(); saveAll(); persist();
  sfx(S.mode === 'test' && !S.passed ? 'no' : 'done');
  go('done');
}
/* quiet: the exam ran out of time while the page was closed; score it without sound or moving to the result. */
function finishExam(quiet) {
  if (!S || S.type !== 'exam' || S.done) return;
  clearInterval(timer);
  const answered = answeredAny(S);
  // An exam finished with nothing answered is not an attempt: no result, no XP, and its questions go back to the deck.
  if (!answered && (S.mode === 'exam' || quiet)) { dropSession(); if (!quiet) { toast('Хариулт алга тул шалгалт тооцогдсонгүй.'); go('exam'); } return; }
  S.done = true; S.end = Date.now();
  let score = 0;
  // A question left blank counts as wrong for the exam, but goes into the statistics only if it was answered.
  S.ids.forEach((id, k) => { const ok = S.ans[k] === Q.get(id).a; if (ok) score++; if (S.ans[k] != null) record(id, ok); });
  S.score = score; S.passed = S.ids.length - score <= PASS_WRONG;
  if (S.mode === 'exam') { exams.unshift({d: stamp(), s: score, n: S.ids.length, sec: Math.round((Math.min(S.end - S.start, S.limit || Infinity)) / 1000), r: S.src === 'real' ? 1 : 0}); exams = exams.slice(0, 50); save(K.exams, exams); }
  if (S.mode === 'card') { cbest[S.ref] = Math.max(cbest[S.ref] ?? 0, score); save(K.cards, cbest); }
  if (S.mode === 'ticket') { tbest[S.ref] = Math.max(tbest[S.ref] ?? 0, score); save(K.tickets, tbest); }
  S.xp = answered ? 15 + (S.passed ? 10 : 0) : 0;
  if (S.xp) { addXP(S.xp); touchStreak(); }
  saveAll(); persist();
  if (quiet) return;
  sfx(S.passed ? 'done' : 'no');
  go('done');
}

/* ---------- shared pieces ---------- */
function cropHTML(q, lazy) {
  const bw = q.b[2] - q.b[0], bh = q.b[3] - q.b[1];
  return `<div class="crop loading" style="aspect-ratio:${bw}/${bh}"><img src="${esc(q.img)}" alt="Карт ${q.c}, ${q.n}-р асуулт"${lazy ? ' loading="lazy"' : ''} style="width:${(100 * q.w / bw).toFixed(3)}%;left:${(-100 * q.b[0] / bw).toFixed(3)}%;top:${(-100 * q.b[1] / bh).toFixed(3)}%"></div>`;
}
function reviewItem(id, chosen, show) {
  const q = Q.get(id), ok = chosen === q.a, bad = show && !ok, unit = `<span class="tag info">${esc(UNITS[q.u].s)}</span>`;
  if (q.real) {
    const your = show ? (chosen == null ? '<p class="no">Хариулаагүй</p>' : ok ? '<p class="ok">Таны хариулт зөв</p>' : `<p class="no">Таны хариулт: ${chosen + 1}</p>`) : '';
    return `<article class="${bad ? 'bad' : ''}"><h4>Карт ${q.c}, ${q.n}-р асуулт ${unit}</h4>${cropHTML(q, true)}${your}<p class="ok">Зөв хариулт: ${q.a + 1}${q.fx ? ' <span class="small">(эх сурвалжийн түлхүүрт алдаатай байсныг дүрмээр зассан)</span>' : ''}</p>${q.e ? `<p class="ex">${esc(q.e)} (${esc(refText(q.r))})</p>` : ''}${q.tm ? `<div class="tchips">${chipsHTML(q, true)}</div>` : ''}</article>`;
  }
  const your = show ? (chosen == null ? '<p class="no">Хариулаагүй</p>' : ok ? '' : `<p class="no">Таны хариулт: ${esc(q.o[chosen])}</p>`) : '';
  return `<article class="${bad ? 'bad' : ''}">${q.s ? `<img class="sg" src="signs/${esc(q.s)}" alt="" loading="lazy">` : ''}<h4>${esc(q.q)}</h4>${your}<p class="ok">Зөв хариулт: ${esc(q.o[q.a])}</p><p class="ex">${esc(q.e)} (${esc(refText(q.r))})</p>${q.tm ? `<div class="tchips">${chipsHTML(q, true)}</div>` : ''}</article>`;
}
const ring = (p, color = 'var(--green)') => `<svg class="ring" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="26" fill="none" style="stroke:var(--lock)" stroke-width="9"/>${p > 0 ? `<circle cx="32" cy="32" r="26" fill="none" style="stroke:${color}" stroke-width="9" stroke-linecap="round" stroke-dasharray="${(p / 100 * 163.36).toFixed(1)} 163.36" transform="rotate(-90 32 32)"/>` : ''}<text x="32" y="37" text-anchor="middle" font-size="15" font-weight="900" fill="currentColor">${p}%</text></svg>`;
const roadBar = (p, inner = '') => `<div class="rbar" role="progressbar" aria-label="Явц" aria-valuenow="${p}"><i${inner ? ' id="lbar"' : ''} style="width:${p}%"></i><span class="rmark"${inner ? ' id="lmark"' : ''} style="left:${p}%">${turtle('happy', '', true)}</span></div>`;
// The question text with its hard words as buttons that open the glossary sheet.
function stemHTML(q, linked) {
  if (!linked || !q.tw) return esc(q.q);
  let h = '', at = 0;
  for (const [a, b, k] of q.tw) { h += esc(q.q.slice(at, a)) + `<button class="term" type="button" data-act="term" data-id="${esc(TERMS[k].id)}">${esc(q.q.slice(a, b))}</button>`; at = b; }
  return h + esc(q.q.slice(at));
}
const chipsHTML = (q, show) => show && q.tm?.length ? `<span>Үгийн тайлбар:</span>${q.tm.map(k => `<button class="tchip" type="button" data-act="term" data-id="${esc(TERMS[k].id)}"><img src="terms/${esc(TERMS[k].id)}.svg" alt="">${esc(TERMS[k].n)}</button>`).join('')}` : '';
function openTerm(id) {
  const t = TERM.get(id);
  if (!t) return;
  $$('dialog.tsheet').forEach(d => d.close());
  const n = (TERM_Q.get(id) || []).length, inLesson = document.body.classList.contains('focus');
  const dlg = document.createElement('dialog');
  dlg.className = 'tsheet';
  dlg.setAttribute('aria-label', t.n);
  dlg.innerHTML = `<div class="in"><div class="pic"><img src="terms/${esc(t.id)}.svg" alt="${esc(t.n)}"></div><span class="tag info">${esc(D.termGroups[t.g])}</span><h3>${esc(t.n)}</h3><p>${esc(t.d)}</p>${n ? `<p class="small">${n} асуултад гардаг.</p>` : ''}
    <div class="acts">${!inLesson && n ? `<button class="btn" type="button" data-act="tpractice" data-id="${esc(t.id)}">Энэ үгтэй асуултууд (${Math.min(n, LESSON_N * 2)})</button>` : ''}<button class="btn white" type="button" data-act="tclose">Ойлголоо</button></div></div>`;
  dlg.addEventListener('close', () => dlg.remove());
  dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
  document.body.append(dlg);
  dlg.showModal();
}
const qPreview = q => q.real ? `Карт ${q.c}, ${q.n}-р асуулт · ${UNITS[q.u].s}` : q.q;

/* ---------- chrome: sidebar, top bar, right rail ---------- */
const NAV = [['path', 'Зам', IC.road, 'var(--blue)'], ['exam', 'Шалгалт', IC.exam, 'var(--ink)'], ['cards', 'Карт', IC.card, 'var(--red)'], ['signs', 'Тэмдэг', IC.sign, 'var(--orange)'], ['tol', 'Толь', IC.tol, 'var(--yellow-d)'], ['status', 'Статус', IC.chart, 'var(--green)']];
function pills() {
  const st = streakNow(), lit = meta.last === dayKey();
  return `<div class="stats"><a class="pill sun ${lit ? 'lit' : ''}" href="#status" title="Дараалсан өдөр">${IC.sun}${st}</a><a class="pill km" href="#status" title="Нийт явсан зам">${IC.road}${meta.xp} км</a><a class="pill goal" href="#status" title="Өнөөдрийн зорилго, км">${IC.target}${Math.min(todayXP(), GOAL)}/${GOAL}</a></div>`;
}
function chrome(r) {
  const links = NAV.map(([k, n, ic, col]) => `<a href="#${k}" ${k === r ? 'aria-current="page"' : ''}><span style="color:${col};display:contents">${ic}</span>${n}</a>`).join('');
  $('#side').innerHTML = `<a class="brand" href="#path"><span class="bico">${turtle('happy', '', true)}</span><span>Жолооны шалгалт<small>Аажимтай хамт</small></span></a><nav class="nav" aria-label="Цэс">${links}</nav><p class="foot">Таны явц энэ хөтөч дээр хадгалагдана.</p>`;
  $('#mtop').innerHTML = `<a class="brand" href="#path"><span class="bico">${turtle('happy', '', true)}</span><span>Жолооны шалгалт</span></a>${pills()}`;
  $('#bnav').innerHTML = links;
  const top3 = mostMissed().slice(0, 3);
  $('#rail').innerHTML = pills() +
    `<div class="box"><h3>Өдрийн зорилго</h3><div class="goalrow"><span style="color:var(--blue)">${IC.road.replace('class="ico"', 'class="ico" style="width:42px;height:42px"')}</span><div><div class="small" style="margin-bottom:6px">${Math.min(todayXP(), GOAL)} / ${GOAL} км</div><div class="bar" style="--b:var(--orange)"><i style="width:${pct(Math.min(todayXP(), GOAL), GOAL)}%"></i></div></div></div></div>` +
    `<div class="box"><h3>Их алддаг асуултууд <a href="#status">Бүгд</a></h3>${top3.length ? `<ul class="minilist">${top3.map(id => `<li><b>×${wrongs(id)}</b><span>${esc(qPreview(Q.get(id)))}</span></li>`).join('')}</ul><button class="btn red wide sm" style="margin-top:14px" data-act="drillmiss">Их алддагаа давтах</button>` : '<p class="small">Одоогоор алдаа алга. Хичээл хийх тусам энд таны хамгийн их алддаг асуултууд гарч ирнэ.</p>'}</div>` +
    `<div class="box" style="display:flex;gap:14px;align-items:center">${turtle('serious').replace('class="mascot ', 'style="width:84px;height:84px;flex:none" class="mascot ')}<div><h3 style="margin-bottom:6px">Шалгалтын горим</h3><p class="small" style="margin-bottom:12px">20 асуулт, 20 минут, жинхэнэ шалгалт шиг.</p><a class="btn sm blue" href="#exam">Шалгалт өгөх</a></div></div>`;
}

/* ---------- learning path ---------- */
const OFF = [0, 46, 68, 46, 0, -46, -68, -46];
const nodeName = (u, n) => n >= u.nodes ? 'Ангиллын тест' : `${n + 1}-р хичээл`;
const NODE = 70, NGAP = 24, NTOP = 28, NTIP = 44;
const nodeY = (n, tip) => NTOP + NODE / 2 + n * (NODE + NGAP) + (tip >= 0 && n >= tip ? NTIP : 0);
function roadSVG(count, tip) {
  let d = 'M0 0', px = 0, py = 0;
  for (let n = 0; n < count; n++) { const x = OFF[n % OFF.length], y = nodeY(n, tip), m = (py + y) / 2; d += `C${px} ${m} ${x} ${m} ${x} ${y}`; px = x; py = y; }
  const h = py + NODE / 2 + 44;
  d += `L${px} ${h}`;
  return `<svg class="road" viewBox="-130 0 260 ${h}" width="260" height="${h}" aria-hidden="true"><path class="r1" d="${d}"/><path class="r2" d="${d}"/><path class="r3" d="${d}"/></svg>`;
}
function unitHTML(i, isCur) {
  const s = ust(i), u = s.u, count = u.nodes + 1;
  let nodes = '', tip = -1;
  for (let n = 0; n < count; n++) {
    const test = n === u.nodes;
    let st = 'lock';
    if (s.done) st = 'done';
    else if (s.open) st = n < s.lessons ? 'done' : n === s.lessons ? 'cur' : 'lock';
    const icon = test ? ovoo(st) : st === 'done' ? IC.check : st === 'lock' ? IC.lock : IC.wheel;
    const tipped = isCur && st === 'cur';
    if (tipped) tip = n;
    nodes += `<li class="node ${st}${test ? ' test' : ''}${tipped ? ' tipped' : ''}" style="--x:${OFF[n % OFF.length]}px">${tipped ? `<span class="tip">${test ? 'Тест' : 'Эхлэх'}</span>` : ''}<button type="button" data-act="node" data-u="${i}" data-n="${n}" aria-label="${esc(u.s + ': ' + nodeName(u, n))}">${icon}</button></li>`;
  }
  // The sign or the turtle stands on the left while the road bends right (nodes 1 to 3).
  const top = u.nodes >= 3 ? 236 : 150;
  const deco = isCur ? `<div class="buddy" style="--t:${top}px"><div class="say">${esc(buddyLine())}</div>${turtle(s.lessons ? 'wave' : 'happy', 'bob')}</div>`
    : `<div class="deco" style="--t:${top}px"><img src="signs/${DECO[i % DECO.length]}.webp" alt="" loading="lazy"><i></i></div>`;
  // Something of the steppe stands on the right while the road bends left (nodes 5 to 7).
  const [k, w] = SCENES[i % SCENES.length];
  const scene = count >= 7 ? `<div class="scene ${k}" style="--t:${nodeY(5, tip) - 34}px;--w:${w}px">${typeof ART[k] === 'function' ? ART[k](i + 1) : ART[k]}</div>` : '';
  const col = s.done ? 'var(--green);--ucd:var(--green-d)' : 'var(--blue);--ucd:var(--blue-d)';
  return `<section class="unit ${s.open ? '' : 'locked'}${s.done ? ' done' : ''}" id="u${i}" style="--uc:${col}">
    <header class="uhead"><span class="unum">${i + 1}</span><div><small>${s.done ? 'Ангилал · дууссан' : 'Ангилал'}</small><h2>${esc(u.n)}</h2><p>${u.ids.length} асуулт · ${s.lessons}/${u.nodes} хичээл</p></div><a class="guide" href="#guide-${i}">${IC.book}<span>Гарын авлага</span></a></header>
    <div class="uprog"><div class="bar thin" style="--b:var(--uc)"><i style="width:${s.mp}%"></i></div><span>${s.mp}% эзэмшсэн</span></div>
    <div class="track">${roadSVG(count, tip)}<ol class="nodes">${nodes}</ol></div>${deco}${scene}</section>`;
}
function buddyLine() {
  const st = streakNow();
  if (!meta.xp) return 'Сайн уу! Би Аажим. Нэгдүгээр хичээлээс эхэлье!';
  if (meta.last !== dayKey()) return st ? `${st} өдөр дараалан суралцлаа! Өнөөдөр ч бас нэг хичээл хийх үү?` : 'Өнөөдөр нэг хичээл хийх үү?';
  if (todayXP() >= GOAL) return 'Өнөөдрийн зорилго биеллээ! Гайхалтай.';
  return any(['Аажмаар ч гэсэн тасралтгүй!', 'Яарвал даарна, сайн уншаарай.', 'Дараагийн хичээл чинь хүлээж байна.']);
}
function viewPath() {
  const cu = currentUnit(), ov = overall(), p = pctf(ov.m, ov.total);
  let h = `<div class="overall"><div class="ohead"><h2>Үнэмлэх хүртэлх зам</h2><span>${ov.done} / ${UNITS.length} ангилал</span></div>${roadBar(p)}<div class="olab"><span>Эхлэл</span><span>${ov.m} / ${ov.total} асуулт эзэмшсэн</span><span>Үнэмлэх</span></div></div>`;
  h += UNITS.map((u, i) => unitHTML(i, i === cu)).join('');
  h += `<div class="pathend">${turtle(ov.done === UNITS.length ? 'cheer' : 'drive', 'bob')}<p>Бүх ангиллаа дуусгаад жинхэнэ шалгалт шиг <a href="#exam">шалгалт өгөөрэй</a>.</p></div>`;
  return h;
}
function popHTML(i, n) {
  const s = ust(i), u = s.u, test = n >= u.nodes;
  const sz = Math.min(test ? TEST_N : LESSON_N, u.ids.length), need = Math.ceil(TEST_PASS * sz);
  let h = `<h4>${esc(u.s)} · ${nodeName(u, n)}</h4>`;
  if (!s.open) return h + `<p>Өмнөх ангиллаа дуусгавал нээгдэнэ. Мэддэг бол тест өгч шууд нээж болно: ${sz} асуултаас дор хаяж ${need} зөв.</p><button class="btn" type="button" data-act="start" data-u="${i}" data-n="${u.nodes}">Тест өгч нээх</button>`;
  if (test) {
    if (s.done) return h + `<p>Ангилал дууссан. Дахин тест өгч мэдлэгээ шалгаж болно.</p><button class="btn" type="button" data-act="start" data-u="${i}" data-n="${n}">Дахин тест өгөх +20 км</button>`;
    if (s.lessons >= u.nodes) return h + `<p>${sz} асуултаас дор хаяж ${need} зөв хариулбал ангилал дуусч, дараагийнх нээгдэнэ.</p><button class="btn" type="button" data-act="start" data-u="${i}" data-n="${n}">Тест эхлэх +20 км</button>`;
    return h + `<p>Хичээлүүдээ дуусгах эсвэл одоо тест өгч алгасаж болно: ${sz} асуултаас дор хаяж ${need} зөв.</p><button class="btn" type="button" data-act="start" data-u="${i}" data-n="${n}">Тестээр алгасах</button>`;
  }
  if (n < s.lessons) return h + `<p>Энэ хичээл дууссан. Дахин хийхэд урьд нь алдсан болон удаан үзээгүй асуултууд гарна.</p><button class="btn" type="button" data-act="start" data-u="${i}" data-n="${n}">Давтах +10 км</button>`;
  if (n === s.lessons) return h + `<p>${sz} асуулт. Алдсан асуулт төгсгөлд дахин гарна.</p><button class="btn" type="button" data-act="start" data-u="${i}" data-n="${n}">Эхлэх +10 км</button>`;
  return h + `<p>Өмнөх хичээлээ дуусгавал нээгдэнэ.</p><button class="btn" type="button" data-act="start" data-u="${i}" data-n="${u.nodes}">Тестээр алгасах</button>`;
}
function closePop() { $$('.pop').forEach(p => p.remove()); }

/* ---------- other pages ---------- */
function viewGuide(i) {
  const u = UNITS[i];
  if (!u) return viewPath();
  const text = u.ids.filter(id => !Q.get(id).real), real = u.ids.filter(id => Q.get(id).real);
  const desc = /[.?!]$/.test(u.d) ? u.d : u.d + '.';
  return `<div class="page"><a class="btn white sm" href="#u${i}">← Зам</a>
    <h1 style="margin-top:18px">${esc(u.n)}</h1><p class="lead">${i + 1}-р ангилал. ${esc(desc)} ${text.length} дүрмийн асуулт, ${real.length} жинхэнэ шалгалтын асуулт.</p>
    <button class="btn" type="button" data-act="gpractice" data-u="${i}" style="margin-bottom:8px">10 асуултаар дадлага хийх</button>
    ${text.length ? `<h2 class="sg3">Дүрмийн асуултууд</h2><div class="rv">${text.map(id => reviewItem(id)).join('')}</div>` : ''}
    ${real.length ? `<h2 class="sg3">Жинхэнэ шалгалтын асуултууд</h2><div class="rv">${real.map(id => reviewItem(id)).join('')}</div><p class="credit">Зураг болон хариултын түлхүүр: <a href="${esc(D.realSource)}" target="_blank" rel="noopener">Билгүүн Тулга авто сургууль</a>.</p>` : ''}</div>`;
}
function viewExam() {
  const passed = exams.filter(e => e.n - e.s <= PASS_WRONG).length;
  const last = exams.slice(0, 10);
  return `<div class="page"><h1>Шалгалт</h1><p class="lead">Жинхэнэ онолын шалгалт шиг: хариу нь зөвхөн төгсгөлд гарна.</p>
    <div class="examcard"><header><b>Жолоодох эрхийн онолын шалгалт</b></header>
      <div class="ebody">${turtle('serious')}<ul><li>20 асуулт, 20 минут</li><li>18 ба түүнээс дээш зөв бол тэнцэнэ (90%)</li><li>Хугацаа дуусахаас өмнө хариултаа өөрчилж болно</li><li>Жинхэнэ асуултын шалгалт картын бүтцийг дагана: 1-р асуулт нэр томьёо, 3–5 нь тэмдэг гэх мэт</li><li>Нэг асуулт дахин гарахгүй: бүх асуулт дуустал шинэ асуулт ирнэ</li></ul></div>
      <div class="eact"><button class="ebtn" type="button" data-act="realexam">Шалгалт эхлүүлэх (жинхэнэ асуулт)</button><button class="ebtn alt" type="button" data-act="textexam">Дүрмийн асуултаар</button></div></div>
    <div class="sec"><h2>Сүүлийн шалгалтууд</h2><span class="small">${exams.length ? `${passed} / ${exams.length} тэнцсэн` : ''}</span></div>
    ${last.length ? `<ul class="hist">${last.map(e => { const ok = e.n - e.s <= PASS_WRONG; return `<li><span>${esc(e.d)}<br><span class="small">${e.r ? 'Жинхэнэ асуулт' : 'Дүрмийн асуулт'} · ${fmtTime(e.sec * 1000)}</span></span><b>${e.s} / ${e.n}</b><span class="tag ${ok ? 'ok' : 'bad'}">${ok ? 'Тэнцсэн' : 'Тэнцээгүй'}</span></li>`; }).join('')}</ul>` : '<p class="muted">Одоогоор шалгалт өгөөгүй байна.</p>'}
    <p class="credit">Журам: «Тээврийн хэрэгсэл жолоодох эрхийн шалгалт авах журам», 4.3 ба 6.1-р заалт. Жинхэнэ асуултын зураг: <a href="${esc(D.realSource)}" target="_blank" rel="noopener">Билгүүн Тулга авто сургууль</a>.</p></div>`;
}
function viewCards() {
  const tab = prefs.cardTab === 'text' ? 'text' : 'real';
  const list = tab === 'real'
    ? CARDS.map(c => { const n = REAL_IDS.filter(id => Q.get(id).c === c).length, b = cbest[c]; return [c, n, b, 'card', `Карт ${c}`]; })
    : D.tickets.map((t, i) => [i + 1, t.length, tbest[i + 1], 'ticket', `Билет ${i + 1}`]);
  return `<div class="page"><h1>Карт</h1><p class="lead">Карт бүрийн 20 асуулт <b>холилдож</b> гарна. Шилдэг оноо тань хадгалагдана.</p>
    <div class="seg" role="group"><button type="button" data-act="ctab" data-t="real" aria-pressed="${tab === 'real'}">Жинхэнэ карт (40)</button><button type="button" data-act="ctab" data-t="text" aria-pressed="${tab === 'text'}">Дүрмийн билет (40)</button></div>
    <label class="check"><input type="checkbox" data-act="cexam" ${prefs.cardExam ? 'checked' : ''}> Шалгалт маягаар: 20 минут, хариу төгсгөлд</label>
    <div class="grid">${list.map(([k, n, b, kind, name]) => `<button class="tile ${b == null ? '' : n - b <= PASS_WRONG ? 'ok' : 'mid'}" type="button" data-act="${kind}" data-k="${k}" aria-label="${name}${b == null ? '' : ', шилдэг ' + b + '/' + n}"><b>${pad2(k)}</b><small>${b == null ? (kind === 'card' ? 'Карт' : 'Билет') : b + '/' + n}</small></button>`).join('')}</div>
    ${tab === 'real' ? `<p class="credit">Жинхэнэ шалгалтын 40 картын зураг, хариултын түлхүүрийг <a href="${esc(D.realSource)}" target="_blank" rel="noopener">Билгүүн Тулга авто сургуулийн сайтаас</a> шууд харуулж байна (интернэт шаардлагатай). Картууд 2019 оных тул цөөн хэдэн хариулт дүрмийн сүүлийн өөрчлөлтөөс зөрж болно.</p>` : '<p class="credit">Дүрмийн билетүүдийг Замын хөдөлгөөний дүрэм болон MNS 4597:2014 стандартаас зохиосон.</p>'}</div>`;
}
function viewStatus() {
  const ids = ALL.filter(id => stats[id]);
  const tot = ids.reduce((a, id) => a + stats[id][0], 0), cor = ids.reduce((a, id) => a + stats[id][1], 0);
  const passed = exams.filter(e => e.n - e.s <= PASS_WRONG).length, ov = overall(), miss = mostMissed(), top = miss.slice(0, 15);
  const lw = lastWrong().length;
  const order = UNITS.map((u, i) => i);
  if (prefs.sort === 'weak') order.sort((a, b) => (unitAcc(UNITS[a]) ?? 101) - (unitAcc(UNITS[b]) ?? 101));
  const stat = (ic, col, v, l) => `<div class="stat"><span style="color:${col};display:contents">${ic}</span><div><b>${v}</b><span>${l}</span></div></div>`;
  return `<div class="page">
    <div class="hero">${turtle(miss.length ? 'think' : 'happy')}<div><h1>Таны статус</h1><p>${ov.done} / ${UNITS.length} ангилал дууссан. ${ov.m} / ${ov.total} асуултад сүүлд зөв хариулсан.</p></div></div>
    <div class="tiles">${stat(IC.sun, 'var(--yellow-d)', streakNow() + ' өдөр', 'Дараалсан өдөр')}${stat(IC.road, 'var(--blue)', meta.xp + ' км', 'Нийт явсан зам')}
      ${stat(IC.check, 'var(--green)', ids.length + ' / ' + ALL.length, 'Үзсэн асуулт')}${stat(IC.target, 'var(--red)', tot ? pct(cor, tot) + '%' : '—', 'Зөв хариултын хувь')}
      ${stat(IC.exam, '#3d5a80', passed + ' / ' + exams.length, 'Тэнцсэн шалгалт')}${stat(IC.trophy, 'var(--yellow-d)', ov.done + ' / ' + UNITS.length, 'Дууссан ангилал')}</div>
    <div class="sec"><h2>Хамгийн их алддаг асуултууд</h2>${top.length ? `<button class="btn red sm" type="button" data-act="drillmiss">Давтах (${Math.min(miss.length, 15)})</button>` : ''}</div>
    ${top.length ? `<ol class="miss">${top.map((id, k) => { const q = Q.get(id), s = stats[id]; return `<li><span class="rank">${k + 1}</span><div><div class="meta"><span class="tag bad">${wrongs(id)} удаа алдсан</span><span class="tag info">${esc(UNITS[q.u].s)}</span><span class="small">${s[0]} удаа үзсэн${s[2] === 1 ? ' · сүүлд зөв' : ''}</span></div>${q.real ? cropHTML(q, true) : `<div class="qt">${esc(q.q)}</div>`}</div><details><summary>Зөв хариултыг харах</summary><div class="ans">${q.real ? 'Зөв хариулт: ' + (q.a + 1) : esc(q.o[q.a])}</div>${q.real ? '' : `<p class="small" style="margin-top:4px">${esc(q.e)} (${esc(refText(q.r))})</p>`}</details></li>`; }).join('')}</ol>`
      : '<p class="muted">Одоогоор алдсан асуулт алга. Хичээл хийж, шалгалт өгөх тусам таны хамгийн их алддаг асуултууд энд эрэмбэлэгдэнэ.</p>'}
    ${lw ? `<div class="danger" style="border-style:solid"><span>Сүүлд буруу хариулсан <b>${lw}</b> асуулт байна.</span><button class="btn sm" type="button" data-act="drilllast">Алдаагаа давтах</button></div>` : ''}
    <div class="sec"><h2>Ангилал бүрийн явц</h2><div class="seg" role="group" style="margin:0;flex:none"><button type="button" data-act="sort" data-s="path" aria-pressed="${prefs.sort !== 'weak'}">Дарааллаар</button><button type="button" data-act="sort" data-s="weak" aria-pressed="${prefs.sort === 'weak'}">Сул нь эхэнд</button></div></div>
    <div class="ulist">${order.map(i => { const s = ust(i), u = s.u, acc = unitAcc(u); return `<a class="urow ${s.open ? '' : 'locked'}" href="#u${i}" data-act="gounit" data-u="${i}" style="--uc:${u.c[0]};text-decoration:none;color:inherit"><span class="num">${s.done ? IC.check : i + 1}</span><span class="nm">${esc(u.n)}<br><span class="small">${s.lessons}/${u.nodes} хичээл · ${acc == null ? 'эхлээгүй' : 'зөв ' + acc + '%'}</span></span><span class="pc">${s.mp}%</span><div class="bar thin" style="--b:${u.c[0]}"><i style="width:${s.mp}%"></i></div></a>`; }).join('')}</div>
    <div class="danger"><label class="check" style="margin:0"><input type="checkbox" data-act="sound" ${prefs.sound ? 'checked' : ''}> Дуу чимээ</label><button class="btn white sm" type="button" data-act="reset">Явцаа устгах</button></div></div>`;
}
function viewSigns(term = '') {
  const t = term.trim().toLowerCase();
  const groups = Object.entries(D.groups).map(([g, name]) => {
    const list = D.signs.filter(s => s.id[0] === g && (!t || s.id.includes(t) || s.n.toLowerCase().includes(t)));
    return list.length ? `<h2 class="sg3">${esc(g + '. ' + name)}</h2><div class="sgrid">${list.map(s => `<figure><img src="signs/${esc(s.f)}" alt="${esc(s.n)}" loading="lazy"><figcaption><b>${esc(s.id)}</b>${esc(s.n)}</figcaption></figure>`).join('')}</div>` : '';
  }).join('');
  return groups || '<p class="muted">Илэрц олдсонгүй.</p>';
}
function termList(f = '') {
  const t = f.trim().toLowerCase();
  const out = Object.entries(D.termGroups || {}).map(([g, name]) => {
    const list = TERMS.filter(x => x.g === g && (!t || x.n.toLowerCase().includes(t) || x.d.toLowerCase().includes(t)));
    return list.length ? `<h2 class="sg3">${esc(name)}</h2><div class="tgrid">${list.map(x => `<button class="tcard" type="button" data-act="term" data-id="${esc(x.id)}"><img src="terms/${esc(x.id)}.svg" alt="" loading="lazy"><b>${esc(x.n)}</b><span>${esc(x.d)}</span></button>`).join('')}</div>` : '';
  }).join('');
  return out || '<p class="muted">Илэрц олдсонгүй.</p>';
}
const tolPage = () => `<div class="page"><h1>Тайлбар толь</h1><p class="lead">Асуултад гардаг ${TERMS.length} хүнд үгийг зурагтай тайлбарлав. Хичээлийн үеэр доогуур нь цэгээр зурсан үг эсвэл «Үгийн тайлбар» дээр дарахад мөн гарна.</p><input class="search" id="tq" type="search" placeholder="Жишээ нь: цан үлээгүүр, ивүүр" aria-label="Үг хайх"><div id="tres">${termList()}</div></div>`;
const signsPage = () => `<div class="page"><h1>Замын тэмдэг</h1><p class="lead">MNS 4597:2014 стандартын 7 бүлгийн бүх тэмдэг. Дугаар эсвэл нэрээр хайна.</p><input class="search" id="sq" type="search" placeholder="Жишээ нь: гол зам, 2.27" aria-label="Тэмдэг хайх"><div id="sres">${viewSigns()}</div></div>`;

/* ---------- lesson screen ---------- */
const PRAISE = ['Зөв!', 'Гайхалтай!', 'Сайн байна!', 'Мундаг!', 'Яг зөв!'];
const focusEl = () => $('#focus');
function renderLearn() {
  const id = S.queue[S.pos], q = Q.get(id), again = S.pos >= S.ids.length;
  const kind = again ? `<div class="lkind re">${IC.redo} Өмнөх алдаа</div>`
    : q.real ? `<div class="lkind real">${IC.card} Жинхэнэ шалгалтын асуулт · Карт ${q.c}</div>`
    : `<div class="lkind">${S.test ? 'Ангиллын тест' : `${q.u + 1} · ${esc(UNITS[q.u].s)}`}</div>`;
  const combo = S.combo >= 3 ? `<div class="combo">${IC.gauge} ${S.combo} дараалан зөв!</div>` : '';
  // A definition question keeps its words unexplained until it is answered.
  const show = !q.df;
  const body = q.real ? `<p class="small" style="margin-bottom:10px">Зурган дээрх асуултын зөв хариултын дугаарыг сонго.</p>${cropHTML(q)}`
    : `<h1 class="lq" id="lq">${stemHTML(q, show)}</h1>${q.s ? `<img class="lsign" src="signs/${esc(q.s)}" alt="Замын тэмдэг">` : ''}`;
  const opts = S.perm[id].map((oi, j) => q.real
    ? `<button class="opt" type="button" data-act="sel" data-o="${oi}" aria-label="${oi + 1}-р хариулт">${oi + 1}</button>`
    : `<button class="opt" type="button" data-act="sel" data-o="${oi}"><span class="k">${j + 1}</span><span>${esc(q.o[oi])}</span></button>`).join('');
  focusEl().innerHTML = `<div class="stage"><header class="ltop"><button class="iconbtn" type="button" data-act="quit" aria-label="Хичээлээс гарах">${IC.x}</button>${roadBar(lpct(), true)}<button class="iconbtn" type="button" data-act="mute" aria-label="Дуу асаах, унтраах">${prefs.sound ? IC.vol : IC.mute}</button></header>
    <main class="lbody"><div class="lmeta">${kind}${combo}</div>${body}<div class="opts${q.real ? ' nums' : ''}" id="opts">${opts}</div><div class="tchips" id="tchips">${chipsHTML(q, show)}</div></main><footer class="lfoot" id="lfoot"></footer></div>`;
  paintLearn();
  const nx = Q.get(S.queue[S.pos + 1]);
  if (nx?.real) new Image().src = nx.img;
}
const lpct = () => S ? pct(S.okIds.length, S.ids.length) : 0;
function paintLearn() {
  const id = S.queue[S.pos], q = Q.get(id);
  $$('#opts .opt').forEach(b => {
    const oi = +b.dataset.o;
    b.className = 'opt'; b.disabled = S.checked;
    if (S.checked) b.classList.add(oi === q.a ? 'ok' : oi === S.sel ? 'no' : 'dim');
    else if (oi === S.sel) b.classList.add('sel');
  });
  const f = $('#lfoot');
  if (!S.checked) {
    f.className = 'lfoot';
    f.innerHTML = `<div class="in"><button class="btn white" type="button" data-act="skip">Мэдэхгүй</button><button class="btn" type="button" data-act="check" ${S.sel == null ? 'disabled' : ''}>Шалгах</button></div>`;
    return;
  }
  const ok = S.lastOk;
  const ans = ok ? '' : `<p>${q.real ? (q.a + 1) + '-р хариулт' : esc(q.o[q.a])}</p>`;
  const why = q.real ? `<small>${q.e ? esc(q.e) + ' (' + esc(refText(q.r)) + ') · ' : ''}Карт ${q.c}, ${q.n}-р асуулт${q.fx ? ' · эх сурвалжийн түлхүүрийг дүрмээр зассан' : ''}</small>` : `<small>${esc(q.e)} (${esc(refText(q.r))})</small>`;
  if (q.df) { const l = $('#lq'); if (l) l.innerHTML = stemHTML(q, true); $('#tchips').innerHTML = chipsHTML(q, true); }
  f.className = 'lfoot ' + (ok ? 'ok' : 'no');
  f.innerHTML = `<div class="in"><div class="fb">${light(ok)}${turtle(ok ? 'joy' : 'sad', ok ? 'hop' : 'shake')}<div><h3>${ok ? any(PRAISE) : 'Зөв хариулт:'}</h3>${ans}${why}</div></div><button class="btn ${ok ? 'green' : 'red'}" type="button" data-act="next">${ok ? 'Үргэлжлүүлэх' : 'Ойлголоо'}</button></div>`;
  $('#lbar').style.width = lpct() + '%'; $('#lmark').style.left = lpct() + '%';
  f.querySelector('[data-act=next]').focus({preventScroll: true});
}

/* ---------- exam screen (serious) ---------- */
function renderTest() {
  const k = S.idx, id = S.ids[k], q = Q.get(id), a = S.ans[k], answered = S.ans.filter(x => x != null).length;
  const opts = S.perm[id].map((oi, j) => q.real
    ? `<button class="eopt ${a === oi ? 'sel' : ''}" type="button" data-act="eans" data-o="${oi}" aria-pressed="${a === oi}" aria-label="${oi + 1}-р хариулт">${oi + 1}</button>`
    : `<button class="eopt ${a === oi ? 'sel' : ''}" type="button" data-act="eans" data-o="${oi}" aria-pressed="${a === oi}"><span class="k">${j + 1}</span><span>${esc(q.o[oi])}</span></button>`).join('');
  focusEl().innerHTML = `<div class="stage"><header class="ehead"><div class="in">${turtle('serious')}<div class="ttl"><b>ЖОЛООДОХ ЭРХИЙН ОНОЛЫН ШАЛГАЛТ</b><span>${esc(S.title)} · ${S.ids.length} асуулт</span></div><span class="quiet">Шалгалтын үеэр Аажим чимээгүй ажиглана.</span>${S.limit ? '<div class="etimer" id="etimer" aria-live="off"></div>' : ''}</div></header>
    <div class="ewrap"><main class="epanel"><div class="enum">Асуулт ${k + 1} / ${S.ids.length}</div>
      ${q.real ? `<p class="eq" style="font-size:15px;font-weight:400">Зурган дээрх асуултын зөв хариултын дугаарыг сонгоно уу.</p>${cropHTML(q)}` : `<p class="eq">${esc(q.q)}</p>${q.s ? `<img class="lsign" src="signs/${esc(q.s)}" alt="Замын тэмдэг">` : ''}`}
      <div class="eopts${q.real ? ' nums' : ''}">${opts}</div>
      <div class="enav"><button class="ebtn" type="button" data-act="eprev" ${k === 0 ? 'disabled' : ''}>← Өмнөх</button><button class="ebtn pri" type="button" data-act="enext" ${k === S.ids.length - 1 ? 'disabled' : ''}>Дараах →</button><button class="ebtn end" type="button" data-act="efinish">Шалгалт дуусгах</button></div></main>
    <aside class="eside"><h4>Асуултууд</h4><div class="egrid">${S.ids.map((x, i) => `<button class="${S.ans[i] != null ? 'an' : ''} ${i === k ? 'on' : ''}" type="button" data-act="ego" data-i="${i}" aria-label="Асуулт ${i + 1}">${i + 1}</button>`).join('')}</div>
      <p class="small">${answered} / ${S.ids.length} хариулсан. Хугацаа дуусахаас өмнө хариултаа өөрчилж болно.</p><button class="ebtn" type="button" style="width:100%;margin-top:12px" data-act="equit">Шалгалтаас гарах</button></aside></div></div>`;
  const nx = Q.get(S.ids[k + 1]);
  if (nx?.real) new Image().src = nx.img;
  startTimer();
}
function startTimer() {
  clearInterval(timer);
  if (!S?.limit || S.done) return;
  const tick = () => {
    if (!S || S.done) return clearInterval(timer);
    const left = S.limit - (Date.now() - S.start), el = $('#etimer');
    if (el) { el.textContent = fmtTime(left); el.classList.toggle('low', left < 120000); }
    if (left <= 0) finishExam();
  };
  tick(); timer = setInterval(tick, 1000);
}

/* ---------- finished screen ---------- */
function renderDone() {
  const n = S.ids.length, sc = S.score, p = pct(sc, n), unit = S.unit != null ? UNITS[S.unit] : null;
  let mood = 'cheer', title, sub, good = true;
  const ovNow = overall();
  if (S.type === 'exam') { good = S.passed; mood = good ? 'cheer' : 'sad'; title = good ? 'Тэнцлээ!' : 'Тэнцсэнгүй'; sub = good ? `Баяр хүргэе! ${n} асуултаас ${sc} зөв.` : `${n} асуултаас ${sc} зөв, ${n - sc} алдаа. Тэнцэхэд ${PASS_WRONG}-оос ихгүй алдаа гаргах ёстой. Алдаагаа давтаад дахин оролдоорой.`; }
  else if (S.mode === 'test') {
    good = S.passed; mood = good ? 'cheer' : 'sad';
    const again = S.pre.done;
    title = !good ? 'Энэ удаад болсонгүй' : again ? 'Дахин тэнцлээ!' : `${S.unit + 1}-р ангилал дууслаа!`;
    const next = UNITS[S.unit + 1];
    sub = !good ? `Тэнцэхийн тулд ${n} асуултаас дор хаяж ${Math.ceil(TEST_PASS * n)} зөв байх ёстой. Энэ удаа ${sc} зөв. ` + (S.pre.open ? 'Хичээлүүдээ давтаад дахин оролдоорой.' : 'Өмнөх ангиллуудаасаа үргэлжлүүлэн үзээд дахин оролдоорой.')
      : again ? `${n} асуултаас ${sc} зөв. Энэ ангиллыг сайн мэдэж байна.`
      : ovNow.done === UNITS.length ? 'Бүх ангилал дууслаа! Одоо жинхэнэ шалгалт шиг шалгалт өгөөрэй.'
      : `«${unit.n}» ангиллыг эзэмшлээ. Нийт ${ovNow.done} / ${UNITS.length} ангилал дууслаа.` + (next && !S.pre.nextOpen ? ` Дараагийнх нээгдлээ: ${next.n}.` : '');
  }
  else if (S.mode === 'lesson') {
    const s = ust(S.unit);
    title = `${S.node + 1}-р хичээл дууслаа!`;
    sub = `${S.unit + 1}-р ангилал, ${unit.s}. ` + (sc === n ? 'Бүгдийг эхний оролдлогоор зөв хариуллаа!' : `Эхний оролдлогоор ${n} асуултаас ${sc} зөв.`) +
      (!s.done && s.lessons >= unit.nodes ? ' Бүх хичээл дууслаа, одоо ангиллын тестээ өгөөрэй!' : '');
  }
  else { good = n - sc <= PASS_WRONG || p >= 80; mood = good ? 'cheer' : 'think'; title = `${sc} / ${n}`; sub = S.mode === 'card' || S.mode === 'ticket' ? (n - sc <= PASS_WRONG ? 'Шалгалтын шаардлага хангалаа!' : `${n - sc} алдаа. Шалгалтад 2-оос ихгүй алдаа гаргах ёстой.`) : 'Дадлага дууслаа.'; }
  const time = fmtTime(Math.min(S.end - S.start, S.limit || Infinity));
  const tiles = `<div class="dt"><div style="--c:var(--yellow-d)"><small>Явсан зам</small><b>${IC.road}+${S.xp} км</b></div><div style="--c:${good ? 'var(--green)' : 'var(--red)'}"><small>${S.type === 'exam' || S.mode === 'card' || S.mode === 'ticket' ? 'Оноо' : 'Зөв'}</small><b>${S.type === 'exam' ? sc + '/' + n : p + '%'}</b></div><div style="--c:var(--blue)"><small>Хугацаа</small><b>${IC.clock}${time}</b></div></div>`;
  let progress = '';
  const ov = overall();
  if (unit) {
    const s = ust(S.unit);
    progress = `<div class="progcard"><div class="row"><div><b>${esc(unit.s)}</b><span class="small">${s.lessons}/${unit.nodes} хичээл${s.done ? ' · дууссан' : ''}</span></div><div class="bar" style="--b:${unit.c[0]}"><i data-to="${pct(s.lessons, unit.nodes)}" style="width:${pct(S.pre.lessons, unit.nodes)}%"></i></div></div>
      <div class="row"><div><span>Ангиллын асуултаас эзэмшсэн</span><b>${s.mp}%</b></div><div class="bar thin" style="--b:${unit.c[0]}"><i data-to="${s.mp}" style="width:${S.pre.mp}%"></i></div></div>
      <div class="row"><div><span>Нийт явц: ${ov.done}/${UNITS.length} ангилал</span><b>${pctf(ov.m, ov.total)}%</b></div><div class="bar thin gold"><i data-to="${pctf(ov.m, ov.total)}" style="width:${pctf(S.pre.ovM, ov.total)}%"></i></div></div></div>`;
  } else {
    progress = `<div class="progcard"><div class="row"><div><span>Нийт явц: ${ov.done}/${UNITS.length} ангилал</span><b>${pctf(ov.m, ov.total)}%</b></div><div class="bar thin gold"><i data-to="${pctf(ov.m, ov.total)}" style="width:${pctf(S.pre.ovM, ov.total)}%"></i></div></div></div>`;
  }
  const answers = S.type === 'exam' ? S.ids.map((id, k) => [id, S.ans[k]]) : S.ids.map(id => [id, S.chosen[id]]);
  const wrong = answers.filter(([id, a]) => a !== Q.get(id).a);
  const showList = S.type === 'exam' || S.mode !== 'lesson';
  const list = answers.slice().sort((x, y) => (x[1] === Q.get(x[0]).a) - (y[1] === Q.get(y[0]).a));
  const again = S.mode === 'exam' ? 'Шинэ шалгалт' : S.mode === 'card' || S.mode === 'ticket' ? 'Дахин' : S.mode === 'test' ? 'Дахин тест өгөх' : S.mode === 'lesson' ? 'Дахиад нэг хичээл' : 'Дахиад';
  focusEl().innerHTML = `<div class="stage"><div class="donebox">${turtle(mood, good ? 'hop' : '')}<h1 class="${good ? 'ok' : 'no'}">${esc(title)}</h1><p class="sub">${esc(sub)}</p>${tiles}${progress}
    <div class="acts"><button class="btn wide" type="button" data-act="doneok">Үргэлжлүүлэх</button>${wrong.length ? `<button class="btn white wide" type="button" data-act="donemiss">Алдсан ${wrong.length} асуултаа давтах</button>` : ''}<button class="btn ghost wide" type="button" data-act="doneagain">${again}</button></div>
    ${wrong.length || showList ? `<details class="rv" ${showList ? 'open' : ''}><summary class="small" style="cursor:pointer;margin-bottom:10px">Хариултуудыг харах</summary><div class="rv">${(showList ? list : wrong).map(([id, a]) => reviewItem(id, a, true)).join('')}</div></details>` : ''}</div></div>`;
  requestAnimationFrame(() => setTimeout(() => $$('#focus [data-to]').forEach(i => { i.style.width = i.dataset.to + '%'; }), 250));
}
function leaveDone(where) { const was = S; S = null; persist(); if (where) return where(was); go(was && (was.mode === 'card' || was.mode === 'ticket') ? 'cards' : was && was.type === 'exam' ? 'exam' : was && was.mode === 'practice' && was.from ? was.from : 'path'); }

/* ---------- router ---------- */
const here = () => location.hash.slice(1) || 'path';
const resumeHTML = () => S && !S.done ? `<div class="resume"><span>Дуусаагүй ${S.type === 'exam' ? 'шалгалт' : 'хичээл'}: <b>${esc(S.title)}</b></span><button class="btn sm blue" type="button" data-act="resume">Үргэлжлүүлэх</button></div>` : '';
function go(h) { if (location.hash !== '#' + h) location.hash = h; else route(); }
function route() {
  closePop(); askDone?.(false); $$('dialog.tsheet').forEach(d => d.close());
  let r = location.hash.slice(1) || 'path', arg = null;
  const m = r.match(/^guide-(\d+)$/); if (m) { r = 'guide'; arg = +m[1]; }
  if (/^u\d+$/.test(r)) { arg = r; r = 'path'; }
  if (r === 'learn' && !(S && S.type === 'learn' && !S.done)) r = S?.done ? 'done' : 'path';
  if (r === 'test' && !(S && S.type === 'exam' && !S.done)) r = S?.done ? 'done' : 'path';
  if (r === 'done' && !(S && S.done)) r = 'path';
  const focus = r === 'learn' || r === 'test' || r === 'done';
  document.body.classList.toggle('focus', focus);
  document.body.classList.toggle('serious', r === 'test');
  if (r !== 'test') clearInterval(timer);
  if (focus) { ({learn: renderLearn, test: renderTest, done: renderDone})[r](); window.scrollTo(0, 0); return; }
  focusEl().innerHTML = '';
  const views = {path: viewPath, exam: viewExam, cards: viewCards, status: viewStatus, signs: signsPage, tol: tolPage, guide: () => viewGuide(arg)};
  if (!views[r]) r = 'path';
  $('#col').innerHTML = resumeHTML() + views[r]();
  chrome(r === 'guide' ? 'path' : r);
  if (r === 'path') {
    const target = arg ? $('#' + arg) : $('.node .tip')?.closest('.node');
    if (target) target.scrollIntoView({block: arg ? 'start' : 'center'}); else window.scrollTo(0, 0);
  } else window.scrollTo(0, 0);
}

/* ---------- events ---------- */
const ACT = {
  node: b => {
    const li = b.closest('.node'), open = li.querySelector('.pop');
    closePop();
    if (!open) li.insertAdjacentHTML('beforeend', `<div class="pop">${popHTML(+b.dataset.u, +b.dataset.n)}</div>`);
  },
  start: b => startNode(+b.dataset.u, +b.dataset.n),
  resume: () => go(S.type === 'exam' ? 'test' : 'learn'),
  gpractice: b => { const u = UNITS[+b.dataset.u]; startPractice(u.s + ' · дадлага', pickFor(u.ids, LESSON_N), {from: 'guide-' + u.i}); },
  realexam: startRealExam, textexam: startTextExam,
  card: b => startCard(+b.dataset.k), ticket: b => startTicket(+b.dataset.k),
  ctab: b => { prefs.cardTab = b.dataset.t; save(K.prefs, prefs); route(); },
  cexam: b => { prefs.cardExam = b.checked; save(K.prefs, prefs); },
  drillmiss: () => startPractice('Их алддаг асуултууд', shuffle(mostMissed().slice(0, 15)), {retry: true, from: here()}),
  drilllast: () => startPractice('Алдаагаа давтах', pickFor(lastWrong(), 20), {retry: true, from: here()}),
  sort: b => { prefs.sort = b.dataset.s; save(K.prefs, prefs); route(); },
  gounit: (b, e) => { e.preventDefault(); location.hash = 'u' + b.dataset.u; },
  sound: b => { prefs.sound = b.checked; save(K.prefs, prefs); },
  mute: b => { prefs.sound = !prefs.sound; save(K.prefs, prefs); b.innerHTML = prefs.sound ? IC.vol : IC.mute; },
  reset: async () => {
    if (!await ask({title: 'Бүх явцаа устгах уу?', text: 'Явсан км, дараалсан өдөр, ангиллын явц, статус, шалгалтын түүх бүгд устна. Буцаах боломжгүй.', yes: 'Устгах', no: 'Болих'})) return;
    clearInterval(timer); S = null;
    for (const k of [...Object.values(K), 'zhd.v1.sess', 'zhd.v1.prefs']) if (k !== K.prefs) localStorage.removeItem(k);
    loadState();
    toast('Явц устлаа.'); go('path');
  },
  term: b => openTerm(b.dataset.id),
  tclose: b => b.closest('dialog')?.close(),
  tpractice: b => { const t = TERM.get(b.dataset.id); b.closest('dialog')?.close(); if (t) startPractice(t.n, pickFor(TERM_Q.get(t.id) || [], LESSON_N * 2), {from: here()}); },
  sel: b => lSelect(+b.dataset.o),
  check: () => lCheck(false), skip: () => lCheck(true), next: lNext,
  quit: async () => {
    if (!S || S.type !== 'learn') return;
    if (Object.keys(S.first).length && !await ask({title: 'Хичээлээ орхих уу?', text: 'Одоо гарвал энэ хичээл дуусаагүйд тооцогдоно.', yes: 'Гарах', no: 'Үргэлжлүүлэх'})) return;
    if (!S || S.done) return;
    const from = S.from || (S.mode === 'card' || S.mode === 'ticket' ? 'cards' : 'path'); dropSession(); go(from);
  },
  eans: b => { S.ans[S.idx] = +b.dataset.o; persist(); renderTest(); },
  eprev: () => { S.idx = Math.max(0, S.idx - 1); persist(); renderTest(); },
  enext: () => { S.idx = Math.min(S.ids.length - 1, S.idx + 1); persist(); renderTest(); },
  ego: b => { S.idx = +b.dataset.i; persist(); renderTest(); },
  efinish: async () => {
    const blank = S.ans.filter(a => a == null).length;
    if (!await ask({title: 'Шалгалтаа дуусгах уу?', text: blank ? `${blank} асуулт хариулаагүй байна. Хариулаагүй асуулт буруу тооцогдоно.` : 'Дуусгасны дараа хариултаа өөрчлөх боломжгүй.', yes: 'Дуусгах', no: 'Буцах'})) return;
    finishExam();
  },
  equit: async () => {
    if (!await ask({title: 'Шалгалтаас гарах уу?', text: 'Шалгалт тооцогдохгүй, хариултууд хадгалагдахгүй.', yes: 'Гарах', no: 'Үргэлжлүүлэх'})) return;
    if (!S || S.done) return;
    const from = S.mode === 'exam' ? 'exam' : 'cards'; dropSession(); go(from);
  },
  doneok: () => leaveDone(),
  donemiss: () => leaveDone(was => {
    const ids = was.type === 'exam' ? was.ids.filter((id, k) => was.ans[k] !== Q.get(id).a) : was.ids.filter(id => was.first[id] !== 1);
    startPractice('Алдаагаа давтах', shuffle(ids), {retry: true, from: was.type === 'exam' ? 'exam' : was.mode === 'card' || was.mode === 'ticket' ? 'cards' : 'path'});
  }),
  doneagain: () => leaveDone(was => {
    if (was.mode === 'exam') return was.src === 'text' ? startTextExam() : startRealExam();
    if (was.mode === 'card') return startCard(was.ref);
    if (was.mode === 'ticket') return startTicket(was.ref);
    if (was.unit != null) { const s = ust(was.unit); return startNode(was.unit, was.mode === 'test' ? UNITS[was.unit].nodes : Math.min(s.lessons, UNITS[was.unit].nodes - 1)); }
    startPractice(was.title, pickFor(was.ids, was.ids.length), {retry: was.retry, from: was.from});
  })
};
const STARTS = new Set(['start', 'gpractice', 'realexam', 'textexam', 'card', 'ticket', 'drillmiss', 'drilllast', 'tpractice']);
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (!e.target.closest('.pop') && !(b && b.dataset.act === 'node')) closePop();
  if (!b || b.disabled) return;
  if (b.tagName === 'INPUT') return;
  const f = ACT[b.dataset.act];
  if (!f) return;
  if (STARTS.has(b.dataset.act)) { e.preventDefault(); canStart().then(ok => { if (ok) f(b, e); }); }
  else f(b, e);
});
document.addEventListener('change', e => { const b = e.target.closest('input[data-act]'); if (b && ACT[b.dataset.act]) ACT[b.dataset.act](b, e); });
document.addEventListener('input', e => {
  if (e.target.id === 'sq') $('#sres').innerHTML = viewSigns(e.target.value);
  if (e.target.id === 'tq') $('#tres').innerHTML = termList(e.target.value);
});
document.addEventListener('load', e => { const im = e.target; if (im.tagName === 'IMG' && im.parentElement?.classList.contains('crop')) im.parentElement.classList.remove('loading'); }, true);
document.addEventListener('error', e => {
  const im = e.target;
  if (im.tagName === 'IMG' && im.parentElement?.classList.contains('crop') && !im.parentElement.querySelector('.fail')) {
    im.parentElement.classList.remove('loading');
    im.parentElement.insertAdjacentHTML('beforeend', '<div class="fail">Зураг ачаалагдсангүй. Интернэт холболтоо шалгана уу. Энэ асуултын зураг bilguuntulga.com сайтаас ачаалагддаг.</div>');
  }
}, true);
addEventListener('hashchange', route);
addEventListener('keydown', e => {
  const t = e.target instanceof Element ? e.target : document.body;
  // Keys go to the open confirm box or glossary sheet, not to the screen behind it.
  if (askDone || $('dialog.tsheet[open]') || e.ctrlKey || e.metaKey || e.altKey || t.matches('input,textarea')) return;
  if (!S || S.done) { if (e.key === 'Enter' && document.body.classList.contains('focus') && !t.matches('button, summary, a')) { $('[data-act=doneok]')?.click(); e.preventDefault(); } return; }
  const r = location.hash.slice(1);
  const n = '12345'.indexOf(e.key);
  if (r === 'learn' && S.type === 'learn') {
    if (n >= 0 && !S.checked) { const b = $$('#opts .opt')[n]; if (b) { b.click(); e.preventDefault(); } }
    // Enter checks or moves on; on an answer button it does the same instead of picking that answer again.
    else if (e.key === 'Enter' && (!t.matches('button') || t.classList.contains('opt'))) { S.checked ? lNext() : lCheck(false); e.preventDefault(); }
  } else if (r === 'test' && S.type === 'exam') {
    if (n >= 0) { const b = $$('.eopt')[n]; if (b) { b.click(); e.preventDefault(); } }
    else if (e.key === 'ArrowRight') { ACT.enext(); e.preventDefault(); }
    else if (e.key === 'ArrowLeft') { ACT.eprev(); e.preventDefault(); }
  }
});
addEventListener('claude:export', e => e.detail?.setRows?.('#col', D.questions.map(q => ({
  'Дугаар': q.id, 'Ангилал': UNITS[q.u].n, 'Асуулт': q.q, 'Хувилбарууд': q.o.join(' | '), 'Зөв хариулт': q.o[q.a], 'Тайлбар': q.e + ' (' + refText(q.r) + ')'
}))));

addEventListener('storage', e => {
  if (e.key != null && (!e.key.startsWith('zhd.') || e.key === K.sess)) return;
  loadState();
  if (!document.body.classList.contains('focus') && !askDone) { const y = scrollY; route(); scrollTo(0, y); }
});

/* ---------- boot ---------- */
window.claude?.hot?.snapshot?.(() => ({sess: S}));
const obj = v => v != null && typeof v === 'object' && !Array.isArray(v);
const idx = (v, n) => Number.isInteger(v) && v >= 0 && v < n;
function validSession(s) {
  if (!obj(s) || s.done || !Array.isArray(s.ids) || !s.ids.length || !s.ids.every(id => Q.has(id)) || !obj(s.pre) || typeof s.start !== 'number') return false;
  if (!obj(s.perm) || !s.ids.every(id => Array.isArray(s.perm[id]) && s.perm[id].length === optCount(Q.get(id)))) return false;
  if (s.type === 'exam') return Array.isArray(s.ans) && s.ans.length === s.ids.length && s.ans.every((a, k) => a == null || idx(a, optCount(Q.get(s.ids[k])))) && idx(s.idx, s.ids.length);
  if (s.type === 'learn') return Array.isArray(s.queue) && s.queue.every(id => s.perm[id]) && idx(s.pos, s.queue.length) && obj(s.first) && obj(s.chosen) && Array.isArray(s.okIds);
  return false;
}
const boot = data => {
  const saved = data?.sess ?? load(K.sess, null);
  if (validSession(saved)) {
    S = saved;
    if (S.type === 'exam' && S.limit && Date.now() - S.start > S.limit) {
      finishExam(true);
      if (S && here() !== 'test') { toast(`Шалгалтын хугацаа дууссан: ${S.score} / ${S.ids.length}. Дүн нь хадгалагдлаа.`); S = null; }
    }
  } else if (saved) save(K.sess, null);
  route();
};
window.claude?.hot?.ready ? window.claude.hot.ready(boot) : boot(window.claude?.hot?.data ?? {});
})();
