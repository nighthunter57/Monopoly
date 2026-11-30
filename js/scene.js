/* Coog Estates — 3D board scene: camera, standing character pieces, and tumbling dice.
 * Everything is CSS 3D transforms on real DOM, so the board stays clickable and accessible. */
(function () {
  'use strict';
  const D = window.CoogData;

  // Cube rotation [rotateX, rotateY] that turns face v toward the board's normal (up).
  const ORIENT = { 1: [0, 0], 2: [-90, 0], 3: [0, -90], 4: [0, 90], 5: [90, 0], 6: [0, 180] };
  const TILT = 40;

  let board = null, layer = null, cubes = [], shadows = [];
  const last = {};            // pid -> {x, y} current resting position in board px
  let rest = [null, null];    // per die: {x, y, zr, v}
  let camera = { mode: '3d', spin: 0 };

  const rand = (a, b) => a + Math.random() * (b - a);
  const T = (p) => `translate3d(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px, 0)`;

  /* ---------- characters ---------- */
  function shade(hex, f) {
    const n = parseInt(hex.slice(1), 16);
    const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.round(f < 0 ? v * (1 + f) : v + (255 - v) * f));
    return '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
  }
  const EMBLEM = {
    circle: '<circle cx="32" cy="70" r="8"/>',
    square: '<rect x="24.5" y="62.5" width="15" height="15" rx="2.5"/>',
    diamond: '<path d="M32 61 41 70 32 79 23 70z"/>',
    hexagon: '<path d="M27.5 62h9l4.5 8-4.5 8h-9L23 70z"/>',
    shield: '<path d="M32 61.5 40 64v5.6c0 4.5-3.4 7.6-8 8.9-4.6-1.3-8-4.4-8-8.9V64z"/>',
    triangle: '<path d="M32 61 41.5 78h-19z"/>',
  };
  function accessory(k, c, dk) {
    switch (k) {
      case 0: return `<path d="M10 22 32 12.5 54 22 32 31.5z" fill="#1c1917"/><path d="M22 25.5h20v6.5c-6 3-14 3-20 0z" fill="#1c1917"/><path d="M47 23.5v10" stroke="#f6be00" stroke-width="2"/><circle cx="47" cy="35" r="2.4" fill="#f6be00"/>`;
      case 1: return `<path d="M15.5 32C15.5 13 48.5 13 48.5 32z" fill="${c}" stroke="${dk}" stroke-width="1.6"/><rect x="14" y="28.5" width="36" height="7" rx="3.5" fill="${dk}"/><circle cx="32" cy="14.5" r="4.5" fill="#fff" stroke="${dk}" stroke-width="1.2"/>`;
      case 2: return `<path d="M17.5 21C14 23 16 29 21 29h22c5 0 7-6 3.5-8C40 15 24 15 17.5 21z" fill="#3b2a20"/><path d="M14 39C14 13 50 13 50 39" fill="none" stroke="#1c1917" stroke-width="4" stroke-linecap="round"/><rect x="9.5" y="33" width="9" height="13" rx="3.5" fill="${c}" stroke="#1c1917" stroke-width="1.6"/><rect x="45.5" y="33" width="9" height="13" rx="3.5" fill="${c}" stroke="#1c1917" stroke-width="1.6"/>`;
      case 3: return `<path d="M16.5 31C16.5 14 47.5 14 47.5 31z" fill="${c}" stroke="${dk}" stroke-width="1.6"/><path d="M38 28.5c8-.8 16 .6 19 4.5H38z" fill="${dk}"/><circle cx="32" cy="16.5" r="2" fill="${dk}"/>`;
      case 4: return `<path d="M15 37c-2-19 36-19 34 0-4-9-30-9-34 0z" fill="#6b4226"/><path d="M15 37c-1 6 1 11 3 13M49 37c1 6-1 11-3 13" stroke="#6b4226" stroke-width="4" stroke-linecap="round" fill="none"/><path d="M38 19.5l9-6.5v13zM38 19.5l-9-6.5v13z" fill="${c}" stroke="${dk}" stroke-width="1.4" stroke-linejoin="round"/><circle cx="38" cy="19.5" r="2.6" fill="${dk}"/>`;
      default: return `<path d="M16.5 30c2-17 29-17 31 0-6-6-25-6-31 0z" fill="#2b2b2b"/><path d="M24 17c2-5 6-6 9-4" stroke="#2b2b2b" stroke-width="3" fill="none" stroke-linecap="round"/><circle cx="25.5" cy="37" r="5.4" fill="rgba(255,255,255,.35)" stroke="#1c1917" stroke-width="2"/><circle cx="38.5" cy="37" r="5.4" fill="rgba(255,255,255,.35)" stroke="#1c1917" stroke-width="2"/><path d="M30.9 37h2.2" stroke="#1c1917" stroke-width="2"/>`;
    }
  }
  function figureSVG(p) {
    const st = D.PLAYER_STYLES[p.style];
    const c = st.color, dk = shade(c, -0.35), lt = shade(c, 0.25);
    const init = (p.name.trim()[0] || '?').toUpperCase();
    const ty = st.shape === 'triangle' ? 75.5 : 73.5;
    return `<svg viewBox="0 0 64 96" aria-hidden="true" focusable="false">
      <ellipse cx="32" cy="89" rx="22" ry="6.5" fill="${dk}"/>
      <ellipse cx="32" cy="86.5" rx="22" ry="6.5" fill="${c}"/>
      <path d="M13 86C13 64 18 51 32 51s19 13 19 35z" fill="${c}" stroke="${dk}" stroke-width="2"/>
      <path d="M19 84c0-16 3-26 9-29" stroke="${lt}" stroke-width="3" fill="none" stroke-linecap="round" opacity=".7"/>
      <g fill="#fff" stroke="${dk}" stroke-width="1.2">${EMBLEM[st.shape]}</g>
      <text x="32" y="${ty}" text-anchor="middle" font-family="Barlow, system-ui, sans-serif" font-size="10" font-weight="800" fill="${dk}">${init.replace(/[<&>]/g, '')}</text>
      <circle cx="32" cy="36" r="16.5" fill="#f5d2a8" stroke="#7a5638" stroke-width="1.6"/>
      <ellipse cx="25.5" cy="37" rx="2.2" ry="2.8" fill="#1c1917"/><ellipse cx="38.5" cy="37" rx="2.2" ry="2.8" fill="#1c1917"/>
      <circle cx="24.6" cy="36" r=".8" fill="#fff"/><circle cx="37.6" cy="36" r=".8" fill="#fff"/>
      <circle cx="21.5" cy="43" r="2.6" fill="#f29a8e" opacity=".7"/><circle cx="42.5" cy="43" r="2.6" fill="#f29a8e" opacity=".7"/>
      <path d="M27.5 44.5q4.5 4 9 0" stroke="#1c1917" stroke-width="1.8" fill="none" stroke-linecap="round"/>
      ${accessory(p.style % 6, c, dk)}
    </svg>`;
  }

  /* ---------- setup ---------- */
  function init(boardEl) {
    board = boardEl;
    layer = board.querySelector('.pieces');
    cubes = Array.from(board.querySelectorAll('.cube'));
    shadows = Array.from(board.querySelectorAll('.cube-shadow'));
  }
  function buildPieces(players) {
    const sig = players.map((p) => `${p.id}:${p.name}:${p.style}`).join('|');
    if (layer.dataset.sig === sig) return;
    layer.dataset.sig = sig;
    layer.innerHTML = players.map((p) => `<div class="piece" data-pid="${p.id}" style="--pc:${D.PLAYER_STYLES[p.style].color}">
      <div class="piece-shadow"></div><div class="figure"><div class="hop"><div class="bob">${figureSVG(p)}</div></div></div></div>`).join('');
    for (const k of Object.keys(last)) delete last[k];
  }
  const pieceEl = (pid) => layer.querySelector(`.piece[data-pid="${pid}"]`);

  /* ---------- placement ---------- */
  function tileBox(i) {
    const t = board.querySelector(`.tile[data-i="${i}"]`);
    return { x: t.offsetLeft, y: t.offsetTop, w: t.offsetWidth, h: t.offsetHeight };
  }
  function anchor(i, inHold) {
    const b = tileBox(i);
    if (i === 10) return inHold ? { x: b.x + b.w * 0.68, y: b.y + b.h * 0.36 } : { x: b.x + b.w * 0.24, y: b.y + b.h * 0.74 };
    return { x: b.x + b.w / 2, y: b.y + b.h * 0.58 };
  }
  function slot(i, inHold, k, n) {
    const a = anchor(i, inHold);
    if (n <= 1) return a;
    const b = tileBox(i);
    const r = Math.min(b.w, b.h) * (i === 10 ? 0.16 : n > 3 ? 0.3 : 0.24);
    const ang = Math.PI / 2 + (2 * Math.PI * k) / n;
    return { x: a.x + Math.cos(ang) * r, y: a.y + Math.sin(ang) * r * 0.7 };
  }
  /** Where every visible piece should stand, grouping pieces that share a space. */
  function targets(players, pos) {
    const groups = {};
    for (const p of players) {
      if (p.bankrupt) continue;
      const key = `${pos[p.id]}:${p.inHold && pos[p.id] === 10 ? 'h' : 'v'}`;
      (groups[key] = groups[key] || []).push(p);
    }
    const out = {};
    for (const key of Object.keys(groups)) {
      const [i, h] = key.split(':');
      groups[key].forEach((p, k) => { out[p.id] = slot(Number(i), h === 'h', k, groups[key].length); });
    }
    return out;
  }
  function place(state, pos, opts) {
    if (!layer) return;
    opts = opts || {};
    const tg = targets(state.players, pos);
    const cur = state.phase === 'gameOver' ? -1 : state.current;
    for (const p of state.players) {
      const el = pieceEl(p.id);
      if (!el) continue;
      el.hidden = !!p.bankrupt;
      el.classList.toggle('is-active', p.id === cur);
      const t = tg[p.id];
      if (!t || opts.skip === p.id) continue;
      const from = last[p.id];
      if (opts.animate && from && (Math.abs(from.x - t.x) > 1 || Math.abs(from.y - t.y) > 1)) {
        el.animate([{ transform: T(from) }, { transform: T(t) }], { duration: 260, easing: 'ease-out' });
      }
      el.style.transform = T(t);
      last[p.id] = t;
    }
  }

  /** Hop one piece from its current spot to space `to`. */
  async function hop(state, pos, pid, ms, height, landing) {
    const el = pieceEl(pid);
    if (!el) return;
    const tg = targets(state.players, pos)[pid];
    const from = last[pid] || tg;
    const box = tileBox(0);
    const h = height * Math.min(box.w, box.h);
    el.style.transform = T(tg);
    last[pid] = tg;
    const a = el.animate([{ transform: T(from) }, { transform: T(tg) }], { duration: ms, easing: 'cubic-bezier(.4,.1,.6,.9)' });
    el.querySelector('.hop').animate([
      { transform: 'translateY(0) scale(1)', easing: 'cubic-bezier(.2,.6,.4,1)' },
      { transform: `translateY(${-h}px) scale(1.04, .98)`, offset: 0.5, easing: 'cubic-bezier(.6,0,.8,.4)' },
      { transform: 'translateY(0) scale(1)' },
    ], { duration: ms });
    el.querySelector('.piece-shadow').animate([
      { transform: 'translateZ(1px) scale(1)', opacity: 1 },
      { transform: 'translateZ(1px) scale(.55)', opacity: 0.45, offset: 0.5 },
      { transform: 'translateZ(1px) scale(1)', opacity: 1 },
    ], { duration: ms });
    await a.finished.catch(() => {});
    if (landing) {
      await el.querySelector('.hop').animate([
        { transform: 'scale(1.16, .8)' }, { transform: 'scale(.94, 1.06)', offset: 0.5 }, { transform: 'scale(1)' },
      ], { duration: 240, easing: 'ease-out' }).finished.catch(() => {});
    }
  }

  /* ---------- dice ---------- */
  function cubeSize() { return cubes[0] ? cubes[0].offsetWidth : 40; }
  function cubeTf(x, y, z, zr, bx, cy) {
    return `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, ${z.toFixed(1)}px) rotateZ(${zr.toFixed(1)}deg) rotateX(${bx.toFixed(1)}deg) rotateY(${cy.toFixed(1)}deg)`;
  }
  function shadowTf(x, y, z, s) {
    const k = 1 / (1 + Math.max(0, z - s / 2) / s * 0.7);
    return { transform: `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 1px) scale(${k.toFixed(3)})`, opacity: (0.25 + 0.75 * k).toFixed(3) };
  }
  function restFor(k, v) {
    const s = cubeSize();
    return { x: (k ? 0.85 : -0.85) * s + rand(-0.12, 0.12) * s, y: rand(-0.15, 0.15) * s, zr: rand(-28, 28), v };
  }
  function applyRest(k) {
    const r = rest[k], s = cubeSize();
    const [bx, cy] = ORIENT[r.v];
    cubes[k].style.transform = cubeTf(r.x, r.y, s / 2, r.zr, bx, cy);
    const sh = shadowTf(r.x, r.y, s / 2, s);
    shadows[k].style.transform = sh.transform;
    shadows[k].style.opacity = sh.opacity;
  }
  let rollingNow = false;
  function showDice(values) {
    if (!cubes.length || rollingNow) return;
    const v = values && values[0] ? values : [5, 2];
    [0, 1].forEach((k) => {
      if (!rest[k] || rest[k].v !== v[k]) rest[k] = restFor(k, v[k]);
      applyRest(k);
    });
  }
  function rollDice(values, ms) {
    if (!cubes.length) return Promise.resolve();
    rollingNow = true;
    const s = cubeSize();
    const OFF = [0, 0.3, 0.48, 0.64, 0.78, 0.9, 1];
    const Z = [2.8, 0, 0.95, 0, 0.32, 0, 0];
    const P = [0, 0.56, 0.74, 0.86, 0.94, 0.985, 1];
    const RR = [1, 0.42, 0.22, 0.1, 0.04, 0.01, 0];
    const EASE = ['cubic-bezier(.5,0,.9,.5)', 'cubic-bezier(.1,.5,.5,1)', 'cubic-bezier(.5,0,.9,.5)', 'cubic-bezier(.1,.5,.5,1)', 'cubic-bezier(.5,0,.9,.5)', 'ease-out', 'linear'];
    const jobs = [0, 1].map((k) => {
      const r = restFor(k, values[k]);
      rest[k] = r;
      const [bx, cy] = ORIENT[r.v];
      const x0 = r.x + (k ? 1 : -1) * s * rand(0.8, 1.6), y0 = r.y + s * rand(2.6, 3.4);
      const ex = (k ? 1 : -1) * rand(560, 900), ey = rand(380, 720) * (Math.random() < 0.5 ? -1 : 1), ez = rand(-200, 200);
      const cf = [], sf = [];
      OFF.forEach((o, n) => {
        const x = x0 + (r.x - x0) * P[n], y = y0 + (r.y - y0) * P[n], z = s / 2 + Z[n] * s;
        cf.push({ offset: o, easing: EASE[n], transform: cubeTf(x, y, z, r.zr + ez * RR[n], bx + ex * RR[n], cy + ey * RR[n]) });
        sf.push(Object.assign({ offset: o, easing: EASE[n] }, shadowTf(x, y, z, s)));
      });
      applyRest(k);
      const a = cubes[k].animate(cf, { duration: ms + k * 90 });
      shadows[k].animate(sf, { duration: ms + k * 90 });
      return a.finished.catch(() => {});
    });
    return Promise.all(jobs).then(() => { rollingNow = false; });
  }

  /* ---------- camera ---------- */
  function setCamera(c) {
    camera = Object.assign(camera, c || {});
    board.style.setProperty('--tilt', (camera.mode === 'top' ? 0 : TILT) + 'deg');
    board.style.setProperty('--spin', camera.spin + 'deg');
    board.classList.toggle('is-3d', camera.mode !== 'top');
    return camera;
  }
  const tiltDeg = () => (camera.mode === 'top' ? 0 : TILT);

  window.CoogScene = { init, buildPieces, place, hop, showDice, rollDice, setCamera, tiltDeg, figureSVG, get camera() { return camera; } };
})();
