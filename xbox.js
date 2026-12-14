/* Beltopolis — Xbox / TV edition: controller layer (Gamepad API, standard Xbox mapping).
   Loaded after game.js. Everything works with a controller only; mouse/touch still work too.

   MAP                                   PANEL / POPUPS
   Left stick / D-pad  move cursor       D-pad / Left stick  move highlight
   Right stick         pan the map       A   press            B  back / close
   LT / RT             zoom out / in     Right stick          scroll
   A  build / open what's under cursor   LB / RB              switch panel tab
   B  cancel / close panel               View                 back to the map
   X  My Buildings   Y  jump to Hub
   LB / RB  panel tabs (Build, Rebirth, Style, Recipes, Menu)
   Menu  open Menu   View  go to the side panel   L3  whole map   R3  resource names
   Keyboard (for testing): arrows, Enter=A, Esc/Backspace=B, X, Y, Q/E=LB/RB, -/= zoom, Tab=View, M=Menu */
(() => {
'use strict';
const AF = window.AF, XB = window.BELTO_XBOX || {};
if (!AF) return;
const html = document.documentElement, $ = id => document.getElementById(id);
const sheetWrap = $('sheetWrap'), sheet = $('sheet');
if (XB.unlock === 'free' || !window.BeltoStore) html.classList.add('xb-free');

// ---------- small helpers ----------
const now = () => performance.now();
function zf(){ const c = $('cv'); const w = c.offsetWidth; return w ? c.getBoundingClientRect().width / w : (XB.zoom || 1); } // visual px per layout px
function vis(el){
  if (!el || !el.isConnected) return false;
  const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return false;
  const cs = getComputedStyle(el); if (cs.visibility === 'hidden' || cs.display === 'none') return false;
  for (let e = el; e && e !== document.body; e = e.parentElement){ const c = getComputedStyle(e); if (c.display === 'none' || c.visibility === 'hidden' || +c.opacity < 0.05) return false; if (e.hidden) return false; }
  return true;
}
const glyph = (k, cls) => '<span class="pg ' + (cls || k.toLowerCase()) + '">' + k + '</span>';
function sfx(n){ try { AF.sfx(n); } catch(e){} }

// ---------- one purple button colour that shifts with each Ascension ----------
const ASC_BTN = ['#6c5ce7','#8e44ad','#4c6ef5','#ae3ec9','#5f3dc4','#7950f2','#9c36b5','#3b5bdb','#862e9c','#6741d9']; // purple family only, never green
function shade(hex, f){ const n = parseInt(hex.slice(1), 16), r = n >> 16, g = n >> 8 & 255, b = n & 255, m = v => Math.max(0, Math.min(255, Math.round(v * f))); return '#' + ((1 << 24) | (m(r) << 16) | (m(g) << 8) | m(b)).toString(16).slice(1); }
let lastAsc = -1;
function curAsc(){ try { return (AF.S && AF.S.asc) | 0; } catch(e){ return 0; } }
function syncBtnColor(){
  const a = curAsc(); if (a === lastAsc) return; lastAsc = a;
  const c = ASC_BTN[a % ASC_BTN.length]; html.style.setProperty('--btn', c); html.style.setProperty('--btn2', shade(c, 0.78));
}
XB.syncBtnColor = syncBtnColor;

// ---------- UI elements ----------
const focusRing = document.createElement('div'); focusRing.id = 'padFocus'; document.body.appendChild(focusRing);
const cursorEl = document.createElement('div'); cursorEl.id = 'padCursor'; cursorEl.innerHTML = '<div class="pc-box"></div><div class="pc-tip"></div>'; document.body.appendChild(cursorEl);
const hintsEl = document.createElement('div'); hintsEl.id = 'padHints'; document.body.appendChild(hintsEl);
const startEl = document.createElement('div'); startEl.id = 'padStart'; startEl.innerHTML = '🎮 Controller ready — ' + glyph('A') + ' build · ' + glyph('LB','sh') + glyph('RB','sh') + ' panels · ' + glyph('☰','st') + ' menu'; startEl.style.display = 'none'; document.body.appendChild(startEl);
function badge(el, k, cls){ if (!el || el.querySelector(':scope > .padg')) return; const s = document.createElement('span'); s.className = 'padg ' + (cls || ''); s.innerHTML = glyph(k, cls && cls.indexOf('sh') >= 0 ? 'sh' : (k.length === 1 && /[ABXY]/.test(k) ? k.toLowerCase() : 'st')); el.appendChild(s); }
function addBadges(){
  badge($('bBld'), 'X'); badge($('bHub'), 'Y'); badge($('bMap'), 'L3', 'sh');
  const tabs = document.querySelector('#dock .dk-tabs');
  if (tabs && !tabs.querySelector('.padg.lb')){ const l = document.createElement('span'); l.className = 'padg lb'; l.innerHTML = glyph('LB','sh'); const r = document.createElement('span'); r.className = 'padg rb'; r.innerHTML = glyph('RB','sh'); tabs.appendChild(l); tabs.appendChild(r); }
  badge(document.querySelector('#dock .dk-tab[data-t=menu]'), '☰', 'st');
}
addBadges();

// ---------- state ----------
const P = {
  mode: 'map',          // 'map' | 'panel' | 'modal'
  active: false,        // a controller (or the keyboard mapping) has been used
  focus: null, focusSig: null, focusRect: null,
  cx: null, cy: null,   // map cursor in world tiles (float)
  prev: [], held: {}, rep: {}, lastT: now(), modalEl: null, lastSheetOpen: false,
  kb: { buttons: new Array(17).fill(0), axes: [0,0,0,0] },
};
XB.pad = P;
const BTN = { A:0, B:1, X:2, Y:3, LB:4, RB:5, LT:6, RT:7, VIEW:8, MENU:9, L3:10, R3:11, UP:12, DOWN:13, LEFT:14, RIGHT:15 };

function activate(){
  if (P.active) return; P.active = true; html.classList.add('pad');
  startEl.style.display = ''; setTimeout(() => startEl.classList.add('hide'), 4500); setTimeout(() => { startEl.style.display = 'none'; }, 5200);
  try { AF.unlockAudio(); } catch(e){}
  if (P.cx == null) centerCursor();
}
function centerCursor(){
  try { const [wx, wy] = AF.toWorld(AF.W / 2, AF.H / 2); P.cx = wx; P.cy = wy; } catch(e){ P.cx = 40; P.cy = 40; }
}

// ---------- which layer has the controller? ----------
const MODAL_IDS = ['iapScreen','celebrate','daily','fullPop','legendPop','packPop','medalPop','medalView','photoPrev'];
function topModal(){
  if (document.body.classList.contains('photo-mode')){ const pb = $('photoBar'); if (pb && vis(pb)) return pb; }
  let best = null, bz = -1;
  const list = MODAL_IDS.map($).filter(Boolean);
  document.querySelectorAll('body > [role=dialog].show').forEach(e => { if (!list.includes(e)) list.push(e); });
  for (const el of list){
    if (!el.classList.contains('show') && el.id !== 'photoPrev') continue;
    if (el.id === 'photoPrev' && !el.classList.contains('show') && !el.classList.contains('open')) continue;
    if (!vis(el)) continue;
    const z = +getComputedStyle(el).zIndex || 0; if (z >= bz){ bz = z; best = el; }
  }
  return best;
}
const sheetOpen = () => sheetWrap.classList.contains('open');

// ---------- focusable elements ----------
const FOCUS_SEL = 'button,a[href],input,select,textarea,[role=button],[data-a],[data-c],[data-t],[data-iap],[data-slot] [data-s],[onclick],[tabindex]:not([tabindex="-1"])';
function clickableish(el){
  if (el.matches(FOCUS_SEL)) return true;
  if (el.onclick || el.onpointerdown || el.onpointerup) return true;
  return getComputedStyle(el).cursor === 'pointer';
}
function focusables(scope){
  if (!scope) return [];
  const out = [];
  const all = scope.querySelectorAll('*');
  for (const el of all){
    if (el.closest('.padg')) continue;
    if (el.disabled || el.getAttribute('aria-disabled') === 'true' || el.getAttribute('aria-hidden') === 'true') continue;
    if (!clickableish(el)) continue;
    // keep the outermost clickable (a card's inner spans are part of the card)… unless it is a real control inside it
    const anc = el.parentElement && el.parentElement.closest(FOCUS_SEL);
    if (anc && scope.contains(anc) && anc !== scope && !el.matches('button,a[href],input,select,[data-a],[data-s],[data-iap]')) continue;
    if (!el.matches(FOCUS_SEL)){ // cursor:pointer inheritance: only take it if the parent isn't pointer too
      const p = el.parentElement; if (p && scope.contains(p) && p !== scope && getComputedStyle(p).cursor === 'pointer') continue;
    }
    if (el.id === 'xpBar' || el.classList.contains('grab')) { /* still allow xpBar: opens medals */ }
    if (!vis(el)) continue;
    out.push(el);
  }
  return out;
}
function scopeEl(){
  if (P.mode === 'modal') return P.modalEl;
  if (P.mode === 'panel') return $('dock');
  return null;
}
function baseSig(el){ return [el.tagName, el.id || '', el.dataset.a || '', el.dataset.c || '', el.dataset.t || '', el.dataset.s || '', el.dataset.iap || '', (el.closest('[data-slot]') || {dataset:{}}).dataset.slot || '', (el.textContent || '').trim().slice(0, 24)].join('|'); }
function sigOf(el){
  if (!el) return null;
  const b = baseSig(el), sc = scopeEl();
  let i = 0; if (sc){ for (const e of focusables(sc)){ if (e === el) break; if (baseSig(e) === b) i++; } }
  return b + '#' + i;
}
function setFocus(el, noScroll){
  P.focus = el; P.focusSig = sigOf(el);
  if (el){
    P.focusRect = el.getBoundingClientRect();
    if (!noScroll) try { el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch(e){}
  }
  drawFocus();
}
function defaultFocus(scope){
  const f = focusables(scope); if (!f.length) return null;
  const inSheet = f.filter(e => sheet.contains(e));
  const pool = (P.mode === 'panel' && inSheet.length) ? inSheet : f;
  const isPrimary = e => e.classList.contains('btn') && !e.classList.contains('gray') && !e.classList.contains('red') && !/cancel|close|later|not now/i.test(e.textContent);
  const pref = pool.find(e => (/^(buy|spin|ok|claim|collect|go|rb)$/.test(e.dataset.a || '') || e.dataset.c === 'go') && e.getBoundingClientRect().top < innerHeight);
  if (pref) return pref;
  if (P.mode === 'panel' && !inSheet.length){ const t = scope.querySelector('.dk-tab.on'); if (t) return t; }
  return pool.find(e => isPrimary(e) && e.getBoundingClientRect().top < innerHeight) || pool.find(e => !e.classList.contains('grab')) || pool[0];
}
function refindFocus(){
  const sc = scopeEl(); if (!sc) return null;
  if (P.focus && P.focus.isConnected && sc.contains(P.focus) && vis(P.focus)) return P.focus;
  const f = focusables(sc); if (!f.length) return null;
  let pick = null;
  if (P.focusSig){ const k = P.focusSig.lastIndexOf('#'), b = P.focusSig.slice(0, k), n = +P.focusSig.slice(k + 1); const same = f.filter(e => baseSig(e) === b); pick = same[Math.min(n, same.length - 1)] || null; }
  if (!pick && P.focusRect){ const cx = P.focusRect.left + P.focusRect.width / 2, cy = P.focusRect.top + P.focusRect.height / 2; let bd = Infinity; for (const e of f){ const r = e.getBoundingClientRect(), d = Math.hypot(r.left + r.width / 2 - cx, r.top + r.height / 2 - cy); if (d < bd){ bd = d; pick = e; } } }
  return pick || defaultFocus(sc);
}
function moveFocus(dx, dy){
  const sc = scopeEl(); if (!sc) return;
  const cur = refindFocus(); if (!cur){ setFocus(defaultFocus(sc)); return; }
  const f = focusables(sc), a = cur.getBoundingClientRect(), ax = a.left + a.width / 2, ay = a.top + a.height / 2;
  let best = null, bs = Infinity;
  for (const e of f){
    if (e === cur || e.contains(cur) || cur.contains(e)) continue;
    const b = e.getBoundingClientRect(), bx = b.left + b.width / 2, by = b.top + b.height / 2;
    // must lie in the pressed direction (edge-based so side-by-side buttons work)
    let main, cross;
    if (dx){ main = dx > 0 ? b.left - a.right + (bx - ax) * 0.02 : a.left - b.right + (ax - bx) * 0.02; if ((dx > 0 ? bx <= ax + 2 : bx >= ax - 2)) continue; cross = Math.max(0, Math.max(a.top, b.top) - Math.min(a.bottom, b.bottom)) > 0 ? Math.abs(by - ay) : 0; cross = Math.abs(by - ay) - Math.min(a.height, b.height) / 2; cross = Math.max(0, cross); }
    else { main = dy > 0 ? b.top - a.bottom : a.top - b.bottom; if ((dy > 0 ? by <= ay + 2 : by >= ay - 2)) continue; cross = Math.max(0, Math.abs(bx - ax) - Math.min(a.width, b.width) / 2); }
    const s = Math.max(-4, main) + cross * 2.2;
    if (s < bs){ bs = s; best = e; }
  }
  if (best){ setFocus(best); sfx('click'); }
  else if (dy){ // nothing further: scroll the panel so off-screen items come into view
    const scr = scrollerOf(cur); if (scr){ scr.scrollTop += dy * 120; }
  }
}
function scrollerOf(el){
  for (let e = el; e && e !== document.body; e = e.parentElement){ const cs = getComputedStyle(e); if (/(auto|scroll)/.test(cs.overflowY) && e.scrollHeight > e.clientHeight + 4) return e; }
  const s = P.mode === 'modal' ? P.modalEl : sheet; return s;
}
function press(el){
  if (!el) return;
  if (el.tagName === 'INPUT' && (el.type === 'checkbox' || el.type === 'radio')){ el.click(); return; }
  if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA'){ el.focus(); return; }
  try {
    const r = el.getBoundingClientRect(), o = { bubbles: true, cancelable: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, pointerId: 77, pointerType: 'mouse', isPrimary: true, button: 0 };
    el.dispatchEvent(new PointerEvent('pointerdown', o)); el.dispatchEvent(new PointerEvent('pointerup', o));
  } catch(e){}
  el.click();
}
function adjustRange(el, dir){ const st = +el.step || 1; el.value = Math.max(+el.min || 0, Math.min(+el.max || 100, +el.value + dir * st)); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); }
function backIn(scope){
  // the layer's own close / cancel control, else Escape / closeSheet
  const f = focusables(scope);
  const pick = f.find(e => /^(x|close|cancel|later|no|ok)$/i.test(e.dataset.a || '')) || f.find(e => e.dataset.c === 'go') ||
               f.find(e => /^\s*(✕|×|x|close|cancel|not now|later|maybe later|ok|okay|got it|continue|done|back|collect|nice!?|awesome!?)\s*!?\s*$/i.test(e.textContent || ''));
  if (pick){ press(pick); return true; }
  return false;
}

// ---------- drawing ----------
function drawFocus(){
  const el = P.mode === 'map' ? null : P.focus;
  if (!P.active || !el || !el.isConnected){ focusRing.classList.remove('on'); return; }
  const r = el.getBoundingClientRect(), z = zf(), pad = 3;
  focusRing.style.left = (r.left - pad) / z + 'px'; focusRing.style.top = (r.top - pad) / z + 'px';
  focusRing.style.width = (r.width + pad * 2) / z + 'px'; focusRing.style.height = (r.height + pad * 2) / z + 'px';
  const br = getComputedStyle(el).borderRadius; focusRing.style.borderRadius = (br && br !== '0px') ? br : '10px';
  focusRing.classList.add('on');
}
function cursorTip(tx, ty){
  try {
    const p = AF.pickAt(tx + 0.5, ty + 0.5);
    if (!AF.S || !AF.S.hub) return glyph('A') + ' Place Main Hub';
    if (AF.R.moveHub) return glyph('A') + ' Move Hub here · ' + glyph('B') + ' cancel';
    if (AF.R.placeLand || AF.R.moveLand) return glyph('A') + ' Place here · ' + glyph('B') + ' cancel';
    if (AF.R.multi) return glyph('A') + ' Select · ' + glyph('B') + ' done';
    if (AF.cam.z < 14) return glyph('A') + ' Zoom in';
    if (p && p.b){ const B = AF.BUILDINGS[p.b.type]; return glyph('A') + ' ' + (B ? B.name : 'Open'); }
    if (p && p.res){ const tv = AF.terr[AF.idx(p.res[0], p.res[1])], R0 = AF.RES[tv]; return glyph('A') + ' Build on ' + (R0 ? R0.name : 'resource'); }
    const tv = AF.terr[AF.idx(tx, ty)]; if (tv === 1) return 'Water';
    return glyph('A') + ' Build';
  } catch(e){ return ''; }
}
let tipKey = '';
function drawCursor(){
  if (!P.active || P.cx == null || document.body.classList.contains('photo-mode')){ cursorEl.classList.remove('on'); return; }
  const tx = Math.floor(P.cx), ty = Math.floor(P.cy);
  const [sx, sy] = AF.toScreen(tx, ty), z = zf(), s = AF.cam.z, R = AF.R;
  const L = (R.cl || 0) + sx, T = (R.ct || 0) + sy;
  cursorEl.style.left = L / z + 'px'; cursorEl.style.top = T / z + 'px'; cursorEl.style.width = s / z + 'px'; cursorEl.style.height = s / z + 'px';
  cursorEl.style.opacity = P.mode === 'map' ? '1' : '.45';
  const tip = P.mode === 'map' ? cursorTip(tx, ty) : '';
  if (tip !== tipKey){ tipKey = tip; cursorEl.querySelector('.pc-tip').innerHTML = tip; }
  cursorEl.classList.add('on');
}
let hintKey = '';
function drawHints(){
  if (!P.active){ hintsEl.classList.remove('on'); return; }
  let h;
  const it = (g, t) => '<span class="ph">' + g + t + '</span>';
  if (P.mode === 'map'){
    h = it(glyph('L','st') + '', 'Move') + it(glyph('A'), 'Build / Open') + it(glyph('B'), 'Back') + it(glyph('X'), 'Buildings') + it(glyph('Y'), 'Hub') +
        it(glyph('LT','sh') + glyph('RT','sh'), 'Zoom') + it(glyph('R','st'), 'Pan') + it(glyph('LB','sh') + glyph('RB','sh'), 'Panels') + it(glyph('⧉','st'), 'Side panel') + it(glyph('☰','st'), 'Menu');
  } else {
    h = it(glyph('✥','st'), 'Move') + it(glyph('A'), 'Select') + it(glyph('B'), 'Back') + it(glyph('R','st'), 'Scroll') + (P.mode === 'panel' ? it(glyph('LB','sh') + glyph('RB','sh'), 'Tabs') + it(glyph('⧉','st'), 'Map') : '');
  }
  if (h !== hintKey){ hintKey = h; hintsEl.innerHTML = h; }
  hintsEl.classList.add('on');
}

// ---------- mode switching ----------
function setMode(m, focusEl){
  if (m !== P.mode){ P.mode = m; }
  if (m === 'map'){ P.focus = null; }
  else setFocus(focusEl || defaultFocus(scopeEl()));
  drawFocus();
}
function syncLayers(){
  const md = topModal();
  if (md){ if (P.mode !== 'modal' || P.modalEl !== md){ P.modalEl = md; P.prevMode = P.mode === 'modal' ? P.prevMode : P.mode; setMode('modal'); } }
  else if (P.mode === 'modal'){ P.modalEl = null; setMode(sheetOpen() ? 'panel' : (P.prevMode === 'panel' && sheetOpen() ? 'panel' : 'map')); }
  const so = sheetOpen();
  if (so && !P.lastSheetOpen && P.mode === 'map' && P.active) setMode('panel');
  if (!so && P.lastSheetOpen && P.mode === 'panel') setMode('map');
  P.lastSheetOpen = so;
  if (P.mode !== 'map'){ const f = refindFocus(); if (f !== P.focus) setFocus(f, true); }
}

// ---------- map actions ----------
function canvasBox(){ const [t, b] = (AF.hudInsets ? AF.hudInsets() : [0, 0]); return { x0: 0, y0: t, x1: AF.W, y1: AF.H - b }; }
function follow(){
  if (P.cx == null) return;
  const cam = AF.cam, z = cam.z, bx = canvasBox(), m = Math.min(140, (bx.x1 - bx.x0) * 0.18), my = Math.min(110, (bx.y1 - bx.y0) * 0.18);
  const [sx, sy] = AF.toScreen(P.cx, P.cy);
  let dx = 0, dy = 0;
  if (sx < bx.x0 + m) dx = sx - (bx.x0 + m); else if (sx > bx.x1 - m) dx = sx - (bx.x1 - m);
  if (sy < bx.y0 + my) dy = sy - (bx.y0 + my); else if (sy > bx.y1 - my) dy = sy - (bx.y1 - my);
  if (dx || dy){ AF.R.zoomAnim = null; cam.x += dx / z; cam.y += dy / z; AF.clampCam(); }
  // clamp the cursor to the map and to what the camera can show
  P.cx = Math.max(0.01, Math.min(AF.MAP_W - 0.01, P.cx)); P.cy = Math.max(0.01, Math.min(AF.MAP_H - 0.01, P.cy));
  const [wx0, wy0] = AF.toWorld(bx.x0 + 4, bx.y0 + 4), [wx1, wy1] = AF.toWorld(bx.x1 - 4, bx.y1 - 4);
  P.cx = Math.max(wx0, Math.min(wx1, P.cx)); P.cy = Math.max(wy0, Math.min(wy1, P.cy));
}
function zoomBy(f){
  const cam = AF.cam; AF.R.zoomAnim = null;
  const [sx, sy] = AF.toScreen(P.cx, P.cy);
  const [wx, wy] = AF.toWorld(sx, sy); cam.z *= f; AF.clampCam(); const [wx2, wy2] = AF.toWorld(sx, sy); cam.x += wx - wx2; cam.y += wy - wy2; AF.clampCam();
}
function mapA(){
  if (P.cx == null) centerCursor();
  const tx = Math.floor(P.cx), ty = Math.floor(P.cy);
  const [sx, sy] = AF.toScreen(tx + 0.5, ty + 0.5);
  AF.tap(sx, sy);
  // tap() may zoom in first at tiny scale; keep the cursor where it was
}
function mapB(){
  const R = AF.R;
  if (R.moveHub){ try { AF.cancelHubMove(); } catch(e){} return; }
  if (R.placeLand || R.moveLand){ // finish/cancel landmark placement the way the game's own bar does
    const bar = document.querySelector('#multibar [data-a=x], #landBar [data-a=x]'); if (bar){ press(bar); return; }
  }
  if (R.multi){ try { AF.exitMulti(); } catch(e){} return; }
  const mb = $('multibar'); if (mb && vis(mb)){ const x = mb.querySelector('[data-a=x],[data-a=done],.btn'); if (x){ press(x); return; } }
  if (sheetOpen()){ AF.closeSheet(); return; }
}
function tab(dir){
  const tabs = [...document.querySelectorAll('#dock .dk-tab')]; if (!tabs.length) return;
  let i = tabs.findIndex(t => t.classList.contains('on')); if (i < 0) i = 0;
  const n = tabs[(i + dir + tabs.length) % tabs.length];
  press(n);
  setTimeout(() => { setMode('panel'); }, 30);
}

// ---------- input ----------
function readPad(){
  let pads = []; try { pads = navigator.getGamepads ? [...navigator.getGamepads()].filter(p => p && p.connected !== false) : []; } catch(e){}
  const p = pads.find(p => p.mapping === 'standard') || pads[0];
  const b = new Array(17).fill(0), a = [0, 0, 0, 0];
  if (p){ for (let i = 0; i < Math.min(17, p.buttons.length); i++){ const v = p.buttons[i]; b[i] = typeof v === 'object' ? (v.pressed ? Math.max(0.6, v.value || 1) : (v.value || 0)) : v; } for (let i = 0; i < Math.min(4, p.axes.length); i++) a[i] = p.axes[i] || 0; }
  for (let i = 0; i < 17; i++) b[i] = Math.max(b[i], P.kb.buttons[i]);
  for (let i = 0; i < 4; i++) if (Math.abs(P.kb.axes[i]) > Math.abs(a[i])) a[i] = P.kb.axes[i];
  return { b, a, any: !!p };
}
const dz = (v, d) => Math.abs(v) < d ? 0 : (v - Math.sign(v) * d) / (1 - d);
function repeatDir(key, on, t){
  if (!on){ delete P.rep[key]; return false; }
  const r = P.rep[key];
  if (!r){ P.rep[key] = { next: t + 340 }; return true; }
  if (t >= r.next){ r.next = t + 95; return true; }
  return false;
}
function frame(){
  requestAnimationFrame(frame);
  const t = now(), dt = Math.min(0.05, (t - P.lastT) / 1000); P.lastT = t;
  const { b, a } = readPad();
  const down = i => b[i] > 0.5, hit = i => b[i] > 0.5 && !(P.prev[i] > 0.5);
  const anyInput = b.some(v => v > 0.5) || a.some(v => Math.abs(v) > 0.35);
  if (anyInput && !P.active){ activate(); P.prev = b.slice(); return; }
  if (!P.active){ P.prev = b.slice(); return; }
  syncBtnColor();
  syncLayers();

  // directions: D-pad, or left stick as a digital direction in menus
  const lx = dz(a[0], 0.22), ly = dz(a[1], 0.22), rx = dz(a[2], 0.2), ry = dz(a[3], 0.2);
  const dU = down(BTN.UP), dD = down(BTN.DOWN), dL = down(BTN.LEFT), dR = down(BTN.RIGHT);
  const sU = a[1] < -0.55, sD = a[1] > 0.55, sL = a[0] < -0.55, sR = a[0] > 0.55;

  if (hit(BTN.LB)) tab(-1);
  if (hit(BTN.RB)) tab(1);

  if (P.mode === 'map'){
    if (P.cx == null) centerCursor();
    // D-pad: one tile per step
    if (repeatDir('U', dU, t)) P.cy = Math.floor(P.cy) - 0.5;
    if (repeatDir('D', dD, t)) P.cy = Math.floor(P.cy) + 1.5;
    if (repeatDir('L', dL, t)) P.cx = Math.floor(P.cx) - 0.5;
    if (repeatDir('R', dR, t)) P.cx = Math.floor(P.cx) + 1.5;
    // left stick: smooth cursor (screen speed, so it feels the same at every zoom)
    if (lx || ly){ const sp = 520 * dt / AF.cam.z, mag = Math.hypot(lx, ly), k = sp * (0.35 + 0.65 * mag * mag) / Math.max(mag, 1e-6); P.cx += lx * k * mag; P.cy += ly * k * mag; }
    // right stick: pan camera (cursor rides along)
    if (rx || ry){ const sp = 900 * dt / AF.cam.z; AF.R.zoomAnim = null; AF.cam.x += rx * sp; AF.cam.y += ry * sp; P.cx += rx * sp; P.cy += ry * sp; AF.clampCam(); }
    // triggers: zoom
    const lt = b[BTN.LT], rt = b[BTN.RT];
    if (rt > 0.1) zoomBy(Math.pow(1 + 1.6 * rt, dt * 2.2));
    if (lt > 0.1) zoomBy(1 / Math.pow(1 + 1.6 * lt, dt * 2.2));
    follow();
    if (hit(BTN.A)){ sfx('click'); mapA(); }
    if (hit(BTN.B)) mapB();
    if (hit(BTN.X)){ const e = $('bBld'); if (e) press(e); }
    if (hit(BTN.Y)){ const e = $('bHub'); if (e) press(e); setTimeout(() => { const hb = AF.S && AF.S.hub; if (hb){ P.cx = hb.x + 1.5; P.cy = hb.y + 1.5; } }, 40); }
    if (hit(BTN.L3)){ const e = $('bMap'); if (e) press(e); }
    if (hit(BTN.R3)){ const e = $('aaToggle'); if (e) press(e); }
    if (hit(BTN.VIEW)) setMode('panel');
    if (hit(BTN.MENU)){ const e = document.querySelector('#dock .dk-tab[data-t=menu]'); if (e){ press(e); setTimeout(() => setMode('panel'), 30); } }
  } else {
    const sc = scopeEl();
    const f = refindFocus(); if (f !== P.focus) setFocus(f, true);
    const isRange = P.focus && P.focus.tagName === 'INPUT' && P.focus.type === 'range';
    if (repeatDir('U', dU || sU, t)) moveFocus(0, -1);
    if (repeatDir('D', dD || sD, t)) moveFocus(0, 1);
    if (repeatDir('L', dL || sL, t)) isRange ? adjustRange(P.focus, -1) : moveFocus(-1, 0);
    if (repeatDir('R', dR || sR, t)) isRange ? adjustRange(P.focus, 1) : moveFocus(1, 0);
    if (ry){ const s = scrollerOf(P.focus || sc); if (s) s.scrollTop += ry * 900 * dt; }
    if (hit(BTN.A) && P.focus){ const el = P.focus; press(el); setTimeout(() => { syncLayers(); const g = refindFocus(); setFocus(g, true); }, 60); }
    if (hit(BTN.B)){
      if (P.mode === 'modal'){ if (!backIn(P.modalEl)){ try { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); } catch(e){} } }
      else if (sheetOpen()){ AF.closeSheet(); setMode('map'); }
      else setMode('map');
    }
    if (hit(BTN.VIEW) && P.mode === 'panel') setMode('map');
    if (hit(BTN.MENU) && P.mode === 'panel'){ const e = document.querySelector('#dock .dk-tab[data-t=menu]'); if (e && !e.classList.contains('on')){ press(e); setTimeout(() => setMode('panel'), 30); } else { AF.closeSheet(); setMode('map'); } }
    if (hit(BTN.X) && P.mode === 'panel'){ const e = $('bBld'); if (e){ press(e); setTimeout(() => setMode('panel'), 30); } }
    if (hit(BTN.Y) && P.mode === 'panel'){ AF.closeSheet(); setMode('map'); const e = $('bHub'); if (e) press(e); }
  }
  drawFocus(); drawCursor(); drawHints();
  P.prev = b.slice();
}
requestAnimationFrame(frame);
addEventListener('gamepadconnected', () => { activate(); });

// keyboard mapping (testing on a PC, or a keyboard plugged into the Xbox)
const KEYMAP = { ArrowUp: BTN.UP, ArrowDown: BTN.DOWN, ArrowLeft: BTN.LEFT, ArrowRight: BTN.RIGHT, Enter: BTN.A, ' ': BTN.A, Escape: BTN.B, Backspace: BTN.B, GamepadA: BTN.A, GamepadB: BTN.B, x: BTN.X, y: BTN.Y, q: BTN.LB, e: BTN.RB, '-': BTN.LT, '=': BTN.RT, Tab: BTN.VIEW, m: BTN.MENU };
function kbHandler(down){ return ev => {
  const k = ev.key && ev.key.length === 1 ? ev.key.toLowerCase() : ev.key;
  if (ev.target && /^(INPUT|TEXTAREA|SELECT)$/.test(ev.target.tagName) && ev.target.type !== 'range' && k !== 'Escape') return;
  if (!(k in KEYMAP)) return;
  ev.preventDefault(); ev.stopImmediatePropagation();
  P.kb.buttons[KEYMAP[k]] = down ? 1 : 0;
}; }
addEventListener('keydown', kbHandler(true), true); addEventListener('keyup', kbHandler(false), true);
addEventListener('blur', () => { P.kb.buttons.fill(0); });
// mouse / touch takes over again: hide the controller visuals until the pad is used
addEventListener('pointerdown', e => { if (e.isTrusted && e.pointerType !== '' && P.active && !e.__pad){ P.active = false; html.classList.remove('pad'); focusRing.classList.remove('on'); cursorEl.classList.remove('on'); hintsEl.classList.remove('on'); P.mode = 'map'; } }, true);
// B on Edge can still mean browser Back if gamepad emulation is unavailable: keep the game on screen
try { history.pushState({ belto: 1 }, ''); addEventListener('popstate', () => { history.pushState({ belto: 1 }, ''); P.kb.buttons[BTN.B] = 1; setTimeout(() => { P.kb.buttons[BTN.B] = 0; }, 90); }); } catch(e){}

XB.ready = true;
})();
