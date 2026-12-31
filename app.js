import * as pdfjsLib from './vendor/pdf.min.js';
pdfjsLib.GlobalWorkerOptions.workerSrc = './vendor/pdf.worker.min.js';

const $ = (id) => document.getElementById(id);
const stage = $('stage'), book = $('book'), leftEl = $('left'), rightEl = $('right'), sheetLayer = $('sheetLayer');
const counter = $('counter'), progFill = $('progFill'), ldFill = $('ldFill'), ldPct = $('ldPct'), loader = $('loader');
const btnPrev = $('btnPrev'), btnNext = $('btnNext');
const DPR = Math.min(window.devicePixelRatio || 1, 2);
const AR = 420 / 594.96;
const arNum = (n) => n.toLocaleString('ar-EG', { useGrouping: false });
const S = { pdf: null, total: 0, page: 1, mode: 'spread', anim: false, imgs: new Map() };

/* ---------- layout ---------- */
function metrics() {
  const cs = getComputedStyle(stage);
  const w = stage.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  const h = stage.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
  const spread = w >= 700 && h >= 380;
  S.mode = spread ? 'spread' : 'single';
  const cols = spread ? 2 : 1;
  const ph = Math.min(h, w / (cols * AR));
  const pw = ph * AR;
  document.documentElement.style.setProperty('--pw', pw + 'px');
  document.documentElement.style.setProperty('--ph', ph + 'px');
  document.documentElement.style.setProperty('--cols', cols);
  book.classList.toggle('spread', spread);
  book.classList.toggle('single', !spread);
  leftEl.style.display = spread ? '' : 'none';
  S.pw = pw; S.ph = ph;
}

/* ---------- pages ---------- */
function spreadPages(p) {
  if (p <= 1) return [0, 1];
  return p % 2 === 0 ? [p, p + 1] : [p - 1, p];
}

async function paintSlot(slot, n) {
  const inner = slot.querySelector('.inner');
  inner.innerHTML = '';
  if (!n || n > S.total) { slot.classList.add('empty'); return; }
  slot.classList.remove('empty');
  const page = await S.pdf.getPage(n);
  const base = page.getViewport({ scale: 1 });
  const scale = Math.min((slot.clientWidth || S.pw) / base.width, (slot.clientHeight || S.ph) / base.height);
  const vp = page.getViewport({ scale: scale * DPR });
  const canvas = document.createElement('canvas');
  canvas.width = Math.floor(vp.width); canvas.height = Math.floor(vp.height);
  const ctx = canvas.getContext('2d', { alpha: false });
  ctx.fillStyle = '#efe6d2'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  inner.appendChild(canvas);
  await page.render({ canvasContext: ctx, viewport: vp }).promise;
  const tl = document.createElement('div');
  tl.className = 'textLayer';
  tl.style.setProperty('--scale-factor', String(scale));
  inner.appendChild(tl);
  const textLayer = new pdfjsLib.TextLayer({
    textContentSource: page.streamTextContent(),
    container: tl,
    viewport: page.getViewport({ scale }),
  });
  await textLayer.render();
}

async function snapshot(n) {
  const key = n + '@' + Math.round(S.pw);
  if (S.imgs.has(key)) return S.imgs.get(key);
  const page = await S.pdf.getPage(n);
  const base = page.getViewport({ scale: 1 });
  const scale = Math.min(S.pw / base.width, S.ph / base.height);
  const vp = page.getViewport({ scale: scale * DPR });
  const c = document.createElement('canvas');
  c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
  const ctx = c.getContext('2d', { alpha: false });
  ctx.fillStyle = '#efe6d2'; ctx.fillRect(0, 0, c.width, c.height);
  await page.render({ canvasContext: ctx, viewport: vp }).promise;
  const url = c.toDataURL('image/jpeg', 0.9);
  S.imgs.set(key, url);
  if (S.imgs.size > 20) S.imgs.delete(S.imgs.keys().next().value);
  return url;
}

async function prefetch() {
  if (!S.pdf || S.anim) return;
  for (const t of [nextPage(S.page, 1), nextPage(S.page, -1)]) {
    if (!t) continue;
    const [a, b] = S.mode === 'spread' ? spreadPages(t) : [0, t];
    for (const n of [a, b]) {
      if (!n || n > S.total) continue;
      try { await snapshot(n); } catch (e) { /* ignore */ }
    }
  }
}

async function paintView() {
  const [L, R] = S.mode === 'spread' ? spreadPages(S.page) : [0, S.page];
  await Promise.all([L ? paintSlot(leftEl, L) : Promise.resolve(leftEl.classList.add('empty')), paintSlot(rightEl, R)]);
  updateUI();
  setTimeout(prefetch, 400);
}

/* ---------- page turn ---------- */
function nextPage(p, dir) {
  let t;
  if (S.mode === 'spread') t = dir > 0 ? (p === 1 ? 2 : p + 2) : (p <= 2 ? 1 : p - 2);
  else t = p + dir;
  return t >= 1 && t <= S.total ? t : null;
}

function makeSheet(front, back, left, width, origin) {
  const sheet = document.createElement('div');
  sheet.className = 'sheet';
  sheet.style.cssText = `left:${left}px;top:0;width:${width}px;height:${S.ph}px;transform-origin:${origin};`;
  sheet.innerHTML =
    `<div class="face front"><img src="${front}" alt=""></div>` +
    `<div class="face back"><img src="${back}" alt=""></div>` +
    `<div class="shade"></div>`;
  sheetLayer.appendChild(sheet);
  return sheet;
}

async function turn(dir, target) {
  const cur = S.page;
  const [cL, cR] = S.mode === 'spread' ? spreadPages(cur) : [0, cur];
  const [tL, tR] = S.mode === 'spread' ? spreadPages(target) : [0, target];
  let sheet, angle, front, back;

  if (S.mode === 'spread' && dir > 0) {
    front = await snapshot(cR); back = await snapshot(tL);
    await paintSlot(rightEl, tR);
    sheet = makeSheet(front, back, S.pw, S.pw, '0% 50%');
    angle = -180;
  } else if (S.mode === 'spread' && dir < 0) {
    front = await snapshot(cL); back = await snapshot(tR);
    await paintSlot(leftEl, tL);
    sheet = makeSheet(front, back, 0, S.pw, '100% 50%');
    angle = 180;
  } else if (dir > 0) {
    front = await snapshot(cur); back = await snapshot(target);
    await paintSlot(rightEl, target);
    sheet = makeSheet(front, back, 0, S.pw, '100% 50%');
    angle = 180;
  } else {
    front = await snapshot(cur); back = await snapshot(target);
    await paintSlot(rightEl, target);
    sheet = makeSheet(front, back, 0, S.pw, '0% 50%');
    angle = -180;
  }

  const shade = sheet.querySelector('.shade');
  const opts = { duration: 640, easing: 'cubic-bezier(.33,.02,.24,1)', fill: 'forwards' };
  const a1 = sheet.animate([{ transform: 'rotateY(0deg)' }, { transform: `rotateY(${angle}deg)` }], opts);
  shade.animate([{ opacity: 0 }, { opacity: .42, offset: .5 }, { opacity: .12 }], { duration: 640, fill: 'forwards' });
  await a1.finished;
  sheet.remove();
  S.page = target;
  if (S.mode === 'spread') await Promise.all([paintSlot(leftEl, tL), paintSlot(rightEl, tR)]);
  else await paintSlot(rightEl, target);
  updateUI();
}

async function go(dir) {
  if (S.anim || !S.pdf) return;
  const target = nextPage(S.page, dir);
  if (target === null) return;
  S.anim = true;
  try { await turn(dir, target); } catch (e) { console.error(e); S.page = target; await paintView(); }
  S.anim = false;
}

/* ---------- ui ---------- */
function updateUI() {
  counter.textContent = arNum(S.page);
  progFill.style.width = (S.page / S.total) * 100 + '%';
  btnPrev.disabled = nextPage(S.page, -1) === null;
  btnNext.disabled = nextPage(S.page, 1) === null;
  history.replaceState(null, '', '#p' + S.page);
}

function setPage(n) {
  n = Math.max(1, Math.min(S.total, n));
  if (n === S.page) return;
  S.page = n;
  paintView();
}

/* ---------- search ---------- */
const strip = (s) => s
  .normalize('NFKC')
  .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640\u200B-\u200F\uFEFF]/g, '')
  .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي').replace(/ة/g, 'ه')
  .replace(/\s+/g, ' ').trim();

let INDEX = null, indexPromise = null;
async function buildIndex() {
  if (INDEX) return INDEX;
  if (indexPromise) return indexPromise;
  indexPromise = (async () => {
    const rows = [];
    for (let n = 1; n <= S.total; n++) {
      const page = await S.pdf.getPage(n);
      const tc = await page.getTextContent();
      rows.push({ n, t: strip(tc.items.map((i) => i.str).join(' ')) });
    }
    INDEX = rows;
    return rows;
  })();
  return indexPromise;
}

const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

async function runSearch(q) {
  const box = $('searchResults');
  const nq = strip(q);
  if (nq.length < 2) { box.innerHTML = '<div class="sr-empty">اكتب كلمتين على الأقل.</div>'; return; }
  box.innerHTML = '<div class="sr-empty">بيدوّر…</div>';
  const rows = await buildIndex();
  const hits = [];
  for (const r of rows) {
    let i = r.t.indexOf(nq);
    if (i === -1) continue;
    const st = Math.max(0, i - 60), pre = r.t.slice(st, i), post = r.t.slice(i + nq.length, i + nq.length + 90);
    const head = (st > 0 ? '… ' : '') + pre.replace(/^\S*\s/, '');
    hits.push({ n: r.n, snip: head, hit: r.t.slice(i, i + nq.length), tail: post.replace(/\s\S*$/, '') + (post.length >= 90 ? ' …' : ''), at: head.length });
    if (hits.length >= 80) break;
  }
  if (!hits.length) { box.innerHTML = '<div class="sr-empty">مفيش نتائج.</div>'; return; }
  box.innerHTML = hits.map((h) => {
    return `<div class="sr" data-p="${h.n}"><b>صفحة ${arNum(h.n)}</b>${esc(h.snip)}<mark>${esc(h.hit)}</mark>${esc(h.tail)}</div>`;
  }).join('');
  box.querySelectorAll('.sr').forEach((el) => el.addEventListener('click', () => {
    closeSearch();
    setPage(+el.dataset.p);
  }));
}

function openSearch() {
  $('searchPanel').hidden = false;
  $('searchInput').focus();
}
function closeSearch() { $('searchPanel').hidden = true; }

/* ---------- events ---------- */
btnPrev.addEventListener('click', () => go(-1));
btnNext.addEventListener('click', () => go(1));
$('btnFull').addEventListener('click', () => {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen?.();
});
$('btnSearch').addEventListener('click', openSearch);
$('searchClose').addEventListener('click', closeSearch);
let tmr;
$('searchInput').addEventListener('input', (e) => { clearTimeout(tmr); tmr = setTimeout(() => runSearch(e.target.value), 260); });

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { closeSearch(); return; }
  if (!$('searchPanel').hidden) return;
  if (e.key === 'ArrowLeft' || e.key === 'PageDown' || e.key === ' ') { e.preventDefault(); go(1); }
  else if (e.key === 'ArrowRight' || e.key === 'PageUp') { e.preventDefault(); go(-1); }
  else if (e.key === 'Home') setPage(1);
  else if (e.key === 'End') setPage(S.total);
  else if (e.key === '/') { e.preventDefault(); openSearch(); }
});

let tx = 0, ty = 0, tt = 0;
stage.addEventListener('touchstart', (e) => {
  const t = e.changedTouches[0]; tx = t.clientX; ty = t.clientY; tt = Date.now();
}, { passive: true });
stage.addEventListener('touchend', (e) => {
  const t = e.changedTouches[0];
  const dx = t.clientX - tx, dy = t.clientY - ty;
  if (Date.now() - tt < 700 && Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.4) go(dx < 0 ? 1 : -1);
}, { passive: true });

document.querySelector('.prog').addEventListener('click', (e) => {
  const r = e.currentTarget.getBoundingClientRect();
  const f = 1 - (e.clientX - r.left) / r.width; // RTL: right end = start
  setPage(Math.round(f * S.total));
});

let rz;
window.addEventListener('resize', () => {
  clearTimeout(rz);
  rz = setTimeout(async () => {
    const before = S.mode;
    metrics();
    if (before !== S.mode || !S.pw) { S.imgs.clear(); await paintView(); }
  }, 160);
});

/* ---------- boot ---------- */
(async function boot() {
  metrics();
  const task = pdfjsLib.getDocument({ url: 'book.pdf', cMapUrl: './vendor/cmaps/', cMapPacked: true });
  task.onProgress = (p) => {
    if (!p.total) return;
    const pct = Math.min(100, Math.round((p.loaded / p.total) * 100));
    ldFill.style.width = pct + '%';
    ldPct.textContent = arNum(pct) + '٪';
  };
  try {
    S.pdf = await task.promise;
  } catch (err) {
    console.error(err);
    loader.innerHTML = '<div class="ld-title">مش قادر أفتح الكتاب</div>' +
      '<div class="ld-sub">متصفحك يمكن قديم شوية. جرّب تحدّثه، أو نزّل نسخة الـPDF.</div>' +
      '<div class="ld-sub"><a href="book.pdf" style="color:#c2a068">تنزيل الـPDF</a></div>';
    return;
  }
  S.total = S.pdf.numPages;
  const m = /#p(\d+)/.exec(location.hash);
  S.page = m ? Math.max(1, Math.min(S.total, +m[1])) : 1;
  if (S.mode === 'spread' && S.page > 1 && S.page % 2 === 1) S.page -= 1;
  await paintView();
  loader.classList.add('gone');
  setTimeout(() => loader.remove(), 600);
})();
