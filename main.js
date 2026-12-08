// PracVerse v5: the whole website is one book. Pages turn with anime.js v4.
import { animate, stagger, utils } from 'https://cdn.jsdelivr.net/npm/animejs@4/+esm';

window.__pvReady = true;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const wait = (ms) => new Promise(r => setTimeout(r, ms));

/* ------------------------------------------------------------
   1. Sky that follows the real clock (?hour=N to preview)
   ------------------------------------------------------------ */
(function setSky() {
  const q = new URLSearchParams(location.search).get('hour');
  const now = new Date();
  const h = q !== null && !isNaN(+q) ? +q : now.getHours() + now.getMinutes() / 60;
  const root = document.documentElement.style;
  let p, sunTop = '12vh', night = false;
  if (h >= 5 && h < 8) { p = ['#f5a3a8', '#ffcfae', '#fff1d9', '#ffcf6b']; sunTop = '30vh'; }
  else if (h >= 8 && h < 17) { p = ['#5fb8ff', '#a6dcff', '#e6f6ff', '#ffd65a']; }
  else if (h >= 17 && h < 19.5) { p = ['#6f63d6', '#ff9c7a', '#ffdcae', '#ffb347']; sunTop = '32vh'; }
  else { p = ['#1d2f70', '#3d5cad', '#9db8ea', '#f3f0dc']; night = true; sunTop = '10vh'; }
  root.setProperty('--sky-top', p[0]); root.setProperty('--sky-mid', p[1]);
  root.setProperty('--sky-bottom', p[2]); root.setProperty('--sun', p[3]);
  document.body.classList.toggle('is-night', night);
  $('#sun').style.top = sunTop;
})();

/* ------------------------------------------------------------
   2. Build the book: faces → leaves
   faces: [cover, endpaper, endpaper, endpaper, endpaper, P0, P1, ... P18]
   leaf k has front = faces[2k], back = faces[2k+1].
   Spread s = leaves 0..s-1 turned: left page = back of leaf s-1, right page = front of leaf s.
   ------------------------------------------------------------ */
const book = $('#book');
const basePage = $('#basePage');
const pages = $$('#pages > .pg');
const FIRST_FACE = 5;                       // P0 sits at faces[5]
const faceEls = [];
const leaves = [];

function makeFace(content, side, extra = '') {
  const f = document.createElement('div');
  f.className = `face ${side} ${extra}`.trim();
  if (content) f.appendChild(content);
  return f;
}
(function buildLeaves() {
  const contents = [$('#coverArt'), null, null, null, null, ...pages];
  const extras = ['cover', 'endpaper cover-in', 'endpaper', 'endpaper', 'endpaper'];
  const N = contents.length / 2;
  for (let k = 0; k < N; k++) {
    const leaf = document.createElement('div');
    leaf.className = 'leaf' + (k === 0 ? ' cover-leaf' : '');
    const fi = 2 * k, bi = 2 * k + 1;
    const front = makeFace(contents[fi], 'front', extras[fi] || '');
    const back = makeFace(contents[bi], 'back', extras[bi] || '');
    leaf.append(front, back);
    book.appendChild(leaf);
    faceEls[fi] = front; faceEls[bi] = back;
    leaves.push(leaf);
  }
  // running heads and page numbers
  pages.forEach((pg, i) => {
    const face = pg.parentElement;
    const isLeft = face.classList.contains('back');
    if (i > 0) {
      const head = document.createElement('div');
      head.className = 'pg-head'; head.setAttribute('aria-hidden', 'true');
      head.textContent = isLeft ? 'PracVerse' : pg.dataset.chapter;
      const num = document.createElement('div');
      num.className = 'pg-num'; num.setAttribute('aria-hidden', 'true');
      num.textContent = i;
      face.append(head, num);
    }
  });
})();
const N = leaves.length;                    // 12
const LAST = N;                              // spread 12: the end + inside back cover
const HOME = 3;                              // contents + welcome

// where things live
const pageOf = {};                           // anchor id → page index
pages.forEach((pg, i) => { if (pg.id) pageOf[pg.id] = i; });
pageOf.about = pageOf.contact;
const spreadOfPage = (p) => { const f = p + FIRST_FACE; return f % 2 ? (f + 1) / 2 : f / 2; };
const sideOfPage = (p) => ((p + FIRST_FACE) % 2 ? 'L' : 'R');
const targetOfPage = (p) => ({ s: spreadOfPage(p), side: sideOfPage(p) });
$$('[data-pg-of]').forEach(el => { el.textContent = pageOf[el.dataset.pgOf]; });

/* ------------------------------------------------------------
   3. Layout: size the book to the window
   ------------------------------------------------------------ */
let W = 480, H = 560, two = true;
const cur = { s: 0, side: 'R' };
let opened = false, busy = false, queued = null;

function layout() {
  const navBottom = $('.nav').getBoundingClientRect().bottom;
  const top = navBottom + 14;
  const pagerH = 62;
  const availH = Math.max(320, innerHeight - top - pagerH);
  const availW = innerWidth - 32;
  two = availW / 2 >= 360 && availW >= availH * 1.2;
  if (two) {
    W = Math.min(availW / 2, availH * 1.1, 720);
    H = Math.min(availH, W * 1.28);
  } else {
    W = Math.min(innerWidth - 24, 600);
    H = Math.min(availH, W * 1.75);
  }
  W = Math.round(W); H = Math.round(H);
  const root = document.documentElement.style;
  root.setProperty('--W', W + 'px');
  root.setProperty('--H', H + 'px');
  root.setProperty('--top', top + 'px');
  root.setProperty('--availH', availH + 'px');
  document.body.classList.toggle('single', !two);
  document.body.classList.toggle('plate-low', !two || innerWidth / 2 - W / 2 - 40 < 250);
  if (two) cur.side = 'L';
}

// horizontal position of the book for a view
function bookX(t) {
  if (t.s === 0) return -W / 2;               // closed: the cover sits in the middle
  if (two) return 0;
  return t.side === 'L' ? W / 2 : -W / 2;     // one page in view at a time
}

/* ------------------------------------------------------------
   4. Turning leaves
   ------------------------------------------------------------ */
// z-order: on the right, lower leaves on top; on the left, higher leaves on top
function applyLeaf(k, a, flying) {
  const leaf = leaves[k];
  leaf.style.transform = `rotateY(${a}deg)`;
  leaf.style.zIndex = (a < -90 ? k : N - k) + (flying ? 1000 : 100);
  leaf.style.setProperty('--s', flying ? (Math.sin(-a * Math.PI / 180) * 0.9).toFixed(3) : 0);
}
function setStatic() {
  for (let k = 0; k < N; k++) applyLeaf(k, k < cur.s ? -180 : 0, false);
  utils.set(book, { x: bookX(cur) });
}
function visibleFaces(t = cur) {
  const left = t.s > 0 ? faceEls[2 * (t.s - 1) + 1] : null;
  const right = t.s < N ? faceEls[2 * t.s] : basePage;
  if (two) return [left, right].filter(Boolean);
  return [t.side === 'L' ? left : right].filter(Boolean);
}
function updateLive() {
  const live = new Set(visibleFaces());
  [...faceEls, basePage].forEach(f => {
    const on = live.has(f);
    f.classList.toggle('live', on);
    f.inert = !on;
    f.setAttribute('aria-hidden', on ? 'false' : 'true');
  });
}

function flipLeaf(k, forward, delay, dur) {
  const o = { a: forward ? 0 : -180 };
  const to = forward ? -180 : 0;
  if (reduced) { applyLeaf(k, to, false); return Promise.resolve(); }
  return new Promise(resolve => {
    animate(o, {
      a: to, duration: dur, delay, ease: 'inOutSine',
      onBegin: () => applyLeaf(k, o.a, true),
      onUpdate: () => applyLeaf(k, o.a, true),
      onComplete: () => { applyLeaf(k, to, false); resolve(); },
    });
  });
}

const sameView = (a, b) => a.s === b.s && (two || a.side === b.side);
function clampTarget(t) {
  const min = { s: HOME, side: 'L' };
  if (t.s < HOME) return min;
  if (t.s > LAST) return { s: LAST, side: 'L' };
  if (t.s === LAST && !two) return { s: LAST, side: 'L' }; // the inside back cover is not a page
  return t;
}

async function go(target, { push = false } = {}) {
  if (!opened) { openBook(target); return; }
  target = clampTarget(target);
  if (busy) { queued = target; return; }
  if (sameView(target, cur)) return;
  busy = true;
  const from = cur.s, to = target.s;
  const forward = to > from || (to === from && target.side === 'R');
  const list = [];
  if (to > from) for (let k = from; k < to; k++) list.push(k);
  else for (let k = from - 1; k >= to; k--) list.push(k);
  const n = list.length;
  const dur = n > 1 ? 820 : 1000;
  const gap = n > 1 ? Math.max(70, Math.min(150, 900 / n)) : 0;
  const total = n ? dur + gap * (n - 1) : 650;

  // pages that only flip past show their content; the ones we land on come alive after landing
  $$('.face').forEach(f => f.classList.remove('live'));
  const arriving = new Set(visibleFaces(target));
  const passing = list.flatMap(k => [faceEls[2 * k], faceEls[2 * k + 1]]).filter(f => !arriving.has(f));
  passing.forEach(f => f.classList.add('passing'));
  if (!reduced) {
    animate(book, { x: bookX(target), duration: total, ease: 'inOutCubic' });
    buddyHop(forward, total);
  }
  await Promise.all(list.map((k, i) => flipLeaf(k, to > from, i * gap, dur)));
  if (!n && !reduced) await wait(total);

  passing.forEach(f => f.classList.remove('passing'));
  cur.s = target.s; cur.side = target.side;
  setStatic();
  land(push);
  busy = false;
  if (queued) { const q = queued; queued = null; go(q); }
}

function next() {
  if (two) return go({ s: cur.s + 1, side: 'L' });
  return go(cur.side === 'L' ? { s: cur.s, side: 'R' } : { s: cur.s + 1, side: 'L' });
}
function prev() {
  if (two) return go({ s: cur.s - 1, side: 'L' });
  return go(cur.side === 'R' ? { s: cur.s, side: 'L' } : { s: cur.s - 1, side: 'R' });
}

/* ------------------------------------------------------------
   5. Landing on a spread: reveal what is on it
   ------------------------------------------------------------ */
const pagerLabel = $('#pagerLabel');
const navLinks = $$('#navLinks a');
function visiblePageIdx() {
  return visibleFaces().map(f => pages.indexOf($('.pg', f))).filter(i => i >= 0);
}
function land(push) {
  updateLive();
  const idx = visiblePageIdx();
  idx.forEach(i => revealPage(pages[i]));

  // pager
  const main = pages[idx[idx.length - 1]] || pages[0];
  const nums = idx.filter(i => i > 0);
  const pg = nums.length ? `p. ${nums.join('–')}` : '';
  pagerLabel.innerHTML = `${main.dataset.chapter}${pg ? ` <span>· ${pg}</span>` : ''}`;
  const atStart = cur.s === HOME && (two || cur.side === 'L');
  const atEnd = cur.s === LAST;
  $('#prevBtn').disabled = atStart;
  $('#nextBtn').disabled = atEnd;

  // active chapter in the nav
  const last = Math.max(...idx, 0);
  let active = null;
  navLinks.forEach(a => {
    const p = pageOf[a.getAttribute('href').slice(1)];
    if (p !== undefined && p <= last) active = a;
  });
  navLinks.forEach(a => a.setAttribute('aria-current', a === active ? 'true' : 'false'));

  // address bar
  // address bar: the chapter this spread belongs to
  let id = null;
  Object.entries(pageOf).forEach(([k, p]) => { if (k !== 'about' && p <= last && (id === null || p > pageOf[id])) id = k; });
  const hash = id && id !== 'top' ? '#' + id : location.pathname + location.search;
  if (push) history.pushState({ s: cur.s, side: cur.side }, '', hash);
  else history.replaceState({ s: cur.s, side: cur.side }, '', hash);

  if (idx.includes(pageOf.how + 1)) game && game.place();
  positionBuddy();
}

function revealPage(pg) {
  if (pg.classList.contains('seen')) return;
  const pops = $$('[data-pop]', pg);
  const drops = $$('[data-drop]', pg);
  const strokes = $$('.sketch > :not(text)', pg);
  const notes = $$('.sketch > text', pg);
  if (reduced) { pg.classList.add('seen'); runCounters(pg); return; }
  utils.set([...pops, ...drops], { opacity: 0 });
  utils.set(strokes, { strokeDashoffset: 1 });
  utils.set(notes, { opacity: 0 });
  pg.classList.add('seen');
  animate(pops, { opacity: [0, 1], y: [16, 0], scale: [0.92, 1], duration: 650, delay: stagger(80, { start: 80 }), ease: 'outBack(1.6)' });
  animate(drops, { opacity: [0, 1], y: [-40, 0], scale: [1.15, 1], duration: 700, delay: stagger(110, { start: 250 }), ease: 'outBounce' });
  if (strokes.length) {
    animate(strokes, { strokeDashoffset: [1, 0], duration: 700, delay: stagger(90, { start: 300 }), ease: 'inOutSine' });
    animate(notes, { opacity: [0, 1], duration: 500, delay: stagger(200, { start: 300 + strokes.length * 90 }) });
  }
  runCounters(pg);
}

function runCounters(pg) {
  $$('[data-count]', pg).forEach(el => {
    const end = +el.dataset.count, suffix = el.dataset.suffix || '';
    if (reduced) { el.textContent = end.toLocaleString('en-IN') + suffix; return; }
    const o = { v: 0 };
    animate(o, {
      v: end, duration: 1800, delay: 400, ease: 'outExpo',
      onUpdate: () => { el.textContent = Math.round(o.v).toLocaleString('en-IN') + suffix; },
    });
  });
}

/* ------------------------------------------------------------
   6. Opening the book (first visit)
   ------------------------------------------------------------ */
const plate = $('#introPlate');
const pager = $('#pager');
let autoOpen = null;

function introPose() {
  utils.set(book, { x: bookX({ s: 0 }), rotateX: two ? 12 : 6, scale: 0.94 });
  pager.classList.add('hidden');
}

async function openBook(after) {
  if (opened) return;
  opened = true; busy = true;
  clearTimeout(autoOpen);
  plate.classList.add('gone');
  const target = after && after.s >= HOME ? clampTarget(after) : { s: HOME, side: two ? 'L' : 'R' };
  if (!reduced) {
    animate(plate, { opacity: [1, 0], y: [0, 20], duration: 450, ease: 'inQuad' });
    animate(book, { x: bookX({ s: HOME, side: target.side }), rotateX: 0, scale: 1, duration: 1700, ease: 'inOutCubic' });
  }
  // the cover swings open, then the endpapers riffle over
  await Promise.all([
    flipLeaf(0, true, 0, 1300),
    flipLeaf(1, true, 750, 900),
    flipLeaf(2, true, 950, 900),
  ]);
  cur.s = HOME; cur.side = target.side;
  utils.set(book, { rotateX: 0, scale: 1 });
  setStatic();
  pager.classList.remove('hidden');
  plate.hidden = true;
  land(false);
  busy = false;
  if (target.s !== HOME || target.side !== cur.side) { await wait(300); go(target); return; }
  popShow();
}

/* things rise off the welcome page, like a pop-up book, then fly off */
async function popShow() {
  if (reduced) { showBuddy(); return; }
  const hero = $('.pg-hero').parentElement.getBoundingClientRect();
  const navBottom = $('.nav').getBoundingClientRect().bottom;
  const safeTop = navBottom + 20;
  const at = (fx, fy) => ({ x: hero.left + fx * hero.width, y: hero.top + fy * hero.height });
  // bottom-centre points along the foot of the welcome page, below the text and buttons
  const items = [
    ['#popPlane', at(0.74, 0.9)],
    ['#popRobot', at(0.18, 0.93)],
    ['#popRocket', at(0.46, 0.92)],
    ['#popBulb', at(0.32, 0.88)],
    ['#popCube', at(0.9, 0.93)],
    ['#popCar', at(0.6, 0.94)],
  ];
  const lift = hero.height * 0.05;
  items.forEach(([sel, p], i) => {
    utils.set(sel, { x: p.x, y: p.y, opacity: 0 });
    animate(sel, { y: [p.y, Math.max(safeTop + 60, p.y - lift)], scaleY: [0.05, 1], scaleX: [0.6, 1], opacity: [0, 1], duration: 800, delay: i * 140, ease: 'outBack(1.7)' });
  });
  await wait(1700);
  const vw = innerWidth;
  const up = (sel) => +utils.get(sel, 'y', false);
  // plane swoops across and out to the right
  animate('#popPlane', { x: vw + 200, y: Math.max(safeTop + 40, up('#popPlane') - hero.height * 0.3), rotate: [0, -8], duration: 1800, ease: 'inQuad' });
  // rocket launches off the right edge, below the nav
  animate('#popRocket', { x: vw + 120, y: safeTop + 60, rotate: [0, 55], duration: 1600, delay: 200, ease: 'inCubic' });
  // car drives off the bottom right
  animate('#popCar', { x: vw + 200, duration: 1700, delay: 300, ease: 'inQuad' });
  // robot waves for a moment, then hops back into the page
  animate('#popRobot', { y: [up('#popRobot'), up('#popRobot') - 30, up('#popRobot') + 40], opacity: [1, 1, 0], scale: [1, 1, 0.3], duration: 1100, delay: 1300, ease: 'inOutQuad' });
  // bulb and cube pop like bubbles, with sparkles
  [['#popBulb', 500], ['#popCube', 800]].forEach(([sel, d]) => {
    setTimeout(() => {
      const r = $(sel).getBoundingClientRect();
      sparkles(r.left + r.width / 2, r.top + r.height / 2);
      animate(sel, { scale: [1, 1.3], opacity: [1, 0], duration: 300, ease: 'outQuad' });
    }, d);
  });
  await wait(900);
  showBuddy(true);
}

function sparkles(x, y) {
  const layer = $('#popLayer');
  for (let i = 0; i < 8; i++) {
    const s = document.createElement('span');
    s.className = 'sparkle';
    s.innerHTML = '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M12 0 L14.5 9.5 L24 12 L14.5 14.5 L12 24 L9.5 14.5 L0 12 L9.5 9.5Z"/></svg>';
    s.style.color = ['#f7b928', '#2f7df6', '#3fb55a', '#ff7a59'][i % 4];
    layer.appendChild(s);
    const ang = (i / 8) * Math.PI * 2;
    animate(s, {
      x: [x - 7, x - 7 + Math.cos(ang) * 46], y: [y - 7, y - 7 + Math.sin(ang) * 46],
      scale: [0.4, 1.1, 0], rotate: [0, 120], duration: 650, ease: 'outQuad',
      onComplete: () => s.remove(),
    });
  }
}

/* ------------------------------------------------------------
   7. The drone guide: rides along beside the book
   ------------------------------------------------------------ */
const buddy = $('#buddy');
const say = $('#buddySay');
let buddyOn = false, buddyPos = { x: 0, y: 0 };
function buddySpot() {
  const navBottom = $('.nav').getBoundingClientRect().bottom;
  const r = book.getBoundingClientRect();
  const bw = buddy.offsetWidth;
  const right = Math.min(r.right, innerWidth - 8);
  const x = right - bw * 0.35;
  const y = Math.max(navBottom + bw * 0.3 + 6, r.top + bw * 0.1);
  return { x, y };
}
function positionBuddy() {
  if (!buddyOn) return;
  buddyPos = buddySpot();
  utils.set(buddy, { x: buddyPos.x, y: buddyPos.y });
}
async function showBuddy(talk) {
  buddyOn = true;
  const p = buddySpot(); buddyPos = p;
  if (reduced) { utils.set(buddy, { x: p.x, y: p.y, opacity: 1 }); return; }
  animate(buddy, { x: [innerWidth + 120, p.x], y: [p.y + 60, p.y], opacity: [0, 1], rotate: [-20, 0], duration: 1300, ease: 'outBack(1.2)' });
  if (talk) { await wait(1300); speak(two ? 'Hi! Use the arrows below, or ← → keys, to turn the pages.' : 'Hi! Swipe or tap the arrows to turn the pages.'); }
}
let sayTimer;
function speak(text) {
  if (!buddyOn) return;
  say.textContent = text;
  const sw = Math.min(230, innerWidth - 40);
  const r = buddy.getBoundingClientRect();
  const x = Math.max(12, r.left - sw - 8), y = r.top + 4;
  utils.set(say, { x, y });
  say.style.width = sw + 'px';
  animate(say, { opacity: [0, 1], scale: [0.6, 1], duration: 400, ease: 'outBack(2)' });
  clearTimeout(sayTimer);
  sayTimer = setTimeout(() => animate(say, { opacity: 0, scale: 0.8, duration: 300 }), 4200);
}
function buddyHop(forward, total) {
  if (!buddyOn) return;
  animate(say, { opacity: 0, duration: 150 });
  const p = buddySpot();
  animate(buddy, {
    y: [buddyPos.y, buddyPos.y - 26, p.y], x: [buddyPos.x, p.x],
    rotate: forward ? [0, -360] : [0, 360],
    duration: Math.max(800, total), ease: 'inOutQuad',
  });
  buddyPos = p;
}
const tips = [
  'Every page here is a lesson we bring to life.',
  'Psst… the drone game is in chapter 2!',
  'Click a chapter in the contents to jump straight there.',
  'Our trainers are drone pilots. Like me, sort of.',
];
let tipI = 0;
buddy.addEventListener('click', () => {
  animate(buddy, { rotate: [0, 360], y: [buddyPos.y, buddyPos.y - 30, buddyPos.y], duration: 700, ease: 'inOutQuad' });
  speak(tips[tipI++ % tips.length]);
});

/* ------------------------------------------------------------
   8. Input: nav links, pager, keys, wheel, swipe, back button
   ------------------------------------------------------------ */
function targetForHash(hash) {
  const id = (hash || '').replace('#', '');
  if (id in pageOf) return targetOfPage(pageOf[id]);
  return null;
}
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href^="#"]');
  if (a) {
    const t = targetForHash(a.getAttribute('href'));
    if (t) { e.preventDefault(); closeMenu(); go(t, { push: true }); }
    return;
  }
  if (e.target.closest('[data-next]')) next();
});
$('#nextBtn').addEventListener('click', () => (opened ? next() : openBook()));
$('#prevBtn').addEventListener('click', prev);
$('#openBtn').addEventListener('click', () => openBook());
faceEls[0].addEventListener('click', () => openBook());
addEventListener('popstate', (e) => {
  const t = e.state && e.state.s ? e.state : targetForHash(location.hash) || { s: HOME, side: 'L' };
  go(t);
});

const typing = (el) => el && el.closest && el.closest('input, textarea, select, [contenteditable]');
addEventListener('keydown', (e) => {
  if (typing(e.target) || e.altKey || e.ctrlKey || e.metaKey) return;
  const k = e.key;
  if (!opened && ['ArrowRight', 'ArrowDown', 'PageDown', 'Enter', ' '].includes(k) && !e.target.closest('button, a')) { e.preventDefault(); openBook(); return; }
  if (!opened) return;
  if (k === 'ArrowRight' || k === 'PageDown') { e.preventDefault(); next(); }
  else if (k === 'ArrowLeft' || k === 'PageUp') { e.preventDefault(); prev(); }
  else if (k === 'Home') { e.preventDefault(); go({ s: HOME, side: 'L' }); }
  else if (k === 'End') { e.preventDefault(); go({ s: LAST, side: 'L' }); }
});

// wheel: one notch turns one page, unless the page itself can scroll that way
let wheelAcc = 0, wheelLock = 0;
addEventListener('wheel', (e) => {
  const pg = e.target.closest && e.target.closest('.pg');
  if (pg) {
    const canDown = pg.scrollTop + pg.clientHeight < pg.scrollHeight - 2;
    const canUp = pg.scrollTop > 0;
    if ((e.deltaY > 0 && canDown) || (e.deltaY < 0 && canUp)) return;
  }
  const now = performance.now();
  if (now < wheelLock) return;
  wheelAcc += e.deltaY + e.deltaX;
  if (Math.abs(wheelAcc) < 40) return;
  const fwd = wheelAcc > 0;
  wheelAcc = 0;
  wheelLock = now + 1100;
  if (!opened) { if (fwd) openBook(); return; }
  fwd ? next() : prev();
}, { passive: true });

// swipe
let tx = 0, ty = 0, tOn = false;
addEventListener('touchstart', (e) => {
  if (e.target.closest('.grid, input, textarea, select')) { tOn = false; return; }
  tOn = true; tx = e.touches[0].clientX; ty = e.touches[0].clientY;
}, { passive: true });
addEventListener('touchend', (e) => {
  if (!tOn) return;
  const dx = e.changedTouches[0].clientX - tx, dy = e.changedTouches[0].clientY - ty;
  if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.3) return;
  if (!opened) { if (dx < 0) openBook(); return; }
  dx < 0 ? next() : prev();
}, { passive: true });

// mobile menu
const toggle = $('#navToggle'), linksBox = $('#navLinks');
function closeMenu() { linksBox.classList.remove('open'); toggle.setAttribute('aria-expanded', 'false'); }
toggle.addEventListener('click', () => {
  const open = linksBox.classList.toggle('open');
  toggle.setAttribute('aria-expanded', open);
});

/* ------------------------------------------------------------
   9. Mini game: code a flight path (from v1)
   ------------------------------------------------------------ */
let game = null;
function initGame() {
  const COLS = 6, ROWS = 4, START = [0, 3], FLAG = [5, 0];
  const blocked = { '2,3': 'tree', '2,2': 'tree', '4,0': 'tower', '4,1': 'tower' };
  const grid = $('#grid'), program = $('#program'), msg = $('#gameMsg');
  const runBtn = $('#runBtn'), resetBtn = $('#resetBtn');
  const arrowRot = { up: 0, right: 90, down: 180, left: -90 };
  const delta = { up: [0, -1], right: [1, 0], down: [0, 1], left: [-1, 0] };
  let steps = [], pos = [...START], running = false;

  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    const cell = document.createElement('div');
    cell.className = 'cell';
    const k = `${c},${r}`;
    if (blocked[k]) cell.innerHTML = `<svg viewBox="0 0 60 60" aria-hidden="true"><use href="#o-${blocked[k]}"/></svg>`;
    if (c === FLAG[0] && r === FLAG[1]) cell.innerHTML = '<svg viewBox="0 0 60 60" aria-hidden="true"><use href="#o-flag"/></svg>';
    grid.appendChild(cell);
  }
  const drone = document.createElement('div');
  drone.className = 'game-drone';
  drone.innerHTML = '<svg viewBox="0 0 220 120" aria-hidden="true"><use href="#o-drone"/></svg>';
  grid.appendChild(drone);

  // measured in the page's own pixels (offsets), so it works on a turning leaf too
  const metrics = () => {
    const cells = grid.children;
    const a = cells[0], b = cells[COLS + 1];
    return { w: a.offsetWidth, h: a.offsetHeight, sx: b.offsetLeft - a.offsetLeft, sy: b.offsetTop - a.offsetTop };
  };
  const place = (c, r) => {
    const m = metrics();
    drone.style.width = m.w + 'px'; drone.style.height = m.h + 'px';
    return { x: c * m.sx, y: r * m.sy };
  };
  const setDrone = () => { if (!running) utils.set(drone, { ...place(...pos), rotate: 0 }); };
  setDrone();

  const drawProgram = () => {
    program.innerHTML = '';
    steps.forEach((d, i) => {
      const b = document.createElement('button');
      b.className = 'chip'; b.type = 'button';
      b.setAttribute('aria-label', `Step ${i + 1}: ${d}. Click to remove`);
      b.innerHTML = `<svg style="transform:rotate(${arrowRot[d]}deg)" aria-hidden="true"><use href="#i-up"/></svg>`;
      b.addEventListener('click', () => { if (running) return; steps.splice(i, 1); drawProgram(); });
      program.appendChild(b);
    });
  };
  $$('.block').forEach(b => b.addEventListener('click', () => {
    if (running || steps.length >= 14) return;
    steps.push(b.dataset.dir); drawProgram();
    if (!reduced) animate(program.lastElementChild, { scale: [0.3, 1], duration: 350, ease: 'outBack(2)' });
    msg.textContent = '';
  }));
  resetBtn.addEventListener('click', () => { if (running) return; pos = [...START]; steps = []; drawProgram(); setDrone(); msg.textContent = ''; });

  const confetti = () => {
    const m = metrics();
    const ox = FLAG[0] * m.sx + m.w / 2, oy = FLAG[1] * m.sy + m.h / 2;
    const colors = ['#f7b928', '#3fb55a', '#2f7df6', '#ff7a59', '#0b2f8f'];
    for (let i = 0; i < 26; i++) {
      const p = document.createElement('span');
      Object.assign(p.style, { position: 'absolute', left: ox + 'px', top: oy + 'px', width: '8px', height: '8px', borderRadius: i % 2 ? '50%' : '2px', background: colors[i % 5], pointerEvents: 'none' });
      grid.appendChild(p);
      animate(p, {
        x: utils.random(-140, 60), y: [{ to: utils.random(-110, -40), duration: 450, ease: 'outQuad' }, { to: utils.random(40, 150), duration: 700, ease: 'inQuad' }],
        rotate: utils.random(-360, 360), opacity: [{ to: 1, duration: 800 }, { to: 0, duration: 350 }],
        onComplete: () => p.remove(),
      });
    }
  };

  runBtn.addEventListener('click', async () => {
    if (running) return;
    if (!steps.length) { msg.textContent = 'Add a few steps first.'; return; }
    pos = [...START]; setDrone(); running = true; msg.textContent = 'Flying…';
    const chips = $$('.chip', program);
    let crashed = false;
    for (let i = 0; i < steps.length; i++) {
      chips.forEach(c => c.classList.remove('active')); chips[i].classList.add('active');
      const [dc, dr] = delta[steps[i]];
      const nx = [pos[0] + dc, pos[1] + dr];
      const out = nx[0] < 0 || nx[0] >= COLS || nx[1] < 0 || nx[1] >= ROWS;
      const hit = blocked[`${nx[0]},${nx[1]}`];
      if (out || hit) {
        const half = place(pos[0] + dc * 0.35, pos[1] + dr * 0.35), back = place(...pos);
        await animate(drone, { x: half.x, y: half.y, duration: 220, ease: 'inQuad' });
        await animate(drone, { x: back.x, y: back.y, rotate: [{ to: -18, duration: 90 }, { to: 14, duration: 90 }, { to: -8, duration: 90 }, { to: 0, duration: 90 }], duration: 360 });
        msg.textContent = out ? `Oops, off the map. Fix step ${i + 1} and try again.` : `Crash into the ${hit}! That is how pilots learn. Fix step ${i + 1}.`;
        crashed = true; break;
      }
      pos = nx;
      const p = place(...pos);
      await animate(drone, { x: p.x, y: p.y, duration: reduced ? 1 : 380, ease: 'inOutQuad' });
    }
    chips.forEach(c => c.classList.remove('active'));
    if (!crashed) {
      if (pos[0] === FLAG[0] && pos[1] === FLAG[1]) {
        msg.textContent = `Landed in ${steps.length} steps! You just wrote your first flight path.`;
        if (!reduced) confetti();
      } else msg.textContent = 'Not at the flag yet. Add more steps and fly again.';
    }
    running = false;
  });
  return { place: setDrone };
}

/* ------------------------------------------------------------
   10. Contact form → email
   ------------------------------------------------------------ */
function initForm() {
  const f = $('#contactForm'), err = $('#formError');
  f.addEventListener('submit', (e) => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(f));
    const missing = [];
    if (!d.name.trim()) missing.push(['f-name', 'your name']);
    if (!d.org.trim()) missing.push(['f-org', 'your school or organisation']);
    if (missing.length) {
      err.textContent = 'Please add ' + missing.map(m => m[1]).join(' and ') + '.';
      document.getElementById(missing[0][0]).focus();
      return;
    }
    err.textContent = '';
    const body = `Name: ${d.name}\nSchool / organisation: ${d.org}\nRole: ${d.role}\nPhone: ${d.phone}\n\n${d.msg}`;
    location.href = `mailto:contact@pracverse.com?subject=${encodeURIComponent('Demo request: ' + d.org)}&body=${encodeURIComponent(body)}`;
  });
}

/* ------------------------------------------------------------
   boot
   ------------------------------------------------------------ */
function boot() {
  layout();
  game = initGame();
  initForm();
  const deep = targetForHash(location.hash);
  if (deep) {
    // arriving on a chapter link: open straight to it, no intro
    opened = true;
    plate.hidden = true;
    Object.assign(cur, clampTarget(deep));
    setStatic();
    land(false);
    showBuddy(false);
  } else {
    setStatic();
    updateLive();
    faceEls[0].inert = false;
    introPose();
    if (!reduced) {
      animate(book, { y: [24, 0], opacity: [0, 1], duration: 900, ease: 'outCubic' });
      animate(plate, { opacity: [0, 1], y: [24, 0], duration: 800, delay: 250, ease: 'outCubic' });
    }
    autoOpen = setTimeout(() => openBook(), 6000);
  }
  let rt;
  addEventListener('resize', () => {
    clearTimeout(rt);
    rt = setTimeout(() => {
      const wasTwo = two;
      layout();
      if (wasTwo && !two && cur.s >= HOME) cur.side = 'L';
      if (opened) { setStatic(); updateLive(); positionBuddy(); game.place(); }
      else introPose();
    }, 150);
  });
}
if (document.fonts && document.fonts.ready) document.fonts.ready.then(boot); else boot();
