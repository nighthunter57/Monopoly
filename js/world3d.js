/* Coog Estates — 3D campus board (Three.js).
 * The game engine is the source of truth: sync(state) makes the scene match a saved state exactly, and
 * animate(prev, next, action) plays transitions for game events, then calls sync(next). Animations can be
 * skipped at any time without changing what the board ends up showing. */
(function () {
  'use strict';
  const THREE = window.THREE, D = window.CoogData, R = D && D.RULES;
  const api = { available: false };
  window.CoogWorld = api;
  if (!THREE || !window.COOG_MODELS) return;
  try {
    const c = document.createElement('canvas');
    if (!(c.getContext('webgl2') || c.getContext('webgl'))) return;
  } catch (e) { return; }
  api.available = true;

  /* =====================================================================
   * Board geometry (same proportions as the 2D grid: 13 + 9×8 + 13 units)
   * ===================================================================== */
  const U = 0.1;
  const EDGES = [0];
  for (const w of [13, 8, 8, 8, 8, 8, 8, 8, 8, 8, 13]) EDGES.push(EDGES[EDGES.length - 1] + w);
  const SIZE = EDGES[11] * U, HALF = SIZE / 2, TOP = 0.0;
  function gridPos(i) {
    if (i === 0) return [11, 11];
    if (i < 10) return [11, 11 - i];
    if (i === 10) return [11, 1];
    if (i < 20) return [11 - (i - 10), 1];
    if (i === 20) return [1, 1];
    if (i < 30) return [1, 1 + (i - 20)];
    if (i === 30) return [1, 11];
    return [1 + (i - 30), 11];
  }
  const sideOf = (i) => (i % 10 === 0 ? 'corner' : i < 10 ? 'bottom' : i < 20 ? 'left' : i < 30 ? 'top' : 'right');
  function rectOf(i) {
    const [r, c] = gridPos(i);
    return { x0: EDGES[c - 1] * U - HALF, x1: EDGES[c] * U - HALF, z0: EDGES[r - 1] * U - HALF, z1: EDGES[r] * U - HALF, side: sideOf(i) };
  }
  const INWARD = { bottom: [0, -1], top: [0, 1], left: [1, 0], right: [-1, 0], corner: [0, 0] };
  const TRAVEL = { bottom: [-1, 0], left: [0, -1], top: [1, 0], right: [0, 1], corner: [0, 0] };
  function frame(i) {
    const r = rectOf(i);
    const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
    const n = INWARD[r.side], t = TRAVEL[r.side];
    const depth = r.side === 'left' || r.side === 'right' ? r.x1 - r.x0 : r.z1 - r.z0;
    return { r, cx, cz, n, t, depth };
  }
  /** Where characters stand on space i (outer part of the tile). */
  function standPoint(i, inHold) {
    const f = frame(i);
    if (i === 10) return inHold ? { x: f.cx + 0.3, z: f.cz - 0.3, along: [1, 0], out: [0, 1] } : { x: f.cx - 0.22, z: f.cz + 0.24, along: [1, 0], out: [0, 1] };
    if (i % 10 === 0) return { x: f.cx, z: f.cz + 0.05, along: [1, 0], out: [0, 1] };
    return { x: f.cx - f.n[0] * f.depth * 0.16, z: f.cz - f.n[1] * f.depth * 0.16, along: f.t, out: [-f.n[0], -f.n[1]] };
  }
  /** Where a deed's building lot sits (inner part of the tile). */
  function lotPoint(i) {
    const f = frame(i);
    return { x: f.cx + f.n[0] * f.depth * 0.22, z: f.cz + f.n[1] * f.depth * 0.22, along: f.t, inward: f.n };
  }
  const SLOTS = {
    1: [[0, 0]], 2: [[-0.17, 0], [0.17, 0]], 3: [[-0.2, 0.08], [0.2, 0.08], [0, -0.14]],
    4: [[-0.18, 0.1], [0.18, 0.1], [-0.18, -0.14], [0.18, -0.14]],
    5: [[-0.22, 0.1], [0, 0.1], [0.22, 0.1], [-0.11, -0.15], [0.11, -0.15]],
    6: [[-0.24, 0.1], [0, 0.1], [0.24, 0.1], [-0.24, -0.15], [0, -0.15], [0.24, -0.15]],
  };
  function slotPoint(i, inHold, k, n) {
    const p = standPoint(i, inHold);
    const [a, d] = (SLOTS[Math.min(6, Math.max(1, n))] || SLOTS[1])[k] || [0, 0];
    const sc = i === 10 ? 0.75 : 1;
    return { x: p.x + (p.along[0] * a + p.out[0] * d) * sc, z: p.z + (p.along[1] * a + p.out[1] * d) * sc };
  }

  /* =====================================================================
   * Renderer, scene, camera
   * ===================================================================== */
  let container, renderer, scene, camera, controls, overlay, clock;
  let ready = null, built = false;
  const models = {};
  const tiles = {};           // i -> { lot, base, house, houseLevel, flag, cloth, plaque, box, lid, card }
  const chars = {};           // pid -> character instance
  const dice = [];
  let lastState = null;
  let reduced = false, speed = 1, muted = false;
  const pick = [];            // meshes for raycast → { kind, i }

  const BACKDROP = 0xe8dfcf;
  // the world around the board: a toy campus island in a bright sea under an open sky
  const SKY_TOP = 0x5fb8ec, HORIZON = 0xdcf1fa, SEA = 0x45bfe0;
  const mat = (color, o) => new THREE.MeshStandardMaterial(Object.assign({ color, roughness: 0.75, metalness: 0 }, o || {}));
  const MAT = {
    wall: mat(0xfbf3e3), glass: mat(0x9fd0ea, { roughness: 0.2, metalness: 0.1 }), brick: mat(0xcd5a3c), limestone: mat(0xf0dfbf),
    dark: mat(0x3a3430), red: mat(0xc8102e), white: mat(0xffffff), gold: mat(0xf6be00, { metalness: 0.4, roughness: 0.35 }),
    grass: mat(0x7fcb5c), field: mat(0x3fae4a), water: mat(0x5cc8ea, { transparent: true, opacity: 0.88, roughness: 0.1 }),
    stone: mat(0xcfc7b8), felt: mat(0x1f6b45, { roughness: 1 }), wood: mat(0x8a5a3c), pole: mat(0xdddddd, { metalness: 0.6, roughness: 0.3 }),
    bronze: mat(0x8a5a2b, { metalness: 0.6, roughness: 0.4 }), crane: mat(0xf6be00, { metalness: 0.2 }), cable: mat(0x333333),
    outline: new THREE.LineBasicMaterial({ color: 0xffd84d }), spot: mat(0x000000, { transparent: true, opacity: 0.18 }),
  };
  const groupMat = {};
  for (const [g, info] of Object.entries(D.GROUPS)) groupMat[g] = mat(new THREE.Color(info.color));
  const GEO = {
    box: new THREE.BoxGeometry(1, 1, 1),
    cyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 16),
    cone: new THREE.ConeGeometry(0.5, 1, 12),
    sphere: new THREE.SphereGeometry(0.5, 14, 10),
    plane: new THREE.PlaneGeometry(1, 1),
  };
  function M(geo, material, p, s, r) {
    const m = new THREE.Mesh(geo, material);
    if (p) m.position.set(p[0], p[1], p[2]);
    if (s) m.scale.set(s[0], s[1], s[2]);
    if (r) m.rotation.set(r[0], r[1], r[2]);
    m.castShadow = true; m.receiveShadow = true;
    return m;
  }

  let sizeObserver = null;
  /** Move the 3D view into another element (the title backdrop or the game board). */
  function mount(el) {
    if (!renderer || !el || el === container) return;
    el.appendChild(renderer.domElement);
    el.appendChild(overlay);
    if (sizeObserver) { sizeObserver.unobserve(container); sizeObserver.observe(el); }
    container = el;
    snapNext = true;
    resize();
  }
  function init(el) {
    if (ready) { mount(el); return ready; }
    container = el;
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.className = 'world-canvas';
    renderer.domElement.setAttribute('role', 'img');
    renderer.domElement.setAttribute('aria-label', '3D campus board. Use the Spaces tab or the 2D view to move between spaces with the keyboard.');
    container.appendChild(renderer.domElement);
    overlay = document.createElement('div');
    overlay.className = 'world-overlay';
    overlay.setAttribute('aria-hidden', 'true');
    container.appendChild(overlay);
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(36, 1, 0.1, 200);
    clock = new THREE.Timer();
    controls = new THREE.OrbitControls(camera, renderer.domElement);
    controls.enabled = false;
    controls.enableDamping = true;
    controls.minDistance = 3; controls.maxDistance = 22;
    controls.maxPolarAngle = Math.PI * 0.47;
    controls.addEventListener('change', wake);
    const hemi = new THREE.HemisphereLight(0xe4f3ff, 0x86b25e, 1.35);
    scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xfff1dc, 2.05);
    sun.position.set(-6, 12, 7);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8, near: 1, far: 40 });
    sun.shadow.bias = -0.0005;
    scene.add(sun);
    sizeObserver = new ResizeObserver(resize);
    sizeObserver.observe(container);
    bindPointer();
    ready = ensureModels().then(() => {
      buildBoard();
      buildIsland();
      buildCampus();
      buildDice();
      built = true;
      resize();
      snapNext = true;
      wake();
    });
    return ready;
  }

  let modelsReady = null;
  function ensureModels() { return modelsReady || (modelsReady = loadModels()); }
  function loadModels() {
    const loader = new THREE.GLTFLoader();
    const b64 = (s) => { const bin = atob(s); const a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); return a.buffer; };
    return Promise.all(Object.entries(window.COOG_MODELS).map(([k, data]) => new Promise((res, rej) => loader.parse(b64(data), '', (g) => { models[k] = g; res(); }, rej))));
  }

  function resize() {
    if (!renderer || !container) return;
    const w = container.clientWidth, h = container.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    if (rig.cur && !controls.enabled) applyRig(rig.cur);
    wake();
  }

  /* ---------- board ---------- */
  function boardTexture() {
    const px = 2048, k = px / SIZE;
    const cv = document.createElement('canvas');
    cv.width = cv.height = px;
    const g = cv.getContext('2d');
    const rr = (x, y, w, h, r) => {
      g.beginPath();
      g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
      g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
    };
    // a red tray: the gaps between the rounded tiles read as chunky toy grooves
    g.fillStyle = '#a80d26'; g.fillRect(0, 0, px, px);
    // campus lawn in the middle, mown in stripes
    const inner = EDGES[1] * U * k;
    g.save();
    rr(inner + 6, inner + 6, px - inner * 2 - 12, px - inner * 2 - 12, 26); g.clip();
    g.fillStyle = '#86cf63'; g.fillRect(inner, inner, px - inner * 2, px - inner * 2);
    g.fillStyle = '#7bc659';
    for (let x = inner - px; x < px; x += 140) { g.beginPath(); g.moveTo(x, inner); g.lineTo(x + 70, inner); g.lineTo(x + 70 + px, px); g.lineTo(x + px, px); g.closePath(); g.fill(); }
    g.restore();
    g.strokeStyle = '#f4ead6'; g.lineWidth = 34; g.lineCap = 'round';
    g.beginPath(); g.moveTo(px / 2, inner); g.lineTo(px / 2, px - inner); g.moveTo(inner, px / 2 + 60); g.lineTo(px - inner, px / 2 + 60); g.stroke();
    g.fillStyle = '#f4ead6'; g.beginPath(); g.arc(px / 2, px / 2 + 60, 190, 0, Math.PI * 2); g.fill();
    const font = (s, w) => `${w || 700} ${s}px "Barlow Condensed", "Arial Narrow", sans-serif`;
    for (const s of D.SPACES) {
      const r = rectOf(s.i);
      const x0 = (r.x0 + HALF) * k + 5, z0 = (r.z0 + HALF) * k + 5, w = (r.x1 - r.x0) * k - 10, h = (r.z1 - r.z0) * k - 10;
      const tileR = s.i % 10 === 0 ? 22 : 14;
      // soft drop shadow under each tile, then the tile with a light top edge, like a pressed plastic piece
      g.fillStyle = 'rgba(70,0,10,0.35)'; rr(x0 + 2, z0 + 5, w, h, tileR); g.fill();
      const base = s.type === 'challenge' ? '#fff0c8' : s.type === 'go' || s.type === 'gotohold' ? '#ffeef1' : s.type === 'park' ? '#e8f6e4' : s.type === 'card' ? '#f1f6ff' : '#fffaf0';
      const grad = g.createLinearGradient(0, z0, 0, z0 + h);
      grad.addColorStop(0, '#ffffff'); grad.addColorStop(0.12, base); grad.addColorStop(1, base);
      g.fillStyle = grad; rr(x0, z0, w, h, tileR); g.fill();
      g.save(); rr(x0, z0, w, h, tileR); g.clip();
      // rotate so text reads from outside the board
      g.save();
      g.translate(x0 + w / 2, z0 + h / 2);
      const rot = { bottom: 0, left: Math.PI / 2, top: Math.PI, right: -Math.PI / 2, corner: 0 }[r.side];
      g.rotate(rot);
      const tw = r.side === 'left' || r.side === 'right' ? h : w, th = r.side === 'left' || r.side === 'right' ? w : h;
      if (s.group) {
        g.fillStyle = D.GROUPS[s.group].color; g.fillRect(-tw / 2 - 4, -th / 2 - 4, tw + 8, th * 0.2 + 4);
        g.fillStyle = 'rgba(255,255,255,0.28)'; g.fillRect(-tw / 2 - 4, -th / 2 - 4, tw + 8, 7);
      }
      g.fillStyle = '#1c1917'; g.textAlign = 'center'; g.textBaseline = 'middle';
      if (s.i % 10 === 0) {
        g.font = font(s.type === 'go' ? 64 : 24, 800);
        const lines = s.type === 'go' ? ['GO'] : s.short.toUpperCase().split(' ').reduce((a, wd) => { const l = a[a.length - 1]; if (l && (l + ' ' + wd).length <= 10) a[a.length - 1] = l + ' ' + wd; else a.push(wd); return a; }, []);
        g.fillStyle = s.type === 'go' ? '#c8102e' : '#1c1917';
        lines.forEach((l, n) => g.fillText(l, 0, (n - (lines.length - 1) / 2) * 26));
      } else {
        g.font = font(19);
        const words = s.short.split(' ');
        const lines = words.length > 1 && s.short.length > 9 ? [words.slice(0, Math.ceil(words.length / 2)).join(' '), words.slice(Math.ceil(words.length / 2)).join(' ')] : [s.short];
        lines.forEach((l, n) => g.fillText(l, 0, th * 0.42 - (lines.length - n) * 20));
        g.font = font(17, 600);
        const foot = s.type === 'tax' ? `Pay $${s.amount}` : s.price ? `$${s.price}` : s.type === 'challenge' ? 'Challenge' : s.type === 'card' ? (s.deck === 'A' ? '?' : '$') : '';
        g.fillText(foot, 0, th / 2 - 14);
      }
      g.restore();
      g.restore();
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    return tex;
  }

  function buildBoard() {
    const thick = 0.28;
    const topMat = new THREE.MeshStandardMaterial({ map: boardTexture(), roughness: 0.9 });
    const sideMat = mat(0xa30d26);
    const board = new THREE.Mesh(new THREE.BoxGeometry(SIZE, thick, SIZE), [sideMat, sideMat, topMat, sideMat, sideMat, sideMat]);
    board.position.y = -thick / 2;
    board.receiveShadow = true;
    scene.add(board);
    // a chunky rounded frame: gold rim on top, UH red sides, like the edge of a toy game tray
    const fs = roundedRect(HALF + 0.16, 0.24);
    const hole = new THREE.Path();
    hole.moveTo(-HALF, -HALF); hole.lineTo(HALF, -HALF); hole.lineTo(HALF, HALF); hole.lineTo(-HALF, HALF); hole.closePath();
    fs.holes.push(hole);
    const frameGeo = new THREE.ExtrudeGeometry(fs, { depth: thick - 0.02, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.025, bevelSegments: 3, curveSegments: 10 });
    frameGeo.rotateX(-Math.PI / 2);
    const rim = new THREE.Mesh(frameGeo, [mat(0xf6be00, { metalness: 0.35, roughness: 0.4 }), mat(0xc8102e, { roughness: 0.55 })]);
    rim.position.y = -thick + 0.02;
    rim.castShadow = true; rim.receiveShadow = true;
    scene.add(rim);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { topMat.map = boardTexture(); topMat.needsUpdate = true; wake(); });
    // invisible pick planes per tile
    const pickMat = new THREE.MeshBasicMaterial({ visible: false });
    for (const s of D.SPACES) {
      const r = rectOf(s.i);
      const p = new THREE.Mesh(GEO.box, pickMat);
      p.position.set((r.x0 + r.x1) / 2, 0.02, (r.z0 + r.z1) / 2);
      p.scale.set(r.x1 - r.x0, 0.04, r.z1 - r.z0);
      p.userData.pick = { kind: 'tile', i: s.i };
      scene.add(p); pick.push(p);
      buildTile(s);
    }
  }

  /** A rounded square outline (in the XY plane, for ExtrudeGeometry) of half-size h and corner radius r. */
  function roundedRect(h, r) {
    const sh = new THREE.Shape();
    sh.moveTo(-h + r, -h);
    sh.lineTo(h - r, -h); sh.absarc(h - r, -h + r, r, -Math.PI / 2, 0, false);
    sh.lineTo(h, h - r); sh.absarc(h - r, h - r, r, 0, Math.PI / 2, false);
    sh.lineTo(-h + r, h); sh.absarc(-h + r, h - r, r, Math.PI / 2, Math.PI, false);
    sh.lineTo(-h, -h + r); sh.absarc(-h + r, -h + r, r, Math.PI, Math.PI * 1.5, false);
    return sh;
  }
  /** Extrude a rounded slab whose top sits at y = top. */
  function slab(h, r, depth, top, material, bevel) {
    const b = bevel || 0;
    const geo = new THREE.ExtrudeGeometry(roundedRect(h, r), { depth, bevelEnabled: !!b, bevelThickness: b, bevelSize: b, bevelSegments: 3, curveSegments: 16 });
    geo.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(geo, material);
    m.position.y = top - depth - b;
    m.receiveShadow = true;
    return m;
  }
  function seaTexture() {
    const cv = document.createElement('canvas'); cv.width = cv.height = 256;
    const g = cv.getContext('2d');
    g.fillStyle = '#d3ecf4'; g.fillRect(0, 0, 256, 256);
    g.strokeStyle = 'rgba(255,255,255,0.95)'; g.lineWidth = 3; g.lineCap = 'round';
    let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let n = 0; n < 26; n++) {
      const x = rnd() * 256, y = rnd() * 256, w = 10 + rnd() * 16;
      for (const dx of [-256, 0, 256]) for (const dy of [-256, 0, 256]) {
        g.beginPath(); g.arc(x + dx, y + dy, w, Math.PI * 0.15, Math.PI * 0.85); g.stroke();
      }
    }
    const t = new THREE.CanvasTexture(cv);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(46, 46);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = renderer.capabilities.getMaxAnisotropy();
    return t;
  }
  /* The board sits on a little campus island: grass on top, a layered cliff, a sandy beach and a bright
   * sea that fades into the sky, with trees, flowers, clouds, sailboats and a hot-air balloon around it.
   * All of it is scenery: nothing here can be clicked or affects play. */
  function buildIsland() {
    const BASE = -0.28, G = HALF + 2.05;
    const island = new THREE.Group();
    // sky dome with a vertical gradient (horizon pale, zenith blue); fog blends the sea into the horizon
    const skyGeo = new THREE.SphereGeometry(130, 32, 16);
    const top = new THREE.Color(SKY_TOP), hor = new THREE.Color(HORIZON), col = [], c = new THREE.Color();
    const pos = skyGeo.attributes.position;
    for (let k = 0; k < pos.count; k++) {
      const y = pos.getY(k) / 130;
      c.copy(hor).lerp(top, Math.min(1, Math.max(0, y * 2.2)));
      col.push(c.r, c.g, c.b);
    }
    skyGeo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const sky = new THREE.Mesh(skyGeo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
    sky.renderOrder = -10;
    scene.add(sky);
    scene.background = new THREE.Color(HORIZON);
    scene.fog = new THREE.Fog(HORIZON, 30, 100);
    // sea
    const seaMap = seaTexture();
    const sea = new THREE.Mesh(new THREE.CircleGeometry(115, 64), new THREE.MeshStandardMaterial({ color: SEA, map: seaMap, roughness: 0.3, metalness: 0.05 }));
    sea.rotation.x = -Math.PI / 2; sea.position.y = -0.95; sea.receiveShadow = true;
    island.add(sea);
    const shallow = new THREE.Mesh(new THREE.ShapeGeometry(roundedRect(G + 1.5, 2.4), 16), new THREE.MeshBasicMaterial({ color: 0x9fe6ef, transparent: true, opacity: 0.55, depthWrite: false }));
    shallow.rotation.x = -Math.PI / 2; shallow.position.y = -0.94;
    island.add(shallow);
    api._sea = seaMap;
    // beach, cliff (two earth layers) and grass
    island.add(slab(G + 0.42, 1.5, 0.08, -0.9, mat(0xf4dda6, { roughness: 1 }), 0.05));
    const dirt = slab(G - 0.05, 1.05, 0.5, BASE - 0.12, mat(0xcf9660, { roughness: 1 }));
    const band = slab(G - 0.03, 1.07, 0.07, BASE - 0.36, mat(0xb27a48, { roughness: 1 }));
    island.add(dirt, band);
    const grass = slab(G, 1.1, 0.1, BASE, mat(0x7cc95a, { roughness: 0.95 }), 0.05);
    island.add(grass);
    // scenery scattered on the grass ring around the board (seeded, so it is the same every time)
    let seed = 20240917; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const inRing = (x, z, minIn, edge) => {
      const ax = Math.abs(x), az = Math.abs(z);
      if (ax < HALF + minIn && az < HALF + minIn) return false;
      const e = G - edge, r = 1.1 - edge * 0.3;
      if (ax > e || az > e) return false;
      if (ax > G - 1.1 && az > G - 1.1 && Math.hypot(ax - (G - 1.1), az - (G - 1.1)) > 1.1 - edge) return false;
      void r;
      return true;
    };
    const scatter = (n, minIn, edge) => {
      const out = [];
      for (let tries = 0; out.length < n && tries < n * 60; tries++) {
        const x = (rnd() * 2 - 1) * G, z = (rnd() * 2 - 1) * G;
        if (inRing(x, z, minIn, edge) && out.every(([a, b]) => Math.hypot(a - x, b - z) > 0.24)) out.push([x, z]);
      }
      return out;
    };
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3();
    const greens = [0x4fa846, 0x62b94e, 0x3f9a45, 0x77c35a].map((h) => new THREE.Color(h));
    // round "lollipop" trees and a few cone pines, kept low near the board so close-up shots stay clear
    const treeSpots = scatter(70, 0.8, 0.3);
    const crownGeo = new THREE.IcosahedronGeometry(0.5, 1);
    const trunks = new THREE.InstancedMesh(GEO.cyl, mat(0x9a6a44), treeSpots.length);
    const crowns = new THREE.InstancedMesh(crownGeo, mat(0xffffff, { roughness: 0.85, flatShading: true }), treeSpots.length);
    treeSpots.forEach(([x, z], k) => {
      const far = Math.max(Math.abs(x), Math.abs(z)) - HALF;
      const s = (0.7 + rnd() * 0.45) * (far > 1.3 ? 1.15 : 0.9);
      trunks.setMatrixAt(k, m4.compose(v.set(x, BASE + 0.09 * s, z), q, sc.set(0.05 * s, 0.18 * s, 0.05 * s)));
      q.setFromAxisAngle(Y_AXIS, rnd() * 6);
      crowns.setMatrixAt(k, m4.compose(v.set(x, BASE + 0.3 * s, z), q, sc.set(0.34 * s, 0.32 * s, 0.34 * s)));
      q.identity();
      crowns.setColorAt(k, greens[k % greens.length]);
    });
    trunks.castShadow = crowns.castShadow = true;
    island.add(trunks, crowns);
    const pineSpots = scatter(16, 1.2, 0.35);
    const pines = new THREE.InstancedMesh(new THREE.ConeGeometry(0.5, 1, 7), mat(0x3a8d4a, { flatShading: true }), pineSpots.length * 2);
    pineSpots.forEach(([x, z], k) => {
      const s = 0.8 + rnd() * 0.4;
      pines.setMatrixAt(k * 2, m4.compose(v.set(x, BASE + 0.22 * s, z), q, sc.set(0.3 * s, 0.34 * s, 0.3 * s)));
      pines.setMatrixAt(k * 2 + 1, m4.compose(v.set(x, BASE + 0.42 * s, z), q, sc.set(0.22 * s, 0.3 * s, 0.22 * s)));
    });
    pines.castShadow = true;
    island.add(pines);
    // bushes hug the board edge
    const bushSpots = scatter(60, 0.32, 0.25);
    const bushes = new THREE.InstancedMesh(GEO.sphere, mat(0xffffff, { roughness: 0.9 }), bushSpots.length);
    bushSpots.forEach(([x, z], k) => {
      const s = 0.12 + rnd() * 0.1;
      bushes.setMatrixAt(k, m4.compose(v.set(x, BASE + s * 0.35, z), q, sc.set(s * 1.3, s, s * 1.3)));
      bushes.setColorAt(k, greens[(k + 1) % greens.length]);
    });
    bushes.castShadow = true;
    island.add(bushes);
    // flowers in UH red, gold, white and pink
    const petals = [0xc8102e, 0xf6be00, 0xffffff, 0xff8fb1].map((h) => new THREE.Color(h));
    const flowerSpots = scatter(150, 0.25, 0.2);
    const flowers = new THREE.InstancedMesh(GEO.sphere, mat(0xffffff, { roughness: 0.6 }), flowerSpots.length);
    flowerSpots.forEach(([x, z], k) => {
      flowers.setMatrixAt(k, m4.compose(v.set(x, BASE + 0.025, z), q, sc.set(0.05, 0.04, 0.05)));
      flowers.setColorAt(k, petals[k % petals.length]);
    });
    island.add(flowers);
    // rocks along the beach
    const rocks = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.5, 0), mat(0xb8b0a4, { flatShading: true }), 22);
    for (let k = 0; k < 22; k++) {
      const a = (k / 22) * Math.PI * 2 + rnd() * 0.2, r = G + 0.25 + rnd() * 0.25;
      const x = Math.max(-G - 0.3, Math.min(G + 0.3, Math.cos(a) * r * 1.3)), z = Math.max(-G - 0.3, Math.min(G + 0.3, Math.sin(a) * r * 1.3));
      const s = 0.1 + rnd() * 0.16;
      q.setFromAxisAngle(Y_AXIS, rnd() * 6);
      rocks.setMatrixAt(k, m4.compose(v.set(x, -0.9 + s * 0.2, z), q, sc.set(s * 1.3, s, s)));
    }
    q.identity();
    rocks.castShadow = true;
    island.add(rocks);
    // a little wooden pier with a lamp, off the GO corner
    const pier = new THREE.Group(); pier.position.set(G + 0.2, 0, G - 2.2);
    pier.add(M(GEO.box, mat(0xb98250), [0.55, -0.86, 0], [1.3, 0.05, 0.36]));
    for (const x of [0.1, 0.55, 1.0]) for (const z of [-0.15, 0.15]) pier.add(M(GEO.cyl, mat(0x7d5536), [x, -0.95, z], [0.05, 0.22, 0.05]));
    pier.add(M(GEO.cyl, MAT.dark, [1.1, -0.62, 0.15], [0.025, 0.45, 0.025]));
    const lampMat = new THREE.MeshStandardMaterial({ color: 0xfff1b0, emissive: 0xffd76a, emissiveIntensity: 0.8 });
    pier.add(M(GEO.sphere, lampMat, [1.1, -0.37, 0.15], [0.09, 0.09, 0.09]));
    island.add(pier);
    // sailboats, a hot-air balloon and clouds drift around the island (moved in ambient())
    const boats = [];
    const sailMat = mat(0xffffff, { side: THREE.DoubleSide });
    [[0xc8102e, 9.2, 0.0, 1], [0xf6be00, 11.2, 2.6, -1], [0xffffff, 10.2, 4.4, 1]].forEach(([hull, r, a0, dir]) => {
      const b = new THREE.Group();
      b.add(M(GEO.box, mat(hull), [0, -0.9, 0], [0.5, 0.12, 0.2]));
      b.add(M(GEO.cone, mat(hull), [0.3, -0.9, 0], [0.2, 0.2, 0.12], [0, 0, -Math.PI / 2]));
      b.add(M(GEO.cyl, MAT.wood, [0, -0.58, 0], [0.02, 0.56, 0.02]));
      const sail = M(new THREE.ConeGeometry(0.5, 1, 3), hull === 0xffffff ? mat(0xc8102e, { side: THREE.DoubleSide }) : sailMat, [0.08, -0.56, 0], [0.24, 0.48, 0.02]);
      b.add(sail);
      island.add(b);
      boats.push({ obj: b, r, a0, dir, speed: 0.012 + r * 0.0006 });
    });
    const balloon = new THREE.Group();
    const stripes = document.createElement('canvas'); stripes.width = 256; stripes.height = 16;
    const sg = stripes.getContext('2d');
    for (let k = 0; k < 8; k++) { sg.fillStyle = k % 2 ? '#ffffff' : '#c8102e'; sg.fillRect(k * 32, 0, 32, 16); }
    const stripeTex = new THREE.CanvasTexture(stripes); stripeTex.colorSpace = THREE.SRGBColorSpace;
    balloon.add(M(new THREE.SphereGeometry(0.5, 24, 16), new THREE.MeshStandardMaterial({ map: stripeTex, roughness: 0.6 }), [0, 0.55, 0], [0.9, 1.05, 0.9]));
    balloon.add(M(new THREE.ConeGeometry(0.28, 0.32, 16, 1, true), new THREE.MeshStandardMaterial({ color: 0xc8102e, side: THREE.DoubleSide }), [0, 0.06, 0], [1, 1, 1], [Math.PI, 0, 0]));
    balloon.add(M(GEO.box, mat(0xa0713f), [0, -0.22, 0], [0.18, 0.13, 0.18]));
    balloon.add(M(GEO.box, MAT.gold, [0, -0.15, 0], [0.2, 0.03, 0.2]));
    for (const [x, z] of [[-0.08, -0.08], [0.08, -0.08], [-0.08, 0.08], [0.08, 0.08]]) balloon.add(M(GEO.cyl, MAT.cable, [x, -0.06, z], [0.006, 0.2, 0.006]));
    balloon.traverse((o) => { o.castShadow = false; });
    island.add(balloon);
    const clouds = new THREE.Group();
    const cloudMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, emissive: 0xdde8f0, emissiveIntensity: 0.45 });
    const puff = new THREE.IcosahedronGeometry(0.5, 3);
    for (let k = 0; k < 9; k++) {
      const cl = new THREE.Group();
      const a = (k / 9) * Math.PI * 2 + rnd() * 0.4, r = 14 + rnd() * 6;
      cl.position.set(Math.cos(a) * r, 3.4 + rnd() * 2, Math.sin(a) * r);
      const n = 4 + Math.floor(rnd() * 3), w = 0.8 + rnd() * 0.7;
      for (let j = 0; j < n; j++) {
        const t = n === 1 ? 0 : j / (n - 1) - 0.5, s = (1 - Math.abs(t) * 0.9) * (0.9 + rnd() * 0.5) * w * 0.8;
        const p = new THREE.Mesh(puff, cloudMat);
        p.position.set(t * w * 1.6, s * 0.18, (rnd() - 0.5) * 0.4);
        p.scale.set(s, s * 0.8, s);
        cl.add(p);
      }
      cl.userData.bob = rnd() * 6; cl.userData.y0 = cl.position.y;
      clouds.add(cl);
    }
    island.add(clouds);
    scene.add(island);
    api._ambient = { boats, balloon, clouds };
    ambient(performance.now());
  }
  /** Gentle background life: waves drift, boats sail, the balloon and clouds float. Never affects play. */
  function ambient(now) {
    const A = api._ambient;
    if (!A) return;
    const t = now / 1000;
    if (api._sea) api._sea.offset.set(t * 0.006, t * 0.0035);
    for (const b of A.boats) {
      const a = b.a0 + t * b.speed * b.dir;
      b.obj.position.set(Math.cos(a) * b.r, Math.sin(t * 1.4 + b.a0) * 0.015, Math.sin(a) * b.r);
      b.obj.rotation.set(Math.sin(t * 1.1 + b.r) * 0.05, -a - (b.dir > 0 ? Math.PI / 2 : -Math.PI / 2), 0);
    }
    const ba = 0.8 + t * 0.01;
    A.balloon.position.set(Math.cos(ba) * 12.5, 4.6 + Math.sin(t * 0.5) * 0.18, Math.sin(ba) * 12.5);
    A.clouds.rotation.y = t * 0.004;
    A.clouds.children.forEach((cl) => { cl.position.y = cl.userData.y0 + Math.sin(t * 0.3 + cl.userData.bob) * 0.15; });
  }

  const LOT = { sale: null };
  function saleTexture() {
    const cv = document.createElement('canvas'); cv.width = 192; cv.height = 108;
    const g = cv.getContext('2d');
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, 192, 108);
    g.fillStyle = '#1c1917'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = '800 40px "Barlow Condensed", "Arial Narrow", sans-serif';
    g.fillText('FOR', 96, 44); g.fillText('SALE', 96, 82);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }
  function orient(obj, along) { obj.rotation.y = Math.atan2(along[0], along[1]) - Math.PI / 2; }

  function buildTile(s) {
    if (!LOT.sale) {
      // white everywhere except the front face, which says FOR SALE (BoxGeometry face order: +x -x +y -y +z -z)
      const plain = mat(0xffffff), front = new THREE.MeshStandardMaterial({ map: saleTexture(), roughness: 0.8 });
      LOT.sale = [plain, plain, plain, plain, plain, front];
    }
    const t = tiles[s.i] = {};
    if (s.type === 'challenge') {
      const p = standPoint(s.i);
      const lot = lotPoint(s.i);
      const box = new THREE.Group();
      box.position.set(lot.x, 0, lot.z);
      orient(box, lot.along);
      box.add(M(GEO.box, MAT.red, [0, 0.08, 0], [0.26, 0.16, 0.2]));
      box.add(M(GEO.box, MAT.gold, [0, 0.08, 0], [0.04, 0.165, 0.205]));
      const hinge = new THREE.Group(); hinge.position.set(0, 0.16, -0.1);
      hinge.add(M(GEO.box, MAT.red, [0, 0.02, 0.1], [0.28, 0.04, 0.22]));
      hinge.add(M(GEO.box, MAT.gold, [0, 0.045, 0.1], [0.05, 0.01, 0.23]));
      box.add(hinge);
      const card = M(GEO.box, MAT.white, [0, 0.1, 0], [0.14, 0.003, 0.2]);
      card.visible = false;
      box.add(card);
      scene.add(box);
      Object.assign(t, { box, lid: hinge, card });
      void p;
      return;
    }
    if (!(s.type === 'prop' || s.type === 'transit' || s.type === 'utility')) return;
    const lot = lotPoint(s.i);
    const g = new THREE.Group();
    g.position.set(lot.x, 0, lot.z);
    orient(g, lot.along);
    scene.add(g);
    t.lot = g;
    // base building
    const base = new THREE.Group();
    if (s.type === 'prop') {
      // nothing stands on an unowned property but its sign; the toy house appears once someone builds
    } else if (s.type === 'transit') {
      base.add(M(GEO.box, MAT.glass, [0, 0.09, 0], [0.26, 0.16, 0.08]));
      base.add(M(GEO.box, MAT.red, [0, 0.18, 0], [0.32, 0.02, 0.14]));
    } else {
      base.add(M(GEO.cyl, MAT.stone, [0, 0.13, 0], [0.16, 0.26, 0.16]));
      base.add(M(GEO.cone, MAT.dark, [0, 0.3, 0], [0.14, 0.08, 0.14]));
    }
    g.add(base);
    t.base = base;
    if (s.type === 'prop') {
      // "for sale" sign while nobody owns it: white board with the set's color across the top
      const sign = new THREE.Group();
      sign.position.set(0.25, 0, -0.13);
      sign.add(M(GEO.cyl, MAT.wood, [0, 0.07, 0], [0.014, 0.14, 0.014]));
      sign.add(M(GEO.box, LOT.sale, [0, 0.14, -0.006], [0.15, 0.085, 0.01]));
      sign.add(M(GEO.box, groupMat[s.group], [0, 0.19, -0.006], [0.155, 0.022, 0.012]));
      g.add(sign);
      t.sign = sign;
      // the toy house: white walls, gold trim, and a roof in the owner's color
      t.roofMat = HM.roof.clone();
      t.house = new THREE.Group();
      t.house.position.set(-0.03, 0, 0);
      t.house.scale.setScalar(HOUSE_SCALE);
      t.houseLevel = 0;
      g.add(t.house);
    }
    // ownership flag
    const flag = new THREE.Group();
    if (s.type === 'prop') flag.position.set(0.25, 0, -0.13); else flag.position.set(0.3, 0, 0.2);
    flag.add(M(new THREE.CylinderGeometry(0.008, 0.008, 0.42, 6), MAT.pole, [0, 0.21, 0]));
    const cloth = M(GEO.plane, new THREE.MeshStandardMaterial({ color: 0xffffff, side: THREE.DoubleSide, roughness: 0.8 }), [0.07, 0.36, 0], [0.14, 0.09, 1]);
    flag.add(cloth);
    flag.visible = false;
    g.add(flag);
    t.flag = flag; t.cloth = cloth;
    // mortgage plaque
    const plaque = M(GEO.box, new THREE.MeshStandardMaterial({ map: letterTexture('M') }), s.type === 'prop' ? [0.25, 0.06, 0.12] : [-0.3, 0.06, 0.2], [0.1, 0.1, 0.02]);
    plaque.visible = false;
    g.add(plaque);
    t.plaque = plaque;
  }

  const letterCache = {};
  function letterTexture(ch, bg, fg) {
    const key = ch + (bg || '') + (fg || '');
    if (letterCache[key]) return letterCache[key];
    const cv = document.createElement('canvas'); cv.width = cv.height = 64;
    const g = cv.getContext('2d');
    g.fillStyle = bg || '#6b6259'; g.fillRect(0, 0, 64, 64);
    g.fillStyle = fg || '#fff'; g.font = '800 46px "Barlow", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(ch, 32, 35);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
    return (letterCache[key] = t);
  }

  /* ---------- toy houses: one model per Expansion level (5 = mini mansion) ---------- */
  const HOUSE_SCALE = 1.2;
  const HM = {
    wall: mat(0xfff1dc), roof: mat(0xd2232a, { roughness: 0.6 }), trim: mat(0xffffff), door: mat(0x7a4a2c),
    lit: new THREE.MeshStandardMaterial({ color: 0xffe9a8, emissive: 0xffc23d, emissiveIntensity: 1.1, roughness: 0.4 }),
    leaf: mat(0x4f9a4b), trunk: mat(0x7a5232), porch: mat(0xd9cbb4), gold: mat(0xf6be00, { metalness: 0.4, roughness: 0.35 }),
  };
  const roofCache = {};
  /** Triangular prism roof: ridge runs along x, slopes toward front (-z) and back (+z). */
  function roofGeo(span, h, len) {
    const key = [span, h, len].join('|');
    if (roofCache[key]) return roofCache[key];
    const sh = new THREE.Shape();
    sh.moveTo(-span / 2, 0); sh.lineTo(span / 2, 0); sh.lineTo(0, h); sh.closePath();
    const g = new THREE.ExtrudeGeometry(sh, { depth: len, bevelEnabled: false });
    g.translate(0, 0, -len / 2);
    g.rotateY(Math.PI / 2);
    return (roofCache[key] = g);
  }
  function win(x, y, z, w, h, material) { const m = M(GEO.box, material || HM.lit, [x, y, z], [w || 0.026, h || 0.028, 0.004]); m.castShadow = false; return m; }
  function tree(x, z, s) {
    const t = new THREE.Group(); t.position.set(x, 0, z);
    t.add(M(GEO.cyl, HM.trunk, [0, 0.02 * s, 0], [0.012 * s, 0.04 * s, 0.012 * s]));
    t.add(M(GEO.sphere, HM.leaf, [0, 0.06 * s, 0], [0.055 * s, 0.06 * s, 0.055 * s]));
    return t;
  }
  /** Front of the house faces the outside edge of the board (local -z), toward the players. */
  function houseModel(level, groupColor, roofMat) {
    const R0 = roofMat || HM.roof;
    const g = new THREE.Group();
    const parts = { windows: [] };
    g.userData.parts = parts;
    if (level <= 0) return g;
    const fz = (d) => -d / 2 - 0.002;
    if (level >= 5) {
      // mini mansion: two floors, a center tower, columns, gold door, and windows that light up one by one
      const w = 0.2, d = 0.13, h = 0.16;
      g.add(M(GEO.box, HM.wall, [0, h / 2, 0], [w, h, d]));
      g.add(M(GEO.box, HM.trim, [0, 0.082, fz(d) + 0.001], [w + 0.006, 0.006, 0.006]));
      const roof = M(roofGeo(d + 0.03, 0.06, w + 0.03), R0, [0, h, 0]);
      g.add(roof);
      g.add(M(GEO.box, HM.wall, [0, 0.13, 0.0], [0.07, 0.26, 0.07]));
      g.add(M(GEO.cone, HM.gold, [0, 0.29, 0], [0.065, 0.06, 0.065]));
      g.add(M(GEO.box, groupColor, [0, 0.262, 0], [0.074, 0.008, 0.074]));
      for (const x of [-0.05, -0.022, 0.022, 0.05]) g.add(M(GEO.cyl, HM.trim, [x, 0.04, fz(d) - 0.016], [0.009, 0.08, 0.009]));
      g.add(M(GEO.box, HM.trim, [0, 0.084, fz(d) - 0.016], [0.12, 0.008, 0.034]));
      g.add(M(GEO.box, HM.porch, [0, 0.004, fz(d) - 0.02], [0.13, 0.008, 0.042]));
      g.add(M(GEO.box, HM.gold, [0, 0.03, fz(d)], [0.03, 0.05, 0.004]));
      for (const y of [0.045, 0.12]) for (const x of [-0.08, -0.05, 0.05, 0.08]) {
        const m = win(x, y, fz(d), 0.02, 0.03, HM.lit.clone());
        parts.windows.push(m); g.add(m);
      }
      const tw = win(0, 0.205, -0.037, 0.024, 0.03, HM.lit.clone()); parts.windows.push(tw); g.add(tw);
      g.add(tree(-0.125, -0.04, 1), tree(0.125, -0.04, 1));
      return g;
    }
    // body grows: taller at 2, wider at 4
    const w = level >= 4 ? 0.16 : 0.12, d = 0.1, h = level >= 2 ? 0.15 : 0.08;
    const body = M(GEO.box, HM.wall, [0, h / 2, 0], [w, h, d]);
    g.add(body);
    g.add(M(roofGeo(d + 0.026, 0.06, w + 0.02), R0, [0, h, 0]));
    g.add(M(GEO.box, R0, [w * 0.28, h + 0.045, 0.02], [0.018, 0.04, 0.018]));
    g.add(M(GEO.box, HM.door, [w * 0.22, 0.023, fz(d)], [0.026, 0.046, 0.004]));
    const w1 = win(-w * 0.2, 0.045, fz(d)); g.add(w1); parts.windows.push(w1);
    if (level >= 2) {
      g.add(M(GEO.box, groupColor, [0, 0.082, fz(d) + 0.001], [w + 0.004, 0.006, 0.004]));
      for (const x of [-w * 0.2, w * 0.2]) { const m = win(x, 0.115, fz(d)); g.add(m); parts.windows.push(m); }
    }
    if (level >= 3) {
      const wing = new THREE.Group();
      wing.position.set(w / 2, 0, 0.005);
      wing.add(M(GEO.box, HM.wall, [0.03, 0.04, 0], [0.06, 0.08, 0.08]));
      wing.add(M(roofGeo(0.096, 0.04, 0.07), R0, [0.03, 0.08, 0]));
      const ww = win(0.03, 0.042, -0.042); wing.add(ww); parts.windows.push(ww);
      g.add(wing);
      parts.wing = wing;
      const balcony = new THREE.Group();
      balcony.position.set(-w * 0.2, 0.088, fz(d));
      balcony.add(M(GEO.box, HM.trim, [0, 0, -0.016], [0.05, 0.005, 0.032]));
      balcony.add(M(GEO.box, groupColor, [0, 0.012, -0.031], [0.05, 0.02, 0.003]));
      g.add(balcony);
      parts.balcony = balcony;
    }
    if (level >= 4) {
      const porch = new THREE.Group();
      porch.position.set(w * 0.12, 0, fz(d));
      porch.add(M(GEO.box, HM.porch, [0, 0.004, -0.022], [0.09, 0.008, 0.044]));
      for (const x of [-0.04, 0.04]) porch.add(M(GEO.cyl, HM.trim, [x, 0.03, -0.04], [0.007, 0.052, 0.007]));
      porch.add(M(GEO.box, R0, [0, 0.059, -0.022], [0.1, 0.007, 0.05]));
      g.add(porch);
      parts.porch = porch;
      parts.trees = [tree(-w / 2 - 0.035, -0.035, 0.9), tree(-w / 2 - 0.03, 0.04, 0.75)];
      g.add(...parts.trees);
    }
    return g;
  }
  /** Show the model for a level on a tile (no animation). */
  function setHouse(t, level, i) {
    if (!t.house) return;
    if (t.houseLevel === level && t.house.children.length === (level ? 1 : 0)) { resetHouse(t); return; }
    t.house.clear();
    if (level > 0) t.house.add(houseModel(level, HM.gold, t.roofMat));
    t.houseLevel = level;
    resetHouse(t);
  }
  function resetHouse(t) {
    t.house.scale.setScalar(HOUSE_SCALE);
    const m = t.house.children[0];
    if (!m) return;
    m.scale.set(1, 1, 1);
    const p = m.userData.parts;
    if (p.wing) p.wing.scale.set(1, 1, 1);
    if (p.balcony) p.balcony.rotation.x = 0;
    if (p.porch) p.porch.scale.set(1, 1, 1);
    if (p.trees) p.trees.forEach((x) => x.scale.setScalar(1));
    p.windows.forEach((x) => { x.material.emissiveIntensity = 1.1; });
  }

  /* ---------- campus scenery ---------- */
  function buildCampus() {
    const c = new THREE.Group();
    // Ezekiel W. Cullen Building
    const ec = new THREE.Group(); ec.position.set(0, 0, -1.75);
    ec.add(M(GEO.box, MAT.limestone, [0, 0.28, 0], [2.4, 0.56, 0.7]));
    ec.add(M(GEO.box, MAT.limestone, [0, 0.62, 0], [0.9, 0.2, 0.6]));
    ec.add(M(GEO.box, MAT.stone, [0, 0.74, 0.02], [1.0, 0.04, 0.66]));
    for (let k = 0; k < 6; k++) ec.add(M(GEO.cyl, MAT.white, [-0.35 + k * 0.14, 0.25, 0.4], [0.06, 0.5, 0.06]));
    ec.add(M(GEO.box, MAT.limestone, [0, 0.53, 0.42], [0.95, 0.06, 0.16]));
    for (const x of [-0.85, -0.6, 0.6, 0.85]) for (const y of [0.2, 0.4]) ec.add(M(GEO.box, MAT.glass, [x, y, 0.352], [0.14, 0.1, 0.01]));
    c.add(ec);
    // Cullen Family Plaza fountains
    const fz = new THREE.Group(); fz.position.set(0, 0, 0.35);
    fz.add(M(new THREE.CylinderGeometry(0.85, 0.85, 0.04, 40), MAT.stone, [0, 0.02, 0]));
    fz.add(M(new THREE.CylinderGeometry(0.62, 0.66, 0.08, 40), MAT.stone, [0, 0.05, 0]));
    fz.add(M(new THREE.CylinderGeometry(0.57, 0.57, 0.02, 40), MAT.water, [0, 0.085, 0]));
    const jets = [];
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      const j = M(GEO.cyl, MAT.water, [Math.cos(a) * 0.35, 0.2, Math.sin(a) * 0.35], [0.03, 0.24, 0.03]);
      j.castShadow = false; jets.push(j); fz.add(j);
    }
    const mid = M(GEO.cyl, MAT.water, [0, 0.27, 0], [0.05, 0.38, 0.05]); mid.castShadow = false; jets.push(mid); fz.add(mid);
    for (const x of [-1.3, 1.3]) fz.add(M(GEO.box, MAT.water, [x, 0.03, 0], [0.7, 0.03, 0.34]));
    c.add(fz);
    api._jets = jets;
    // M.D. Anderson Library
    const lib = new THREE.Group(); lib.position.set(-2.35, 0, -1.55);
    lib.add(M(GEO.box, MAT.limestone, [0, 0.25, 0], [1.3, 0.5, 0.85]));
    lib.add(M(GEO.box, MAT.limestone, [0, 0.62, 0], [0.42, 0.74, 0.42]));
    for (let k = 0; k < 5; k++) lib.add(M(GEO.box, MAT.stone, [-0.16 + k * 0.08, 0.62, 0.215], [0.025, 0.66, 0.02]));
    c.add(lib);
    // CBB — brick with a glass atrium
    const cbb = new THREE.Group(); cbb.position.set(2.35, 0, -1.5);
    cbb.add(M(GEO.box, MAT.brick, [0, 0.35, 0], [1.3, 0.7, 0.75]));
    cbb.add(M(GEO.cyl, MAT.glass, [0, 0.42, 0.38], [0.45, 0.84, 0.45]));
    cbb.add(M(GEO.box, MAT.dark, [0, 0.71, 0], [1.32, 0.03, 0.77]));
    c.add(cbb);
    // PGH — tall brick block with banding
    const pgh = new THREE.Group(); pgh.position.set(-2.55, 0, 0.6);
    pgh.add(M(GEO.box, MAT.brick, [0, 0.55, 0], [0.7, 1.1, 0.6]));
    for (let k = 1; k < 6; k++) pgh.add(M(GEO.box, MAT.limestone, [0, k * 0.19, 0], [0.72, 0.03, 0.62]));
    c.add(pgh);
    // Fertitta Center — arena
    const fc = new THREE.Group(); fc.position.set(2.45, 0, 0.75);
    fc.add(M(new THREE.CylinderGeometry(0.72, 0.76, 0.36, 32), MAT.stone, [0, 0.18, 0], [1.15, 1, 0.85]));
    fc.add(M(new THREE.SphereGeometry(0.72, 32, 10, 0, Math.PI * 2, 0, Math.PI / 2), MAT.wall, [0, 0.36, 0], [1.15, 0.3, 0.85]));
    fc.add(M(new THREE.CylinderGeometry(0.735, 0.735, 0.06, 32), MAT.red, [0, 0.36, 0], [1.15, 1, 0.85]));
    c.add(fc);
    // TDECU Stadium — oval bowl and field
    const td = new THREE.Group(); td.position.set(-1.6, 0, 2.55);
    td.add(M(new THREE.CylinderGeometry(0.85, 0.95, 0.3, 32, 1, true), MAT.stone, [0, 0.15, 0], [1.25, 1, 0.75]));
    td.add(M(new THREE.CylinderGeometry(0.62, 0.62, 0.04, 32), MAT.field, [0, 0.03, 0], [1.25, 1, 0.75]));
    td.add(M(GEO.box, MAT.white, [0, 0.055, 0], [0.02, 0.005, 0.7]));
    td.add(M(GEO.box, MAT.red, [0, 0.31, -0.7], [1.0, 0.12, 0.05]));
    c.add(td);
    // bronze cougar statue (tappable)
    const st = new THREE.Group(); st.position.set(1.05, 0, 1.25);
    st.add(M(GEO.box, MAT.stone, [0, 0.08, 0], [0.32, 0.16, 0.2]));
    st.add(M(GEO.sphere, MAT.bronze, [0, 0.26, 0], [0.3, 0.16, 0.13]));
    st.add(M(GEO.sphere, MAT.bronze, [0.15, 0.36, 0.0], [0.12, 0.11, 0.11]));
    for (const x of [-0.1, 0.08]) st.add(M(GEO.cyl, MAT.bronze, [x, 0.2, 0.04], [0.04, 0.12, 0.04]));
    const paw = M(GEO.sphere, MAT.gold.clone(), [0.24, 0.3, 0.06], [0.07, 0.05, 0.06]);
    st.add(paw);
    st.add(M(GEO.cone, MAT.bronze, [0.12, 0.44, 0.03], [0.04, 0.06, 0.04]));
    st.add(M(GEO.cone, MAT.bronze, [0.19, 0.44, -0.02], [0.04, 0.06, 0.04]));
    st.traverse((o) => { if (o.isMesh) { o.userData.pick = { kind: 'statue' }; pick.push(o); } });
    api._statue = st; api._paw = paw;
    c.add(st);
    // trees (instanced: one geometry, one draw call per part)
    const spots = [[-3.3, -0.4], [-3.3, 1.6], [3.3, -0.4], [3.3, 2.0], [-0.9, 1.5], [0.6, -0.9], [-0.6, -0.9], [3.2, 3.2], [-3.2, 3.2], [-3.2, -3.1], [3.2, -3.1], [0.2, 3.3], [1.7, 3.3], [-1.2, -0.1], [1.2, -0.2]];
    const trunks = new THREE.InstancedMesh(GEO.cyl, MAT.wood, spots.length);
    const crowns = new THREE.InstancedMesh(GEO.sphere, mat(0x4f8a4b), spots.length);
    const m4 = new THREE.Matrix4();
    spots.forEach(([x, z], k) => {
      const s = 0.8 + ((k * 37) % 10) / 25;
      trunks.setMatrixAt(k, m4.compose(new THREE.Vector3(x, 0.1 * s, z), new THREE.Quaternion(), new THREE.Vector3(0.05 * s, 0.2 * s, 0.05 * s)));
      crowns.setMatrixAt(k, m4.compose(new THREE.Vector3(x, 0.3 * s, z), new THREE.Quaternion(), new THREE.Vector3(0.32 * s, 0.3 * s, 0.32 * s)));
    });
    trunks.castShadow = crowns.castShadow = true;
    c.add(trunks, crowns);
    // felt dice tray
    const tray = new THREE.Group(); tray.position.set(1.05, 0, 2.55);
    tray.add(M(GEO.box, MAT.felt, [0, 0.02, 0], [1.5, 0.04, 0.95]));
    for (const [x, z, w, d] of [[0, -0.5, 1.6, 0.06], [0, 0.5, 1.6, 0.06], [-0.78, 0, 0.06, 1.05], [0.78, 0, 0.06, 1.05]]) tray.add(M(GEO.box, MAT.wood, [x, 0.06, z], [w, 0.12, d]));
    c.add(tray);
    api._tray = tray;
    scene.add(c);
  }

  /* ---------- dice ---------- */
  // BoxGeometry face order: +x, -x, +y, -y, +z, -z  → values 3, 4, 1, 6, 2, 5 (opposite faces sum to 7)
  const FACE_VALUES = [3, 4, 1, 6, 2, 5];
  const FACE_NORMALS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  function pipTexture(v) {
    const cv = document.createElement('canvas'); cv.width = cv.height = 128;
    const g = cv.getContext('2d');
    g.fillStyle = '#fbfaf6'; g.fillRect(0, 0, 128, 128);
    const P = { 1: [[64, 64]], 2: [[34, 34], [94, 94]], 3: [[30, 30], [64, 64], [98, 98]], 4: [[34, 34], [94, 34], [34, 94], [94, 94]], 5: [[32, 32], [96, 32], [64, 64], [32, 96], [96, 96]], 6: [[34, 28], [94, 28], [34, 64], [94, 64], [34, 100], [94, 100]] };
    g.fillStyle = v === 1 ? '#c8102e' : '#1c1917';
    for (const [x, y] of P[v]) { g.beginPath(); g.arc(x, y, v === 1 ? 17 : 12, 0, Math.PI * 2); g.fill(); }
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }
  function buildDice() {
    const geo = new THREE.RoundedBoxGeometry(0.2, 0.2, 0.2, 4, 0.035);
    const mats = FACE_VALUES.map((v) => new THREE.MeshStandardMaterial({ map: pipTexture(v), roughness: 0.45 }));
    for (let k = 0; k < 2; k++) {
      const d = new THREE.Mesh(geo, mats);
      d.castShadow = true;
      d.position.set(api._tray.position.x + (k ? 0.22 : -0.22), 0.1, api._tray.position.z);
      scene.add(d);
      dice.push(d);
    }
    setDiceStatic([5, 2]);
  }
  /** Rotation that puts face value v on top, with a yaw so the pair doesn't look copy-pasted. */
  function faceUpQuat(v, yaw) {
    const e = { 1: [0, 0, 0], 6: [Math.PI, 0, 0], 3: [0, 0, Math.PI / 2], 4: [0, 0, -Math.PI / 2], 2: [-Math.PI / 2, 0, 0], 5: [Math.PI / 2, 0, 0] }[v];
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(e[0], e[1], e[2]));
    return new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw).multiply(q);
  }
  /** Which value is facing up for a die (used to verify the pose). */
  function upValue(d) {
    let best = -2, val = 0;
    FACE_NORMALS.forEach((n, k) => { const v = new THREE.Vector3(...n).applyQuaternion(d.quaternion); if (v.y > best) { best = v.y; val = FACE_VALUES[k]; } });
    return val;
  }
  const restSpot = (k) => new THREE.Vector3(api._tray.position.x + (k ? 0.24 : -0.24), 0.1, api._tray.position.z + (k ? 0.08 : -0.06));
  function setDiceStatic(vals) {
    dice.forEach((d, k) => { d.position.copy(restSpot(k)); d.quaternion.copy(faceUpQuat(vals[k], k ? 0.35 : -0.25)); });
  }

  /* =====================================================================
   * Characters
   * ===================================================================== */
  /** Long names show the first name on the board (the full name is everywhere else). */
  function plateLabel(name) {
    const n = String(name).trim();
    if (n.length <= 12) return n;
    const first = n.split(/\s+/)[0];
    return first.length >= 3 && first.length <= 12 ? first : n.slice(0, 11) + '…';
  }
  function nameplate(name, color) {
    const W = 320, cv = document.createElement('canvas'); cv.width = W; cv.height = 64;
    const g = cv.getContext('2d');
    let text = plateLabel(name), size = 30;
    // shrink the type to fit, then trim with an ellipsis as a last resort
    for (; size > 20; size -= 2) { g.font = `700 ${size}px "Barlow", sans-serif`; if (g.measureText(text).width <= W - 44) break; }
    while (g.measureText(text).width > W - 44 && text.length > 4) text = text.slice(0, -2) + '…';
    const w = Math.min(W - 8, g.measureText(text).width + 34);
    g.fillStyle = color; g.beginPath(); g.roundRect((W - w) / 2, 8, w, 46, 23); g.fill();
    g.strokeStyle = '#fff'; g.lineWidth = 3; g.stroke();
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, W / 2, 32);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
    sp.scale.set(0.62 * W / 256, 0.155, 1);
    sp.userData.base = sp.scale.clone();
    sp.renderOrder = 10;
    return sp;
  }
  /* ---------- pets: a little companion beside the character (cosmetic) ---------- */
  const PET_MAT = {};
  const pm = (hex, o) => PET_MAT[hex + (o ? JSON.stringify(o) : '')] || (PET_MAT[hex + (o ? JSON.stringify(o) : '')] = mat(hex, Object.assign({ roughness: 0.8 }, o || {})));
  function petEyes(g, y, z, gap, r) {
    for (const x of [-gap, gap]) {
      g.add(M(GEO.sphere, pm(0x1c1917, { roughness: 0.25 }), [x, y, z], [r * 2, r * 2.3, r * 1.2]));
      g.add(M(GEO.sphere, pm(0xffffff, { emissive: 0xffffff, emissiveIntensity: 0.6 }), [x + r * 0.35, y + r * 0.45, z + r * 0.5], [r * 0.7, r * 0.7, r * 0.5]));
    }
  }
  function petModel(kind) {
    const g = new THREE.Group(), body = new THREE.Group(), head = new THREE.Group();
    g.add(body); body.add(head);
    let tail = null;
    const S = (c, p, sc, r) => M(GEO.sphere, pm(c), p, sc, r);
    switch (kind) {
      case 'kitten': {
        body.add(S(0xf0a35e, [0, 0.08, 0], [0.17, 0.14, 0.2]));
        body.add(S(0xfff1de, [0, 0.07, 0.06], [0.11, 0.1, 0.1]));
        head.position.set(0, 0.17, 0.08);
        head.add(S(0xf0a35e, [0, 0, 0], [0.17, 0.15, 0.15]));
        for (const x of [-1, 1]) head.add(M(GEO.cone, pm(0xf0a35e), [0.05 * x, 0.08, 0], [0.05, 0.06, 0.03], [0, 0, -0.35 * x]));
        petEyes(head, 0.005, 0.07, 0.035, 0.012);
        head.add(S(0xff8fa3, [0, -0.025, 0.075], [0.018, 0.012, 0.01]));
        tail = new THREE.Group(); tail.position.set(0, 0.1, -0.09);
        tail.add(M(GEO.cyl, pm(0xf0a35e), [0, 0.06, -0.01], [0.025, 0.13, 0.025], [-0.3, 0, 0]));
        body.add(tail);
        break;
      }
      case 'pup': {
        body.add(S(0xf3dcb6, [0, 0.08, 0], [0.17, 0.14, 0.21]));
        head.position.set(0, 0.18, 0.08);
        head.add(S(0xf3dcb6, [0, 0, 0], [0.17, 0.15, 0.15]));
        head.add(S(0xfff6e8, [0, -0.025, 0.06], [0.09, 0.07, 0.07]));
        head.add(S(0x2a1d17, [0, -0.012, 0.095], [0.026, 0.02, 0.02]));
        for (const x of [-1, 1]) head.add(S(0x8a5a3c, [0.08 * x, 0.0, -0.01], [0.04, 0.09, 0.025], [0, 0, 0.3 * x]));
        petEyes(head, 0.02, 0.065, 0.035, 0.012);
        tail = new THREE.Group(); tail.position.set(0, 0.12, -0.1);
        tail.add(S(0xf3dcb6, [0, 0.03, -0.01], [0.035, 0.07, 0.035]));
        body.add(tail);
        break;
      }
      case 'duckling': {
        body.add(S(0xffd84a, [0, 0.075, 0], [0.15, 0.13, 0.18]));
        for (const x of [-1, 1]) body.add(S(0xf5c518, [0.075 * x, 0.08, -0.01], [0.03, 0.07, 0.1]));
        head.position.set(0, 0.17, 0.05);
        head.add(S(0xffd84a, [0, 0, 0], [0.12, 0.12, 0.12]));
        head.add(S(0xff8a1f, [0, -0.012, 0.065], [0.06, 0.022, 0.05]));
        petEyes(head, 0.015, 0.05, 0.03, 0.011);
        tail = new THREE.Group(); tail.position.set(0, 0.1, -0.09);
        tail.add(M(GEO.cone, pm(0xffd84a), [0, 0.01, -0.01], [0.05, 0.05, 0.03], [-1.2, 0, 0]));
        body.add(tail);
        break;
      }
      case 'hamster': {
        body.add(S(0xe0a96d, [0, 0.085, 0], [0.19, 0.16, 0.19]));
        body.add(S(0xfff3e2, [0, 0.07, 0.05], [0.13, 0.12, 0.1]));
        head.position.set(0, 0.14, 0.07);
        for (const x of [-1, 1]) head.add(S(0xe0a96d, [0.055 * x, 0.06, -0.01], [0.04, 0.04, 0.02]));
        for (const x of [-1, 1]) head.add(S(0xffb3c1, [0.06 * x, -0.015, 0.035], [0.035, 0.022, 0.02]));
        petEyes(head, 0.01, 0.045, 0.03, 0.011);
        head.add(S(0xff8fa3, [0, -0.012, 0.05], [0.014, 0.01, 0.01]));
        break;
      }
      default: { // frog
        body.add(S(0x6cc24a, [0, 0.06, 0], [0.19, 0.11, 0.18]));
        body.add(S(0xd8f0a8, [0, 0.05, 0.05], [0.13, 0.07, 0.1]));
        head.position.set(0, 0.1, 0.05);
        for (const x of [-1, 1]) { head.add(S(0x6cc24a, [0.045 * x, 0.04, 0], [0.06, 0.06, 0.06])); }
        petEyes(head, 0.045, 0.028, 0.045, 0.012);
        head.add(M(new THREE.TorusGeometry(0.03, 0.005, 5, 10, Math.PI), pm(0x1c1917), [0, -0.005, 0.07], null, [0, 0, Math.PI]));
        break;
      }
    }
    g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    g.userData.parts = { body, head, tail, kind };
    return g;
  }
  /** Pets sit by the character's right foot (in the character's own units, so they scale with it). */
  function setPet(ch, kind) {
    if ((ch.petKind || 'none') === (kind || 'none')) return;
    if (ch.pet) { ch.root.remove(ch.pet); ch.pet = null; }
    ch.petKind = kind || 'none';
    if (!kind || kind === 'none') return;
    ch.pet = petModel(kind);
    ch.pet.position.set(0.36, 0, 0.1);
    ch.pet.rotation.y = -0.35;
    ch.root.add(ch.pet);
  }
  /** Idle bob and tail wag; little hops while the owner walks, a happy bounce when they celebrate. */
  function petTick(ch, now) {
    const p = ch.pet && ch.pet.userData.parts;
    if (!p || reduced) return;
    const t = now / 1000 + (ch.petSeed || (ch.petSeed = Math.random() * 10));
    const walking = ch.current === 'Walk', party = ch.current === 'Celebrate';
    const hop = walking ? Math.abs(Math.sin(t * 10.5)) * 0.07 : party ? Math.abs(Math.sin(t * 7)) * 0.1 : 0;
    p.body.position.y = hop;
    const squash = walking || party ? 1 - Math.abs(Math.cos(t * (walking ? 10.5 : 7))) * 0.08 : 1 + Math.sin(t * 2.4) * 0.025;
    p.body.scale.set(1 / Math.sqrt(squash), squash, 1 / Math.sqrt(squash));
    p.head.rotation.z = Math.sin(t * 1.3) * 0.12;
    p.head.rotation.x = Math.sin(t * 0.9) * 0.06;
    if (p.tail) p.tail.rotation.y = Math.sin(t * (walking || party ? 16 : 6)) * 0.5;
  }
  function makeCharacter(look, color) {
    const gl = (look.body === 'student' ? models.student : models.animal) || models.student;
    const root = THREE.SkeletonUtils.clone(gl.scene);
    const mats = {}, nodes = {};
    root.traverse((o) => {
      nodes[o.name] = o;
      if (o.isMesh) {
        const n = o.material.name;
        if (!mats[n]) { mats[n] = o.material.clone(); mats[n].name = n; }
        o.material = mats[n];
        o.castShadow = true;
      }
    });
    mats.Sleeves = (mats.Outfit || new THREE.MeshStandardMaterial()).clone();
    root.traverse((o) => { if (o.isMesh && /^(Sleeve|Forearm)/.test(o.name)) o.material = mats.Sleeves; });
    const mixer = new THREE.AnimationMixer(root);
    const actions = {};
    for (const clip of gl.animations) actions[clip.name] = mixer.clipAction(clip);
    const ch = { root, mats, nodes, mixer, actions, look: null, color, current: null };
    applyLook(ch, look, color);
    play(ch, 'Idle');
    return ch;
  }
  function applyLook(ch, look, color) {
    const L = D.LOOKS, m = ch.mats, n = ch.nodes;
    const set = (k, c) => { if (m[k]) m[k].color.set(c); };
    if (look.body !== 'student') {
      const fur = new THREE.Color((L.fur[look.fur] || L.fur[0]).color);
      set('Fur', fur); set('FurLight', fur.clone().lerp(new THREE.Color('#ffffff'), 0.65)); set('FurDark', fur.clone().multiplyScalar(0.45));
      // show this animal's ears, snout and tail
      for (const b of L.body) if (b.animal) for (const part of ['Ears_', 'Snout_', 'Tail_']) if (n[part + b.k]) n[part + b.k].visible = b.k === look.body;
    } else {
      set('Skin', L.skin[look.skin]); set('Hair', L.hairColor[look.hairColor]);
      for (const h of L.hair) if (n['Hair_' + h.k]) n['Hair_' + h.k].visible = h.k === look.hair;
    }
    const o = L.outfit.find((x) => x.k === look.outfit) || L.outfit[0];
    set('Outfit', o.color || color); set('Sleeves', o.sleeves || o.color || color); set('Trim', o.trim);
    if (n.Hood) n.Hood.visible = !!o.hood;
    if (n.Patch) n.Patch.visible = !!o.patch;
    set('Pants', L.pants[look.pants]);
    const sh = L.shoes.find((x) => x.k === look.shoes) || L.shoes[0];
    set('Shoes', sh.color); set('Sole', sh.sole);
    if (n.Acc_Backpack) n.Acc_Backpack.visible = !!look.acc.backpack;
    if (n.Acc_Glasses) n.Acc_Glasses.visible = !!look.acc.glasses;
    if (n.Acc_GradCap) n.Acc_GradCap.visible = !!look.acc.cap;
    set('Pack', color); set('FlagCloth', color);
    if (n.Prop_Flag) n.Prop_Flag.visible = false;
    setPet(ch, look.pet);
    ch.look = JSON.stringify(look); ch.color = color;
  }
  function play(ch, name, once) {
    const a = ch.actions[name];
    if (!a) return Promise.resolve();
    const prev = ch.current && ch.actions[ch.current];
    a.reset();
    a.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
    a.clampWhenFinished = !!once;
    a.timeScale = speed;
    a.play();
    if (prev && prev !== a) a.crossFadeFrom(prev, reduced ? 0 : 0.18, false);
    ch.current = name;
    wake(once ? a.getClip().duration / speed + 0.3 : 2);
    if (!once) return Promise.resolve();
    return new Promise((res) => {
      const done = (e) => { if (e.action === a) { ch.mixer.removeEventListener('finished', done); res(); } };
      ch.mixer.addEventListener('finished', done);
      if (skipping || reduced) { a.time = a.getClip().duration; ch.mixer.update(0); res(); }
    }).then(() => { if (ch.current === name) play(ch, 'Idle'); });
  }
  const CHAR_SCALE = 0.56;
  function ensureCharacters(state) {
    for (const p of state.players) {
      const color = D.PLAYER_STYLES[p.style].color;
      const look = p.look || D.defaultLook(p.id);
      let ch = chars[p.id];
      const key = JSON.stringify(look) + color + look.body + '|' + p.name;
      if (ch && ch.key !== key) { scene.remove(ch.holder); ch = null; }
      if (!ch) {
        ch = makeCharacter(look, color);
        ch.key = key;
        ch.holder = new THREE.Group();
        ch.holder.userData.pid = p.id;
        ch.root.scale.setScalar(CHAR_SCALE);
        ch.holder.add(ch.root);
        ch.plate = nameplate(p.name, color);
        ch.plate.position.set(0, 0.8, 0);
        ch.holder.add(ch.plate);
        // turn highlight: a soft ring at the feet of the active player
        ch.ring = new THREE.Mesh(new THREE.RingGeometry(0.15, 0.2, 40), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, depthWrite: false }));
        ch.ring.rotation.x = -Math.PI / 2;
        ch.ring.position.y = 0.012;
        ch.ring.visible = false;
        ch.holder.add(ch.ring);
        scene.add(ch.holder);
        chars[p.id] = ch;
      }
      ch.holder.visible = !p.bankrupt;
    }
    // characters left over from a different match (e.g. the title-screen sample) stay hidden
    for (const pid of Object.keys(chars)) if (Number(pid) >= state.players.length) chars[pid].holder.visible = false;
  }
  function placements(state, pos, override) {
    const groups = {};
    for (const p of state.players) {
      if (p.bankrupt) continue;
      const inHold = override && override[p.id] != null ? override[p.id] : p.inHold && pos[p.id] === 10;
      const key = `${pos[p.id]}:${inHold ? 'h' : 'v'}`;
      (groups[key] = groups[key] || []).push(p.id);
    }
    const out = {};
    for (const key of Object.keys(groups)) {
      const [i, h] = key.split(':');
      const n = groups[key].length;
      groups[key].forEach((pid, k) => { out[pid] = Object.assign(slotPoint(Number(i), h === 'h', k, n), { k, n }); });
    }
    return out;
  }
  // At rest everyone faces the wide camera (which can be turned around the board), angled slightly along their row.
  // The player the cinematic camera is following faces that close-up camera instead.
  let yaw = 0;
  const Y_AXIS = new THREE.Vector3(0, 1, 0);
  function restHeading(i) {
    const t = TRAVEL[sideOf(i)];
    return (t[0] ? -t[0] : t[1]) * 0.25 + yaw;
  }
  function faceHeading(pid, i) {
    if (follow && !reduced && shot.pid === pid && shot.kind !== 'board') {
      const g = shotRig(shot);
      if (g) return g.az;
    }
    return restHeading(i);
  }
  const money = (n) => '$' + Number(n).toLocaleString('en-US');

  /* =====================================================================
   * Sync: make the scene match a state exactly (no animation)
   * ===================================================================== */
  function sync(state, opts) {
    if (!built) return;
    lastState = state;
    ensureCharacters(state);
    if (!animating) {
      shot = stateShot(state);
      think = thinkerOf(state);
    }
    const pos = (opts && opts.pos) || state.players.map((p) => p.pos);
    const pl = placements(state, pos);
    for (const p of state.players) {
      const ch = chars[p.id];
      if (!ch || p.bankrupt) continue;
      const t = pl[p.id];
      ch.holder.position.set(t.x, 0, t.z);
      ch.holder.rotation.y = ch.baseYaw = faceHeading(p.id, pos[p.id]);
      ch.root.position.x = 0; ch.root.rotation.z = 0;
      // several players on one space: smaller plates, stacked a little further apart, so every name stays readable
      const crowd = t.n >= 4 ? 0.7 : t.n === 3 ? 0.82 : 1;
      ch.plate.scale.copy(ch.plate.userData.base).multiplyScalar(crowd);
      ch.plate.position.y = 0.8 + (t.n > 1 ? t.k * 0.1 * crowd : 0);
      const active = state.phase !== 'gameOver' && p.id === state.current;
      ch.holder.scale.setScalar(active ? 1.08 : 1);
      ch.ring.visible = active;
      ch.plate.renderOrder = active ? 12 : 10; // the active player's name sits on top in a crowd
      ch.ring.material.opacity = 0.8;
      ch.ring.scale.setScalar(1);
    }
    for (const s of D.SPACES) {
      const t = tiles[s.i], pr = state.props[s.i];
      if (!t || !pr || !t.lot) continue;
      const owned = pr.owner != null;
      t.flag.visible = owned;
      t.flag.rotation.y = 0;
      t.flag.scale.set(1, 1, 1);
      if (owned) t.cloth.material.color.set(pr.mortgaged ? '#9b958c' : D.PLAYER_STYLES[state.players[pr.owner].style].color);
      if (t.sign) t.sign.visible = !owned;
      if (t.roofMat && owned) t.roofMat.color.set(D.PLAYER_STYLES[state.players[pr.owner].style].color);
      t.cloth.position.y = pr.mortgaged ? 0.2 : 0.36;
      t.plaque.visible = !!pr.mortgaged;
      if (t.house) setHouse(t, pr.level, s.i);
    }
    for (const i of [2, 34]) {
      const t = tiles[i];
      const open = state.challenge && state.challenge.deck === 'C' && state.players[state.challenge.pid].pos === i;
      t.lid.rotation.x = open ? -1.9 : 0;
      t.card.visible = !!open;
      t.card.position.y = open ? 0.38 : 0.1;
    }
    if (state.dice && !rollingDice) setDiceStatic(state.dice);
    if (opts && opts.snap) snapNext = true;
    wake();
  }

  /* =====================================================================
   * Tweens, render loop
   * ===================================================================== */
  let skipping = false, tweening = 0, awakeUntil = 0, looping = false, lastRender = 0;
  const tweens = new Set();
  const ease = {
    io: (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2), out: (t) => 1 - Math.pow(1 - t, 3), in: (t) => t * t * t, lin: (t) => t,
    back: (t) => { const c = 1.9; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); },
  };
  const clamp01 = (x) => Math.max(0, Math.min(1, x));
  function tween(ms, fn, e) {
    const f = e || ease.io;
    if (reduced || skipping || ms <= 0) { fn(1); return Promise.resolve(); }
    tweening++;
    return new Promise((res) => {
      const tw = { start: performance.now(), ms: ms / speed, fn: (t) => fn(f(t)), res };
      tweens.add(tw);
      wake();
    });
  }
  const sleep = (ms) => tween(ms, () => {});
  function runTweens(now) {
    for (const tw of [...tweens]) {
      const t = skipping ? 1 : Math.min(1, (now - tw.start) / tw.ms);
      tw.fn(t);
      if (t >= 1) { tweens.delete(tw); tweening--; tw.res(); }
    }
  }
  function wake(sec) {
    awakeUntil = Math.max(awakeUntil, performance.now() + (sec || 1.5) * 1000);
    if (!looping && renderer) { looping = true; clock.update(); requestAnimationFrame(loop); }
  }
  function loop(now) {
    clock.update(now);
    const dt = Math.min(0.05, clock.getDelta());
    runTweens(now);
    const camMoving = driveCamera(dt);
    const cues = liveCues();
    const busy = tweens.size || controls.enabled && dragging || now < awakeUntil || (camMoving && camView !== 'attract');
    // while only the idle turn cues are moving (bubble, ring, a fidgeting character) draw at ~30 fps
    if (busy || now - lastRender > 32) {
      const mdt = lastRender ? Math.min(0.1, (now - lastRender) / 1000) : dt;
      if (!reduced) for (const ch of Object.values(chars)) { ch.mixer.update(mdt); petTick(ch, now); }
      if (!reduced) ambient(now);
      if (api._jets && !reduced) api._jets.forEach((j, k) => { j.scale.y = (k === 6 ? 0.38 : 0.24) * (1 + 0.12 * Math.sin(now / 260 + k)); });
      animateCues(now, dt);
      if (controls.enabled) controls.update();
      renderer.render(scene, camera);
      renderInset();
      placeCues();
      lastRender = now;
    }
    if ((busy || cues) && !document.hidden && container.offsetParent !== null) requestAnimationFrame(loop);
    else looping = false;
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });

  /* =====================================================================
   * Cinematic turn camera
   * The camera is a rig (look-at point, azimuth, elevation, distance, and where on screen the
   * look-at point sits) driven by critically damped springs toward a goal "shot". Shots come from
   * the saved game state, so any change of goal — a new phase, Skip, a reload, Board View —
   * simply retargets the springs; transitions are always interruptible.
   * ===================================================================== */
  const E = window.CoogEngine;
  const KEYS = ['tx', 'ty', 'tz', 'az', 'el', 'dist', 'sx', 'sy'];
  const rig = { cur: null, vel: {} };
  let camView = 'follow';       // follow | board | overhead | explore
  let follow = true;
  let shot = { kind: 'board' }; // current goal shot
  let think = null;             // player whose decision is pending (thought bubble)
  let walking = null;           // { pid, at, left } while a character walks
  let snapNext = true, animating = false;
  let camTarget = new THREE.Vector3();

  const VIEWS = {
    angled: { pos: [0, 12.6, 10.4], target: [0, -0.3, 0.55] },
    overhead: { pos: [0, 17.5, 0.01], target: [0, 0, 0] },
  };
  /* Wide shots are fitted so the whole board fills the view at any size, leaving room for the HUD on top. */
  const fitCam = new THREE.PerspectiveCamera();
  const CORNERS = [];
  for (const x of [-HALF, HALF]) for (const z of [-HALF, HALF]) for (const y of [-0.28, 0.5]) CORNERS.push(new THREE.Vector3(x, y, z));
  const fitCache = {};
  function fitDistance(dir, target, az) {
    const a = camera.aspect || 1;
    const key = [a.toFixed(3), dir.x.toFixed(3), dir.y.toFixed(3), dir.z.toFixed(3), (az || 0).toFixed(3)].join('|');
    if (fitCache[key]) return fitCache[key];
    fitCam.fov = camera.fov; fitCam.aspect = a; fitCam.near = 0.1; fitCam.far = 200; fitCam.updateProjectionMatrix();
    const d0 = dir.clone().applyAxisAngle(Y_AXIS, az || 0);
    const t = target.clone().applyAxisAngle(Y_AXIS, az || 0);
    const fits = (dist) => {
      fitCam.position.copy(t).addScaledVector(d0, dist);
      fitCam.lookAt(t);
      fitCam.updateMatrixWorld();
      return CORNERS.every((c) => { const p = c.clone().project(fitCam); return Math.abs(p.x) < 0.94 && p.y > -0.93 && p.y < 0.8; });
    };
    let lo = 4, hi = 60;
    for (let k = 0; k < 24; k++) { const m = (lo + hi) / 2; if (fits(m)) hi = m; else lo = m; }
    return (fitCache[key] = hi);
  }
  /* Zoom and pan for the wide views (Board View, Overhead, and the wide shot between turns).
   * zoom 1 is the default framing, a little closer than "the whole board fits" so the board reads larger. */
  const ZOOM_MIN = 0.4, ZOOM_MAX = 1.35, CLOSER = { angled: 0.9, overhead: 0.9 };
  let zoom = 1;
  const pan = new THREE.Vector2();
  let panActive = false;
  const panLimit = () => HALF * Math.min(0.9, Math.max(0.3, 1.2 - zoom * 0.75));
  function clampPan() { const m = panLimit(); if (pan.length() > m) pan.setLength(m); }
  function viewPose(name, usePan) {
    const v = VIEWS[name] || VIEWS.angled;
    const t = new THREE.Vector3(...v.target);
    const dir = new THREE.Vector3(...v.pos).sub(t).normalize();
    const dist = fitDistance(dir, t, 0) * (CLOSER[name] || 1) * zoom;
    const p = t.clone().addScaledVector(dir, dist).applyAxisAngle(Y_AXIS, yaw);
    t.applyAxisAngle(Y_AXIS, yaw);
    if (usePan) { p.x += pan.x; p.z += pan.y; t.x += pan.x; t.z += pan.y; }
    return { pos: p, target: t };
  }
  /** Leave a follow close-up for the wide Board View (used when the player zooms or pans). */
  function toBoardView() {
    if (follow && shot.kind !== 'board' && !reduced) { camView = 'board'; follow = false; if (api.onViewChange) api.onViewChange(camView); }
  }
  function zoomTo(z, silent) {
    const nz = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, z));
    if (camView === 'explore') {
      // in Explore, move along the line of sight instead
      const off = camera.position.clone().sub(controls.target);
      const len = Math.max(controls.minDistance, Math.min(controls.maxDistance, off.length() * nz / zoom));
      camera.position.copy(controls.target).addScaledVector(off.normalize(), len);
      zoom = nz; wake(); return;
    }
    if (!silent) toBoardView();
    zoom = nz;
    clampPan();
    wake(1.5);
    if (!silent && api.onZoom) api.onZoom(zoom);
  }
  function panByPixels(dx, dy) {
    if (!rig.cur) return;
    const h = container.clientHeight || 1;
    const k = 2 * rig.cur.dist * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / h;
    const az = rig.cur.az, kv = k / Math.max(0.55, Math.sin(rig.cur.el));
    // dragging the board right moves the look-at point left; dragging down moves it away from the camera
    pan.x += -Math.cos(az) * dx * k + -Math.sin(az) * dy * kv;
    pan.y += Math.sin(az) * dx * k + -Math.cos(az) * dy * kv;
    clampPan();
    wake(1);
  }
  /** Title-screen "attract" shot: a slow orbit around the campus. */
  let attractStart = 0;
  function attractRig() {
    const v = VIEWS.angled;
    const t = new THREE.Vector3(0, 0, 0);
    const dir = new THREE.Vector3(...v.pos).sub(new THREE.Vector3(...v.target)).normalize();
    dir.y *= 0.82; dir.normalize();
    const dist = Math.max(fitDistance(dir, t, 0), fitDistance(dir, t, Math.PI / 4)) * 0.94;
    const az = reduced ? 0.5 : 0.5 + (performance.now() - attractStart) / 1000 * 0.07;
    // leave the menu card its own side of the screen: right of it on wide screens, above it on phones
    const w = container.clientWidth, h = container.clientHeight, wide = w >= 900;
    const k = wide ? 1.3 : w / h < 0.8 ? 0.98 : 1.2;
    const r = rigFromPose({ pos: t.clone().addScaledVector(dir, dist * k).applyAxisAngle(Y_AXIS, az), target: t });
    r.ty = -0.4;
    r.sx = wide ? 0.7 : 0.5;
    r.sy = wide ? 0.5 : w / h < 0.8 ? 0.2 : 0.3;
    return r;
  }
  function rigFromPose(p, sx, sy) {
    const d = p.pos.clone().sub(p.target), dist = d.length();
    return { tx: p.target.x, ty: p.target.y, tz: p.target.z, az: Math.atan2(d.x, d.z), el: Math.asin(Math.min(1, d.y / dist)), dist, sx: sx == null ? 0.5 : sx, sy: sy == null ? 0.5 : sy };
  }
  function poseNow() { return { pos: camera.position.clone(), target: camTarget.clone() }; }
  function applyPose(p) { camera.position.copy(p.pos); camTarget.copy(p.target); camera.lookAt(camTarget); controls.target.copy(camTarget); }
  function applyRig(r) {
    const ce = Math.cos(r.el);
    camTarget.set(r.tx, r.ty, r.tz);
    camera.position.set(r.tx + r.dist * Math.sin(r.az) * ce, r.ty + r.dist * Math.sin(r.el), r.tz + r.dist * Math.cos(r.az) * ce);
    camera.lookAt(camTarget);
    controls.target.copy(camTarget);
    setOffset(r.sx, r.sy);
  }
  /** Shift the image so the look-at point sits at (sx, sy) of the view — room for the bubble and the panel. */
  function setOffset(sx, sy) {
    const w = container.clientWidth, h = container.clientHeight;
    if (!w || !h) return;
    const ox = (0.5 - sx) * w, oy = (0.5 - sy) * h;
    if (Math.abs(ox) < 0.5 && Math.abs(oy) < 0.5) { if (camera.view && camera.view.enabled) camera.clearViewOffset(); return; }
    camera.setViewOffset(w, h, ox, oy, w, h);
  }
  const wrapAngle = (a) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };

  function outwardOf(i) {
    const r = rectOf(i);
    if (r.side !== 'corner') { const n = INWARD[r.side]; return [-n[0], -n[1]]; }
    const f = frame(i), l = Math.hypot(f.cx, f.cz) || 1;
    return [f.cx / l, f.cz / l];
  }
  function travelAt(i) { const t = TRAVEL[sideOf(i)]; return t[0] || t[1] ? t : TRAVEL[sideOf((i + 1) % 40)]; }
  const wideLayout = () => container.clientWidth >= 640;
  /** A close shot on space i: the camera stands outside the board, a little behind the direction of travel. */
  function closeRig(focus, i, o) {
    const out = outwardOf(i), t = travelAt(i), back = o.back == null ? 0.3 : o.back;
    const az = Math.atan2(out[0] - t[0] * back, out[1] - t[1] * back);
    const a = camera.aspect || 1, fit = a < 1.1 ? 1.1 / a : 1;
    const wide = wideLayout();
    return {
      tx: focus.x, ty: focus.y, tz: focus.z, az, el: o.el, dist: o.dist * fit * (o.panel && !wide ? 0.88 : 1),
      sx: o.panel && wide ? 0.37 : 0.5,
      // phones: the HUD sits on top and the panel along the bottom, so keep the face and bubble in the middle band
      sy: o.panel ? (wide ? 0.56 : 0.6) : 0.54,
    };
  }
  function charPos(pid) { const ch = chars[pid]; return ch && ch.holder.visible ? ch.holder.position : null; }
  function spotOf(i) {
    const t = tiles[i];
    if (t && t.lot) return t.lot.position;
    if (t && t.box) return t.box.position;
    const f = frame(i); return new THREE.Vector3(f.cx, 0, f.cz);
  }
  function housePos(i) {
    const t = tiles[i], v = new THREE.Vector3();
    if (t && t.house) t.house.getWorldPosition(v); else v.copy(spotOf(i));
    return v;
  }
  /** Goal rig for a shot, recomputed every frame so it tracks moving characters. */
  function shotRig(s) {
    const c = s.pid != null ? charPos(s.pid) : null;
    if (s.kind === 'board' || !c) return null;
    switch (s.kind) {
      case 'pair': {
        const o = charPos(s.other);
        if (!o) return null;
        return pairRig(c, o, s.space, 0.55);
      }
      case 'roll': {
        const T = api._tray.position;
        const sep = Math.hypot(c.x - T.x, c.z - T.z);
        const f = new THREE.Vector3().lerpVectors(c, T, 0.5); f.y = 0.2;
        const v = sep > 0.01 ? [(c.x - T.x) / sep, (c.z - T.z) / sep] : [0, 1];
        // look across the line from character to tray (from the outside of the board), so both stay in frame
        const out = outwardOf(s.space != null ? s.space : lastState ? lastState.players[s.pid].pos : 0);
        let perp = [v[1], -v[0]];
        if (perp[0] * out[0] + perp[1] * out[1] < 0) perp = [-perp[0], -perp[1]];
        const k = Math.min(1, sep / 3);
        const dx = perp[0] * k + v[0] * (1.1 - k), dz = perp[1] * k + v[1] * (1.1 - k);
        // far enough that both ends of the character→tray line fit across the view
        const a = camera.aspect || 1, half = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
        const dist = Math.max(2.8, (sep * 0.5 + 0.9) / (half * Math.min(a, 1.7)), (sep * 0.3 + 0.9) / half);
        return { tx: f.x, ty: f.y, tz: f.z, az: Math.atan2(dx, dz), el: 0.86, dist, sx: 0.5, sy: 0.5 };
      }
      case 'walk': {
        const at = walking ? walking.at : s.space, t = travelAt(at);
        const f = new THREE.Vector3(c.x + t[0] * 0.6, 0.22, c.z + t[1] * 0.6);
        return closeRig(f, at, { el: 0.66, dist: 3.5, back: 0.6 });
      }
      case 'land': case 'plant': case 'build': {
        const L = s.kind === 'build' ? housePos(s.space) : spotOf(s.space);
        const f = new THREE.Vector3().lerpVectors(c, L, 0.5); f.y = s.kind === 'plant' ? 0.2 : 0.24;
        // from the side and a little above, so the character never hides the building behind them
        const o = { land: { el: 0.72, dist: 3.3 }, plant: { el: 0.62, dist: 2.6 }, build: { el: 0.7, dist: 3.8 } }[s.kind];
        return closeRig(f, s.space, Object.assign({ back: 0.85, panel: true }, o));
      }
      case 'box': {
        const L = spotOf(s.space);
        const f = new THREE.Vector3().lerpVectors(c, L, 0.6); f.y = 0.2;
        return closeRig(f, s.space, { el: 0.62, dist: 2.3, back: 0.25 });
      }
      default: return null;
    }
  }
  /** Frame two points (two characters) side by side, seen from outside the board. */
  function pairRig(c, T, space, y) {
    const sep = Math.hypot(c.x - T.x, c.z - T.z);
    const f = new THREE.Vector3().lerpVectors(c, T, 0.5); f.y = y;
    const v = sep > 0.01 ? [(c.x - T.x) / sep, (c.z - T.z) / sep] : [0, 1];
    const fo = Math.hypot(f.x, f.z) || 1;
    const out = space != null ? outwardOf(space) : [f.x / fo, f.z / fo];
    let perp = [v[1], -v[0]];
    if (perp[0] * out[0] + perp[1] * out[1] < 0) perp = [-perp[0], -perp[1]];
    const a = camera.aspect || 1, half = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const dist = Math.max(2.6, (sep * 0.5 + 0.9) / (half * Math.min(a, 1.7)), (sep * 0.3 + 0.9) / half);
    return { tx: f.x, ty: f.y, tz: f.z, az: Math.atan2(perp[0] + v[0] * 0.25, perp[1] + v[1] * 0.25), el: 0.62, dist, sx: 0.5, sy: 0.5 };
  }
  function boardRig(name) { return rigFromPose(viewPose(name, !follow)); }
  function goalRig() {
    if (camView === 'attract') return attractRig();
    if (camView === 'overhead' || (follow && reduced)) return boardRig('overhead');
    if (!follow) return boardRig('angled');
    return shotRig(shot) || boardRig('angled');
  }
  function omegaFor(k) {
    if (camView === 'attract') return 6;
    if (panActive) return 14;
    if (shot.kind === 'walk' && follow) return k === 'tx' || k === 'tz' ? 9 : k === 'az' ? 2.6 : 4;
    return k === 'az' ? 3.4 : 3.6;
  }
  // the property panel only fits beside the character in a follow close-up
  function markFraming() {
    const close = camView === 'follow' && !reduced && !['board', 'roll', 'walk', 'pair'].includes(shot.kind);
    const v = close ? 'close' : 'wide';
    if (container.dataset.framing !== v) container.dataset.framing = v;
  }
  function driveCamera(dt) {
    if (container) markFraming();
    if (!built || controls.enabled || camView === 'explore') return false;
    const goal = goalRig();
    if (!rig.cur || snapNext || skipping || reduced) {
      rig.cur = Object.assign({}, goal); rig.vel = {}; snapNext = false;
      applyRig(rig.cur);
      return false;
    }
    let moving = false;
    for (const k of KEYS) {
      const x = rig.cur[k];
      const g = k === 'az' ? x + wrapAngle(goal[k] - x) : goal[k];
      const w = omegaFor(k), d = x - g, v = rig.vel[k] || 0;
      const e = Math.exp(-w * dt), tmp = (v + w * d) * dt;
      const nv = (v - w * tmp) * e, nd = (d + tmp) * e;
      rig.cur[k] = g + nd; rig.vel[k] = nv;
      if (Math.abs(nd) > 2e-4 || Math.abs(nv) > 2e-4) moving = true;
    }
    applyRig(rig.cur);
    return moving;
  }

  /** Camera choice from the UI: follow (cinematic), board (wide angled), overhead, explore (free orbit). */
  function setCamera(view, instant) {
    if (!built) { camView = view; follow = view === 'follow'; return Promise.resolve(); }
    const wasExplore = camView === 'explore';
    if (view === 'attract' && camView !== 'attract') attractStart = performance.now();
    camView = view;
    follow = view === 'follow';
    if (view === 'explore') {
      rig.cur = rigFromPose(poseNow());
      setOffset(0.5, 0.5);
      controls.enabled = true;
      wake(3);
      return Promise.resolve();
    }
    controls.enabled = false;
    if (view === 'follow') pan.set(0, 0);
    if (wasExplore || !rig.cur) { rig.cur = rigFromPose(poseNow()); rig.vel = {}; }
    if (instant) snapNext = true;
    if (lastState && !animating) sync(lastState);
    wake(2);
    return Promise.resolve();
  }
  /** Turn the view around the board by quarter turns (dir = +1 left, -1 right). */
  async function rotate(dir) {
    if (!built) return camView;
    const delta = dir * Math.PI / 2;
    yaw = Math.round((yaw + delta) / (Math.PI / 2)) * (Math.PI / 2);
    // turning while following a close-up switches to the wide Board View at the new angle
    if (follow && shot.kind !== 'board') { camView = 'board'; follow = false; }
    const heads = Object.entries(chars).filter(([pid, c]) => c.holder.visible && !(follow && Number(pid) === shot.pid && shot.kind !== 'board')).map(([, c]) => [c, c.holder.rotation.y]);
    if (camView === 'explore') {
      const from = poseNow();
      controls.enabled = false;
      await tween(750, (k) => {
        applyPose({ pos: from.pos.clone().applyAxisAngle(Y_AXIS, delta * k), target: from.target.clone().applyAxisAngle(Y_AXIS, delta * k) });
        for (const [c, h] of heads) c.holder.rotation.y = h + delta * k;
      });
      controls.enabled = true;
    } else {
      await tween(750, (k) => { for (const [c, h] of heads) c.holder.rotation.y = h + delta * k; });
    }
    if (lastState && !animating) sync(lastState);
    wake();
    return camView;
  }
  function setYaw(steps) { yaw = (steps || 0) * Math.PI / 2; snapNext = true; }
  function moveCamera(to, ms) {
    const from = poseNow();
    return tween(ms, (t) => applyPose({ pos: from.pos.clone().lerp(to.pos, t), target: from.target.clone().lerp(to.target, t) }));
  }
  /** Fly to a space and leave the camera in Explore mode there. */
  function focus(i) {
    if (!built) return Promise.resolve();
    const f = frame(i), sp = standPoint(i);
    const target = new THREE.Vector3(sp.x, 0.25, sp.z);
    const out = new THREE.Vector3(-f.n[0], 0, -f.n[1]);
    const pos = target.clone().add(out.multiplyScalar(1.6)).add(new THREE.Vector3(0, 1.2, 0));
    if (!(f.n[0] || f.n[1])) pos.set(target.x, 1.6, target.z + 1.8);
    camView = 'explore'; follow = false;
    controls.enabled = false;
    setOffset(0.5, 0.5);
    return moveCamera({ pos, target }, 600).then(() => { controls.enabled = true; wake(2); });
  }

  /** Which shot the saved state calls for. */
  function stateShot(s) {
    if (!s || s.phase === 'gameOver') return { kind: 'board' };
    const pid = s.current, p = s.players[pid];
    if (p.bankrupt) return { kind: 'board' };
    switch (s.phase) {
      case 'preRoll': return s.extraRoll && !p.inHold ? { kind: 'roll', pid } : { kind: 'board', pid };
      case 'rolled': return { kind: 'roll', pid };
      case 'awaitBuy': return { kind: 'land', pid, space: s.pending.space };
      case 'auction': return { kind: 'land', pid, space: s.auction.space };
      case 'challenge': {
        const c = s.challenge;
        return c.deck === 'C' ? { kind: 'box', pid: c.pid, space: s.players[c.pid].pos } : { kind: 'land', pid, space: p.pos };
      }
      default: return { kind: 'land', pid, space: p.pos };
    }
  }
  /** Whose choice the game is waiting on (gets the thought bubble). Rolling isn't a choice. */
  function thinkerOf(s) {
    if (!s || s.phase === 'gameOver' || s.phase === 'preRoll') return null;
    const a = E ? E.actingPlayer(s) : s.current;
    return a == null || s.players[a].bankrupt ? null : a;
  }

  /* ---------- turn cues: thought bubble, step count, turn ring, idle fidget ---------- */
  let bubbleEl = null, stepEl = null, noteTimer = null;
  function cueEls() {
    if (bubbleEl) return;
    bubbleEl = document.createElement('div');
    bubbleEl.className = 'think-bubble';
    bubbleEl.innerHTML = '<span class="tb-cloud"><i></i><i></i><i></i></span><span class="tb-tail a"></span><span class="tb-tail b"></span>';
    bubbleEl.hidden = true;
    stepEl = document.createElement('div');
    stepEl.className = 'step-badge';
    stepEl.hidden = true;
    overlay.append(bubbleEl, stepEl);
  }
  const showBubble = () => camView !== 'attract' && think != null && !animating && !!chars[think] && chars[think].holder.visible;
  function liveCues() {
    if (camView === 'attract') return !reduced;
    if (!built || !lastState) return false;
    if (showBubble()) return true;
    if (walking) return true;
    return !reduced && lastState.phase === 'preRoll' && !lastState.extraRoll && !animating;
  }
  const headPoint = (ch, extra) => ch.holder.position.clone().add(new THREE.Vector3(0, (ch.plate.position.y + 0.09 + (extra || 0)) * ch.holder.scale.y, 0));
  function placeAt(el, v) {
    const p = v.clone().project(camera);
    const w = container.clientWidth, h = container.clientHeight;
    const x = (p.x + 1) / 2 * w, y = (1 - p.y) / 2 * h;
    const off = p.z > 1 || x < -40 || x > w + 40 || y < -40 || y > h + 40;
    el.style.visibility = off ? 'hidden' : '';
    el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
  }
  const floaters = new Set();
  function floater(pid, html, cls, ms) {
    if (!overlay || !chars[pid]) return;
    for (const f of [...floaters]) if (f.pid === pid && f.el.className === 'world-floater ' + (cls || '')) { f.el.remove(); floaters.delete(f); }
    const el = document.createElement('div');
    el.className = 'world-floater ' + (cls || '');
    el.innerHTML = html;
    overlay.appendChild(el);
    const f = { el, pid, until: performance.now() + ms };
    floaters.add(f);
    placeAt(el, headPoint(chars[pid], 0.05));
    wake(ms / 1000 + 0.2);
    setTimeout(() => { el.remove(); floaters.delete(f); }, ms);
  }
  function placeCues() {
    if (!overlay) return;
    for (const f of floaters) if (chars[f.pid]) placeAt(f.el, headPoint(chars[f.pid], 0.05));
    cueEls();
    const b = showBubble();
    bubbleEl.hidden = !b;
    if (b) { placeAt(bubbleEl, headPoint(chars[think], 0.02)); bubbleEl.classList.toggle('is-still', reduced); }
    const w = walking && chars[walking.pid];
    stepEl.hidden = !w;
    if (w) {
      const txt = String(walking.left);
      if (stepEl.dataset.n !== txt) { stepEl.dataset.n = txt; stepEl.innerHTML = `<strong>${txt}</strong><span>${walking.left === 1 ? 'step' : 'steps'}</span>`; }
      placeAt(stepEl, headPoint(w, 0.02));
    }
  }
  function animateCues(now, dt) {
    if (!lastState) return;
    // turn ring pulses while the active player is up to roll
    const cur = chars[lastState.current];
    if (cur && cur.ring.visible) {
      const pulse = !reduced && !animating && lastState.phase === 'preRoll';
      const k = pulse ? 0.5 + 0.5 * Math.sin(now / 320) : 0.6;
      cur.ring.material.opacity = 0.45 + 0.45 * k;
      cur.ring.scale.setScalar(1 + (pulse ? 0.12 * k : 0));
    }
    // the deciding character glances toward the building and shifts their weight
    if (showBubble() && !reduced) {
      const ch = chars[think];
      const i = shot.space != null && think === shot.pid ? shot.space : null;
      let goal = ch.baseYaw == null ? ch.holder.rotation.y : ch.baseYaw;
      if (i != null && (now / 1000) % 6.5 > 3.6 && (now / 1000) % 6.5 < 5.4) goal = dirTo(ch.holder.position, spotOf(i));
      ch.holder.rotation.y += wrapAngle(goal - ch.holder.rotation.y) * Math.min(1, dt * 4);
      ch.root.position.x = Math.sin(now / 760) * 0.012;
      ch.root.rotation.z = Math.sin(now / 760) * 0.035;
    }
  }
  /** A short note pinned to the top of the 3D view (used when animations are skipped or reduced). */
  function note(text, ms) {
    if (!overlay) return;
    let el = overlay.querySelector('.world-note');
    if (!el) { el = document.createElement('div'); el.className = 'world-note'; overlay.appendChild(el); }
    el.textContent = text;
    el.hidden = false;
    clearTimeout(noteTimer);
    noteTimer = setTimeout(() => { el.hidden = true; }, ms || 2600);
  }

  /* ---------- construction inset: a small second camera on a remote tile ---------- */
  let inset = null;
  function openInset(i, caption) {
    closeInset();
    const el = document.createElement('div');
    el.className = 'world-inset';
    el.innerHTML = `<span class="wi-cap"></span>`;
    el.querySelector('.wi-cap').textContent = caption;
    overlay.appendChild(el);
    const cam = new THREE.PerspectiveCamera(34, 4 / 3, 0.05, 50);
    const h = housePos(i), out = outwardOf(i), t = travelAt(i);
    const az = Math.atan2(out[0] - t[0] * 0.5, out[1] - t[1] * 0.5);
    cam.position.set(h.x + Math.sin(az) * 1.05, 0.62, h.z + Math.cos(az) * 1.05);
    cam.lookAt(h.x, 0.1, h.z);
    inset = { i, el, cam };
    wake();
  }
  function insetCaption(text) { if (inset) { inset.el.querySelector('.wi-cap').textContent = text; inset.el.classList.add('is-done'); } }
  function closeInset() { if (inset) { inset.el.remove(); inset = null; wake(); } }
  function renderInset() {
    if (!inset) return;
    const box = inset.el.getBoundingClientRect(), host = container.getBoundingClientRect();
    const w = Math.round(box.width) - 6, h = Math.round(box.height) - 6;
    if (w < 20 || h < 20) return;
    const x = Math.round(box.left - host.left) + 3, y = Math.round(host.bottom - box.bottom) + 3;
    inset.cam.aspect = w / h; inset.cam.updateProjectionMatrix();
    renderer.setScissorTest(true);
    renderer.setViewport(x, y, w, h); renderer.setScissor(x, y, w, h);
    renderer.render(scene, inset.cam);
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, container.clientWidth, container.clientHeight);
  }

  /* ---------- overlay labels ---------- */
  function project(v) {
    const p = v.clone().project(camera);
    return { x: (p.x + 1) / 2 * container.clientWidth, y: (1 - p.y) / 2 * container.clientHeight };
  }
  function label(text, at, cls, ms) {
    if (skipping || reduced) return;
    const el = document.createElement('div');
    el.className = 'world-label ' + (cls || '');
    el.textContent = text;
    overlay.appendChild(el);
    const place = () => { const p = project(at); el.style.left = p.x + 'px'; el.style.top = p.y + 'px'; };
    place();
    const timer = setInterval(place, 50);
    setTimeout(() => { clearInterval(timer); el.remove(); }, ms || 2200);
  }

  /** Briefly change the shot for a featured moment (planting a flag, building, opening a box).
   * Repeat actions within a few seconds keep the camera where it is and play at double speed. */
  let lastFeature = 0;
  async function feature(tempShot, hold) {
    const repeat = performance.now() - lastFeature < 5000;
    lastFeature = performance.now();
    const s0 = speed;
    if (repeat) speed *= 2;
    try {
      if (tempShot && follow && !reduced) {
        const changed = tempShot.kind !== shot.kind || tempShot.space !== shot.space;
        shot = tempShot;
        if (changed && !repeat) await sleep(450);
      }
      await hold();
    } finally { speed = s0; lastFeature = performance.now(); }
  }

  /* =====================================================================
   * Animations for game events
   * ===================================================================== */
  let rollingDice = false;
  let throwHint = null;
  async function tossDice(pid, vals) {
    const ch = chars[pid];
    rollingDice = true;
    sound('dice');
    if (ch) play(ch, 'TossDice', true);
    await sleep(320);
    const from = ch ? ch.holder.position.clone().add(new THREE.Vector3(0, 0.32, 0)) : new THREE.Vector3(0, 0.6, 3.5);
    const dir = throwHint || new THREE.Vector2(0, -1);
    throwHint = null;
    const spins = dice.map(() => new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6)));
    const axis = dice.map(() => new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize());
    const targets = vals.map((v, k) => faceUpQuat(v, (k ? 0.35 : -0.25) + (dir.x || 0) * 0.3));
    const ends = [restSpot(0), restSpot(1)];
    // flight: an arc from the hand to the felt, tumbling
    await tween(560, (t) => {
      dice.forEach((d, k) => {
        const p = from.clone().lerp(ends[k], t);
        p.y += Math.sin(Math.PI * t) * 1.1 + (1 - t) * 0.1;
        d.position.copy(p);
        d.quaternion.copy(spins[k]).multiply(new THREE.Quaternion().setFromAxisAngle(axis[k], t * 14));
      });
    }, ease.lin);
    sound('clack');
    // settle: quaternion slerp into the face-up pose with a small bounce
    const start = dice.map((d) => d.quaternion.clone());
    await tween(380, (t) => {
      dice.forEach((d, k) => {
        d.quaternion.slerpQuaternions(start[k], targets[k], ease.out(t));
        d.position.y = 0.1 + Math.abs(Math.sin(t * Math.PI * 2)) * 0.09 * (1 - t);
      });
    }, ease.lin);
    dice.forEach((d, k) => { d.quaternion.copy(targets[k]); d.position.copy(ends[k]); });
    rollingDice = false;
    label(`${vals[0]} + ${vals[1]} = ${vals[0] + vals[1]}`, api._tray.position.clone().add(new THREE.Vector3(0, 0.5, 0)), 'is-dice', 1800);
  }
  function dirTo(a, b) { return Math.atan2(b.x - a.x, b.z - a.z); }
  async function turnTo(ch, heading, ms) {
    const from = ch.holder.rotation.y;
    const d = wrapAngle(heading - from);
    await tween(ms, (t) => { ch.holder.rotation.y = from + d * t; });
  }
  /** Walk space by space (tracked by the camera), or — for card moves across the board and trips to
   * Academic Hold — a quick hop while the camera makes a brief transition to the destination. */
  async function walk(state, pos, m, dash) {
    const ch = chars[m.pid];
    if (!ch) return;
    if (m.jump || !m.steps || dash) {
      const a = ch.holder.position.clone();
      pos[m.pid] = m.to;
      const b = placements(state, pos, { [m.pid]: state.players[m.pid].inHold && m.to === 10 })[m.pid];
      const end = new THREE.Vector3(b.x, 0, b.z);
      if (m.pid === state.current) shot = { kind: 'land', pid: m.pid, space: m.to };
      await turnTo(ch, dirTo(a, end), 160);
      sound('whoosh');
      await tween(800, (t) => { ch.holder.position.lerpVectors(a, end, t); ch.holder.position.y = Math.sin(Math.PI * t) * 1.4; });
      ch.holder.position.y = 0;
      await turnTo(ch, faceHeading(m.pid, m.to), 160);
      return;
    }
    play(ch, 'Walk');
    const dir = Math.sign(m.steps), n = Math.abs(m.steps);
    const per = Math.max(110, Math.min(260, 2600 / n));
    let at = m.from;
    walking = { pid: m.pid, at, left: n };
    if (m.pid === state.current) shot = { kind: 'walk', pid: m.pid, space: at };
    try {
      for (let k = 0; k < n; k++) {
        const next = (at + dir + 40) % 40;
        pos[m.pid] = next;
        const others = placements(state, pos, { [m.pid]: false });
        const target = k === n - 1 ? others[m.pid] : standPoint(next);
        const a = ch.holder.position.clone(), b = new THREE.Vector3(target.x, 0, target.z);
        const heading = dirTo(a, b);
        const diff = wrapAngle(heading - ch.holder.rotation.y);
        // turn toward the next edge at corners (any noticeable change of heading); otherwise just face forward
        if (Math.abs(diff) > 0.35) await turnTo(ch, heading, 140);
        else ch.holder.rotation.y = heading;
        if (k % 2 === 0) sound('step');
        await tween(per, (t) => { ch.holder.position.lerpVectors(a, b, t); });
        at = next;
        walking.at = at; walking.left = n - k - 1;
      }
    } finally { walking = null; }
    play(ch, 'Idle');
    if (m.pid === state.current) shot = { kind: 'land', pid: m.pid, space: m.to };
    await turnTo(ch, faceHeading(m.pid, m.to), 200);
  }

  async function buyAnim(state, i, pid) {
    const t = tiles[i], ch = chars[pid];
    if (!t || !t.flag) return;
    const color = D.PLAYER_STYLES[state.players[pid].style].color;
    const onTile = state.players[pid].pos === i;
    await feature(onTile ? { kind: 'plant', pid, space: i } : null, async () => {
      if (ch && onTile) {
        ch.nodes.Prop_Flag.visible = true;
        const step = ch.holder.position.clone();
        const lot = spotOf(i);
        const toward = new THREE.Vector3(lot.x, 0, lot.z).sub(step).multiplyScalar(0.25);
        await turnTo(ch, dirTo(step, lot), 140);
        await tween(200, (k) => { ch.holder.position.copy(step).addScaledVector(toward, k); });
        const planting = play(ch, 'PlantFlag', true);
        await sleep(780);
        ch.nodes.Prop_Flag.visible = false;
        showFlag(t, color);
        sound('flag');
        await planting;
        await tween(200, (k) => { ch.holder.position.copy(step).addScaledVector(toward, 1 - k); });
      } else {
        showFlag(t, color);
        sound('flag');
        if (ch) play(ch, 'Celebrate', true);
        await sleep(600);
      }
      const at = new THREE.Vector3(t.lot.position.x, 0.6, t.lot.position.z);
      label(`${D.SPACES[i].short} · ${money(D.SPACES[i].price)}`, at, 'is-buy', 1600);
      await sleep(300);
    });
  }
  function showFlag(t, color) {
    t.flag.visible = true;
    t.cloth.material.color.set(color);
    if (t.roofMat) t.roofMat.color.set(color);
    if (t.sign && t.sign.visible) {
      // the sign pops down as the flag goes up
      const sg = t.sign;
      tween(260, (k) => sg.scale.set(1, Math.max(0.01, 1 - k), 1), ease.io).then(() => { sg.visible = false; sg.scale.set(1, 1, 1); });
    }
    t.cloth.position.y = 0.36;
    t.flag.scale.set(1, 0.01, 1);
    tween(320, (k) => t.flag.scale.set(1, Math.max(0.01, k), 1), ease.out);
  }
  async function outlineGroup(g) {
    const lines = D.GROUPS[g].members.map((i) => {
      const r = rectOf(i);
      const geo = new THREE.EdgesGeometry(new THREE.BoxGeometry(r.x1 - r.x0 - 0.04, 0.02, r.z1 - r.z0 - 0.04));
      const l = new THREE.LineSegments(geo, MAT.outline.clone());
      l.position.set((r.x0 + r.x1) / 2, 0.02, (r.z0 + r.z1) / 2);
      scene.add(l);
      return l;
    });
    const mid = tiles[D.GROUPS[g].members[1] || D.GROUPS[g].members[0]].lot.position;
    label(`${D.GROUPS[g].short || D.GROUPS[g].name} set complete — building is available`, new THREE.Vector3(mid.x, 0.7, mid.z), 'is-set', 2400);
    sound('chime');
    await tween(1400, (t) => lines.forEach((l) => { l.material.opacity = 0.4 + 0.6 * Math.abs(Math.sin(t * Math.PI * 3)); l.material.transparent = true; }));
    lines.forEach((l) => { scene.remove(l); l.geometry.dispose(); });
  }

  /* ---------- toy house upgrades: squash, stretch, overshoot, bounce ---------- */
  // y-scale over a regular pop: starts squashed, stretches past 1, then settles with a small bounce
  const bounceY = (k) => 1 - 0.6 * Math.exp(-4.2 * k) * Math.cos(2.6 * Math.PI * k);
  function squashTo(obj, y) { const xz = 1 / Math.sqrt(Math.max(0.05, y)); obj.scale.set(xz, y, xz); }
  let starTex = null;
  function starTexture() {
    if (starTex) return starTex;
    const cv = document.createElement('canvas'); cv.width = cv.height = 64;
    const g = cv.getContext('2d');
    g.fillStyle = '#ffd23f'; g.strokeStyle = '#fff6c9'; g.lineWidth = 3;
    g.beginPath();
    for (let k = 0; k < 10; k++) { const r = k % 2 ? 12 : 28, a = -Math.PI / 2 + k * Math.PI / 5; g.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r); }
    g.closePath(); g.fill(); g.stroke();
    starTex = new THREE.CanvasTexture(cv); starTex.colorSpace = THREE.SRGBColorSpace;
    return starTex;
  }
  async function houseAnim(i, from, to) {
    const t = tiles[i];
    if (!t || !t.house) return;
    const H = t.house, old = H.children[0] || null;
    const next = to > 0 ? houseModel(to, HM.gold, t.roofMat) : null;
    const swap = () => { H.clear(); if (next) H.add(next); t.houseLevel = to; };
    if (to < from) {
      // selling: a quick shrink back to the smaller house
      sound('thunk');
      await tween(200, (k) => { if (old) old.scale.set(1 + 0.12 * k, Math.max(0.05, 1 - 0.6 * k), 1 + 0.12 * k); }, ease.in);
      swap();
      if (next) await tween(200, (k) => squashTo(next, 0.7 + 0.3 * ease.back(k)), ease.lin);
      return;
    }
    if (to > R.maxExpansions) { await mansionAnim(t, old, next); return; }
    // anticipation squash, then the new stage pops out, stretches past full size and bounces to rest (~0.7 s)
    if (old) await tween(130, (k) => old.scale.set(1 + 0.18 * k, 1 - 0.32 * k, 1 + 0.18 * k), ease.out);
    swap();
    sound('pop');
    const p = next.userData.parts;
    const grow = !old;
    await tween(570, (k) => {
      squashTo(next, bounceY(k));
      if (grow) next.scale.multiplyScalar(Math.min(1, 0.05 + k / 0.22));
      if (p.wing && to === 3) p.wing.scale.set(Math.max(0.01, ease.back(clamp01((k - 0.12) / 0.45))), 1, 1);
      if (p.balcony && to === 3) p.balcony.rotation.x = (Math.PI / 2) * (1 - ease.back(clamp01((k - 0.3) / 0.5)));
      if (p.porch && to === 4) p.porch.scale.set(1, 1, Math.max(0.01, ease.back(clamp01((k - 0.15) / 0.45))));
      if (p.trees && to === 4) p.trees.forEach((tr, n) => tr.scale.setScalar(Math.max(0.01, ease.back(clamp01((k - 0.3 - n * 0.12) / 0.4)))));
    }, ease.lin);
    resetHouse(t);
  }
  /** Landmark Upgrade (~1.2 s): squish, a puff of cloud, the mini mansion pops out with gold stars,
   * its windows light up one by one, then the owner's flag gives a little wave. */
  async function mansionAnim(t, old, next) {
    const H = t.house;
    if (old) await tween(200, (k) => old.scale.set(1 + 0.3 * k, Math.max(0.08, 1 - 0.85 * k), 1 + 0.3 * k), ease.in);
    const fx = new THREE.Group();
    H.add(fx);
    const puffMat = new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, roughness: 1 });
    const puffs = [];
    for (let k = 0; k < 9; k++) {
      const a = (k / 9) * Math.PI * 2, r = 0.09 + (k % 3) * 0.02;
      const m = new THREE.Mesh(GEO.sphere, puffMat);
      m.position.set(Math.cos(a) * r, 0.04 + (k % 2) * 0.05, Math.sin(a) * r * 0.8);
      m.userData.base = m.position.clone();
      puffs.push(m); fx.add(m);
    }
    const starMat = new THREE.SpriteMaterial({ map: starTexture(), transparent: true, depthTest: false });
    const stars = [];
    for (let k = 0; k < 7; k++) {
      const s = new THREE.Sprite(starMat); s.renderOrder = 11;
      const a = (k / 7) * Math.PI * 2 + 0.3;
      s.userData.dir = new THREE.Vector3(Math.cos(a), 1.4 + (k % 3) * 0.3, Math.sin(a) * 0.6);
      s.scale.setScalar(0.001);
      stars.push(s); fx.add(s);
    }
    // the swap happens inside the puff, so the change reads as a transformation
    H.children.filter((c) => c !== fx).forEach((c) => H.remove(c));
    next.scale.set(0.01, 0.01, 0.01);
    H.add(next);
    t.houseLevel = R.maxLevel;
    const wins = next.userData.parts.windows;
    wins.forEach((w) => { w.material.emissiveIntensity = 0; });
    sound('pop');
    await tween(560, (k) => {
      puffs.forEach((m) => { const s = 0.04 + 0.1 * ease.out(Math.min(1, k * 1.6)); m.scale.setScalar(s); m.position.copy(m.userData.base).multiplyScalar(1 + k * 0.6); });
      puffMat.opacity = 0.95 * (1 - clamp01((k - 0.35) / 0.65));
      const pop = clamp01((k - 0.12) / 0.88);
      squashTo(next, bounceY(pop));
      next.scale.multiplyScalar(Math.min(1, 0.05 + pop / 0.2));
      stars.forEach((s) => { const q = clamp01((k - 0.15) / 0.85); s.position.copy(s.userData.dir).multiplyScalar(0.16 * ease.out(q)); s.scale.setScalar(0.06 * Math.sin(Math.PI * q) + 0.001); });
    }, ease.lin);
    H.remove(fx);
    puffMat.dispose(); starMat.dispose();
    resetHouse(t);
    wins.forEach((w) => { w.material.emissiveIntensity = 0; });
    sound('sparkle');
    await tween(220, (k) => wins.forEach((w, n) => { w.material.emissiveIntensity = k * wins.length > n ? 1.1 : 0; }), ease.lin);
    wins.forEach((w) => { w.material.emissiveIntensity = 1.1; });
    if (t.flag.visible) await tween(220, (k) => { t.flag.rotation.y = Math.sin(k * Math.PI * 3) * 0.4 * (1 - k); }, ease.lin);
    t.flag.rotation.y = 0;
  }
  async function buildAnim(state, i, level, from, to) {
    const t = tiles[i];
    if (!t || !t.house) return;
    const owner = state.props[i].owner, ch = chars[owner];
    const cur = state.current;
    const lm = level > R.maxExpansions;
    const what = lm ? 'Landmark Upgrade' : `Expansion ${level}`;
    const rent = `${what} · Rent ${money(from)} → ${money(to)}`;
    const here = owner === cur && state.players[cur].pos === i;
    const closeUp = follow && !reduced && shot.kind !== 'board';
    if (!here && closeUp) {
      // the main camera stays with the active player; the construction plays in a small inset
      const repeat = performance.now() - lastFeature < 5000;
      lastFeature = performance.now();
      const s0 = speed;
      if (repeat) speed *= 2;
      try {
        openInset(i, `${D.SPACES[i].short} · ${what}`);
        if (ch) play(ch, 'Build', true);
        await sleep(200);
        await houseAnim(i, level - 1, level);
        insetCaption(`${D.SPACES[i].short} · ${rent}`);
        await sleep(lm ? 1100 : 900);
      } finally { closeInset(); speed = s0; lastFeature = performance.now(); }
      return;
    }
    await feature(here ? { kind: 'build', pid: cur, space: i } : null, async () => {
      if (ch) play(ch, 'Build', true);
      await houseAnim(i, level - 1, level);
      label(rent, housePos(i).add(new THREE.Vector3(0, 0.45, 0)), 'is-rent', 2400);
      await sleep(lm ? 600 : 300);
    });
  }
  async function sellAnim(state, i, prevLevel, level) {
    const t = tiles[i];
    if (!t || !t.house) return;
    const cur = state.current;
    const remote = follow && !reduced && shot.kind !== 'board' && !(state.players[cur].pos === i);
    if (remote) openInset(i, `${D.SPACES[i].short} · ${level ? `down to ${level > R.maxExpansions ? 'Landmark' : level + ' Expansion' + (level === 1 ? '' : 's')}` : 'Expansion sold'}`);
    try {
      await houseAnim(i, prevLevel, level);
      if (remote) await sleep(450);
    } finally { if (remote) closeInset(); }
  }
  async function challengeOpen(state) {
    const c = state.challenge;
    const i = state.players[c.pid].pos;
    const t = tiles[i];
    if (!t || !t.box) return;
    await feature({ kind: 'box', pid: c.pid, space: i }, async () => {
      sound('chime');
      t.card.visible = true;
      await tween(420, (k) => { t.lid.rotation.x = -1.9 * k; }, ease.out);
      await tween(500, (k) => { t.card.position.y = 0.1 + 0.28 * k; t.card.rotation.y = k * Math.PI * 2; }, ease.out);
      label(D.CARD_BY_ID[c.cardId].title, new THREE.Vector3(t.box.position.x, 0.75, t.box.position.z), 'is-card', 1600);
      if (c.opp != null) {
        const a = chars[c.pid], b = chars[c.opp];
        if (a) play(a, 'Celebrate', true);
        if (b) play(b, 'Build', true);
      }
      await sleep(500);
    });
  }

  /* =====================================================================
   * Just-for-fun throws. Purely cosmetic: nothing here reads or changes the game state.
   * ===================================================================== */
  const FX = {
    paper: mat(0xfdfcf7), red: mat(0xc8102e), gold: mat(0xf6be00), water: new THREE.MeshStandardMaterial({ color: 0x4aa8e8, transparent: true, opacity: 0.85, roughness: 0.15 }),
    crust: mat(0xd9a45b), cream: mat(0xfffaf0, { roughness: 0.5 }), dart: mat(0xff7a1a), tip: mat(0x2f6db5),
  };
  let planeGeo = null;
  function projectile(item) {
    const g = new THREE.Group();
    switch (item) {
      case 'plane': {
        if (!planeGeo) {
          const sh = new THREE.Shape(); sh.moveTo(0, 0.12); sh.lineTo(0.06, -0.06); sh.lineTo(0, -0.03); sh.lineTo(-0.06, -0.06); sh.closePath();
          planeGeo = new THREE.ExtrudeGeometry(sh, { depth: 0.006, bevelEnabled: false });
          planeGeo.rotateX(-Math.PI / 2);
        }
        const m = new THREE.Mesh(planeGeo, FX.paper); m.castShadow = true;
        g.add(m);
        g.add(M(GEO.box, FX.paper, [0, 0.012, 0.02], [0.004, 0.022, 0.1]));
        break;
      }
      case 'finger':
        g.add(M(GEO.box, FX.red, [0, 0, 0], [0.09, 0.1, 0.05]));
        g.add(M(GEO.box, FX.red, [0.012, 0.09, 0], [0.026, 0.09, 0.03]));
        g.add(M(GEO.box, FX.gold, [0, -0.01, 0.027], [0.05, 0.03, 0.003]));
        break;
      case 'balloon':
        g.add(M(GEO.sphere, FX.water, [0, 0, 0], [0.1, 0.12, 0.1]));
        g.add(M(GEO.cone, FX.water, [0, -0.07, 0], [0.02, 0.025, 0.02], [Math.PI, 0, 0]));
        break;
      case 'pie':
        g.add(M(new THREE.CylinderGeometry(0.075, 0.06, 0.03, 18), FX.crust, [0, 0, 0]));
        g.add(M(GEO.sphere, FX.cream, [0, 0.018, 0], [0.13, 0.04, 0.13]));
        break;
      case 'dart':
        g.add(M(GEO.cyl, FX.dart, [0, 0, 0], [0.016, 0.07, 0.016], [Math.PI / 2, 0, 0]));
        g.add(M(GEO.sphere, FX.tip, [0, 0, 0.04], [0.022, 0.022, 0.02]));
        break;
      default: // confetti popper
        g.add(M(GEO.cone, FX.gold, [0, 0, 0], [0.05, 0.1, 0.05], [Math.PI / 2, 0, 0]));
    }
    return g;
  }
  const headOf = (ch) => ch.holder.position.clone().add(new THREE.Vector3(0, 0.5 * ch.holder.scale.y, 0));
  /** Fly an object from a to b along an arc; resolves on arrival. */
  async function fly(obj, a, b, ms, arc, spin) {
    scene.add(obj);
    const dir = b.clone().sub(a);
    const look = Math.atan2(dir.x, dir.z);
    await tween(ms, (t) => {
      obj.position.lerpVectors(a, b, t);
      obj.position.y += Math.sin(Math.PI * t) * arc;
      if (spin === 'tumble') obj.rotation.set(t * 9, look, t * 5);
      else if (spin === 'spin') obj.rotation.set(0, look + t * 10, 0);
      else { obj.rotation.set(0, look, 0); obj.rotation.x = -Math.cos(Math.PI * t) * 0.6; } // nose follows the arc
    }, ease.lin);
  }
  /** Drop an object to the ground with a little bounce, then remove it. */
  function dropAway(obj, away) {
    const from = obj.position.clone(), r0 = obj.rotation.clone();
    const to = from.clone().add(new THREE.Vector3(away.x * 0.25, 0, away.z * 0.25)); to.y = 0.03;
    tween(520, (t) => {
      obj.position.lerpVectors(from, to, t);
      obj.position.y = from.y + (to.y - from.y) * t * t + Math.sin(Math.PI * t) * 0.12;
      obj.rotation.set(r0.x + t * 4, r0.y, r0.z + t * 3);
    }, ease.lin).then(() => tween(500, (t) => obj.scale.setScalar(Math.max(0.01, 1 - t)))).then(() => scene.remove(obj));
  }
  function burst(at, mats, n, spread, life) {
    const bits = [];
    for (let k = 0; k < n; k++) {
      const m = M(k % 3 ? GEO.sphere : GEO.box, mats[k % mats.length], [at.x, at.y, at.z], [0.03, 0.03, 0.03]);
      m.castShadow = false;
      const a = Math.random() * Math.PI * 2, up = 0.4 + Math.random() * 0.8;
      m.userData.v = new THREE.Vector3(Math.cos(a) * spread * (0.5 + Math.random()), up, Math.sin(a) * spread * (0.5 + Math.random()));
      scene.add(m); bits.push(m);
    }
    return tween(life, (t) => bits.forEach((m) => {
      const v = m.userData.v;
      m.position.set(at.x + v.x * t, Math.max(0.02, at.y + v.y * t - 1.6 * t * t), at.z + v.z * t);
      m.rotation.set(t * 8, t * 6, 0);
      m.scale.setScalar(0.03 * (1 - t * 0.6));
    }), ease.lin).then(() => bits.forEach((m) => scene.remove(m)));
  }
  /** The target staggers, then turns to glare at the thrower. */
  async function react(target, thrower, face) {
    const h0 = target.holder.position.clone();
    const away = h0.clone().sub(thrower.holder.position).setY(0).normalize().multiplyScalar(0.06);
    await tween(420, (t) => {
      target.holder.rotation.z = Math.sin(t * Math.PI * 5) * 0.16 * (1 - t);
      target.holder.position.copy(h0).addScaledVector(away, Math.sin(Math.PI * t));
      target.holder.position.y = Math.sin(Math.PI * t) * 0.05;
    }, ease.lin);
    target.holder.rotation.z = 0;
    target.holder.position.copy(h0);
    floater(target.pid, face, 'is-face', 1700);
    await turnTo(target, dirTo(target.holder.position, thrower.holder.position), 200);
  }
  let throwing = false;
  async function throwAt(fromPid, toPid, item, line, opts) {
    if (!built || throwing || animating) return;
    reduced = !!(opts && opts.reduced);
    const rapid = !!(opts && opts.rapid), last = !opts || opts.last !== false;
    const s0 = speed;
    speed = rapid ? 2.4 : 1;
    const a = chars[fromPid], b = chars[toPid];
    if (!a || !b || !a.holder.visible || !b.holder.visible) return;
    a.pid = fromPid; b.pid = toPid;
    const faces = ['😤', '😠', '🙄', '😡', '😒'];
    const face = faces[Math.floor(Math.random() * faces.length)];
    throwing = true; animating = true;
    think = null; placeCues();
    try {
      if (line) floater(fromPid, `<span>${String(line).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))}</span>`, 'is-speech', reduced ? 2200 : 2600);
      if (reduced) {
        floater(toPid, face, 'is-face', 2200);
        await new Promise((r) => setTimeout(r, 600));
        return;
      }
      if (follow) {
        const same = shot.kind === 'pair' && shot.pid === fromPid && shot.other === toPid;
        shot = { kind: 'pair', pid: fromPid, other: toPid, space: lastState ? lastState.players[fromPid].pos : null };
        if (!same) await sleep(500);
      }
      if (!rapid) await turnTo(a, dirTo(a.holder.position, b.holder.position), 200);
      else a.holder.rotation.y = dirTo(a.holder.position, b.holder.position);
      const hand = a.holder.position.clone().add(new THREE.Vector3(0, 0.36, 0)).addScaledVector(b.holder.position.clone().sub(a.holder.position).setY(0).normalize(), 0.08);
      const target = headOf(b);
      const d = hand.distanceTo(target);
      const away = target.clone().sub(hand).setY(0).normalize();
      if (item === 'darts') {
        // "shooting": three foam darts in quick succession on a flat arc
        play(a, 'Build', true);
        const shots = [0, 1, 2].map((k) => (async () => {
          await sleep(k * 150);
          sound('pew');
          const dart = projectile('dart');
          const jitter = new THREE.Vector3((Math.random() - 0.5) * 0.08, (Math.random() - 0.4) * 0.08, (Math.random() - 0.5) * 0.08);
          await fly(dart, hand, target.clone().add(jitter), Math.min(520, 200 + d * 40), 0.08 + d * 0.02, 'point');
          if (k === 0) react(b, a, face);
          sound('boing');
          dropAway(dart, away);
        })());
        await Promise.all(shots);
        await sleep(rapid ? 60 : 300);
      } else {
        play(a, 'TossDice', true);
        await sleep(280);
        sound('whoosh');
        const obj = projectile(item === 'confetti' ? 'popper' : item);
        const ms = Math.min(1100, 450 + d * 90), arc = 0.35 + d * 0.16;
        await fly(obj, hand, target, ms, arc, item === 'plane' ? 'point' : item === 'pie' ? 'spin' : 'tumble');
        const at = target.clone();
        if (item === 'balloon') {
          scene.remove(obj);
          sound('splat');
          burst(at, [FX.water], 16, 0.5, 700);
          const puddle = M(new THREE.CircleGeometry(0.2, 24), FX.water.clone(), [b.holder.position.x, 0.012, b.holder.position.z], null, [-Math.PI / 2, 0, 0]);
          puddle.castShadow = false;
          scene.add(puddle);
          tween(1800, (t) => { puddle.material.opacity = 0.7 * (1 - t); puddle.scale.setScalar(0.6 + t * 0.6); }).then(() => scene.remove(puddle));
        } else if (item === 'pie') {
          scene.remove(obj);
          sound('splat');
          // a dollop of cream stays stuck to their face for a moment
          const splat = M(GEO.sphere, FX.cream.clone(), [0, 0.5, 0], [0.16, 0.12, 0.06]);
          splat.material.transparent = true;
          const local = b.holder.worldToLocal(hand.clone()).setY(0).normalize();
          splat.position.set(local.x * 0.1, 0.5, local.z * 0.1);
          splat.lookAt(b.holder.localToWorld(new THREE.Vector3(local.x, 0.5, local.z)));
          b.holder.add(splat);
          burst(at, [FX.cream], 8, 0.25, 500);
          tween(2400, (t) => { splat.material.opacity = t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3; }).then(() => b.holder.remove(splat));
        } else if (item === 'confetti') {
          scene.remove(obj);
          sound('pop'); sound('sparkle');
          burst(at, [FX.red, FX.gold, FX.tip, FX.paper, mat(0x1d8a4e)], 34, 0.6, 1100);
        } else {
          sound('boing');
          dropAway(obj, away);
        }
        // in a quick run the target's stagger overlaps the next throw
        if (rapid && !last) { react(b, a, face); await sleep(120); } else await react(b, a, face);
      }
      // the thrower enjoys it a little too much (once, at the end of a run of throws)
      if (last) { await play(a, 'Celebrate', true); await sleep(200); }
    } finally {
      throwing = false;
      animating = false;
      skipping = false;
      speed = s0;
      if (last && lastState) sync(lastState);
    }
  }

  /** Rent note for an upgrade when its animation didn't play (skipped or reduced motion). */
  function buildNote(prev, next) {
    const b = next.lastBuild;
    if (!b || b.seq !== next.seq - 1 || !prev.props[b.space] || next.props[b.space].level <= prev.props[b.space].level) return;
    const lm = b.level > R.maxExpansions;
    note(`${D.SPACES[b.space].short} · ${lm ? 'Landmark Upgrade' : `Expansion ${b.level}`} · Rent ${money(b.from)} → ${money(b.to)}`);
  }

  async function animate(prev, next, action, opts) {
    if (!built) { sync(next); return; }
    reduced = !!(opts && opts.reduced);
    speed = (opts && opts.speed) || 1;
    // the thought bubble clears as soon as the player commits
    think = null;
    placeCues();
    if (reduced) { sync(next); buildNote(prev, next); return; }
    ensureCharacters(next);
    animating = true;
    const pos = prev.players.map((p) => p.pos);
    let skipped = false;
    try {
      const rollish = action.type === 'roll' || action.type === 'rubPaw';
      if (rollish) {
        const was = shot.kind;
        shot = { kind: 'roll', pid: next.current };
        if (was === 'board' && follow) await sleep(450);
        await tossDice(next.current, next.dice);
      }
      const moves = next.anim || [];
      const byRoll = rollish || action.type === 'keepRoll';
      for (let k = 0; k < moves.length; k++) {
        const m = moves[k];
        const dash = !(byRoll && k === 0) && Math.abs(m.steps) > 6;
        await walk(next, pos, m, dash);
      }
      // ownership & building changes
      for (const s of D.SPACES) {
        const a = prev.props[s.i], b = next.props[s.i];
        if (!a || !b) continue;
        if (a.owner == null && b.owner != null) {
          await buyAnim(next, s.i, b.owner);
          const g = s.group;
          if (g && D.GROUPS[g].members.every((m) => next.props[m].owner === b.owner) && !D.GROUPS[g].members.every((m) => prev.props[m].owner === b.owner)) await outlineGroup(g);
        } else if (a.owner != null && b.owner != null && a.owner !== b.owner) {
          const t = tiles[s.i];
          const c0 = t.cloth.material.color.clone(), c1 = new THREE.Color(D.PLAYER_STYLES[next.players[b.owner].style].color);
          sound('flag');
          await tween(450, (k) => { t.cloth.material.color.copy(c0).lerp(c1, k); if (t.roofMat) t.roofMat.color.copy(t.cloth.material.color); });
          const g = s.group;
          if (g && D.GROUPS[g].members.every((m) => next.props[m].owner === b.owner) && !D.GROUPS[g].members.every((m) => prev.props[m].owner === b.owner)) await outlineGroup(g);
        }
        if (b.level > a.level && next.lastBuild && next.lastBuild.space === s.i) await buildAnim(next, s.i, b.level, next.lastBuild.from, next.lastBuild.to);
        else if (b.level < a.level) await sellAnim(next, s.i, a.level, b.level);
        if (b.mortgaged !== a.mortgaged) {
          const t = tiles[s.i];
          sound(b.mortgaged ? 'thunk' : 'coin');
          await tween(300, (k) => { t.cloth.position.y = b.mortgaged ? 0.36 - 0.16 * k : 0.2 + 0.16 * k; });
        }
      }
      if (!prev.challenge && next.challenge && next.challenge.deck === 'C') await challengeOpen(next);
      if (prev.challenge && prev.challenge.stage !== 'result' && next.challenge && next.challenge.stage === 'result' && next.challenge.outcome === 'win') {
        const w = chars[next.challenge.pid];
        if (w) { sound('fanfare'); play(w, 'Celebrate', true); }
      }
      if (next.phase === 'gameOver' && prev.phase !== 'gameOver') for (const pid of next.winners || []) if (chars[pid]) play(chars[pid], 'Celebrate', true);
    } finally {
      skipped = skipping;
      skipping = false;
      animating = false;
      walking = null;
      closeInset();
      sync(next);
      if (skipped) buildNote(prev, next);
    }
  }

  /* ---------- pointer: tile picking, statue, drag-to-throw ---------- */
  let dragging = false, downAt = null;
  const ray = new THREE.Raycaster();
  function bindPointer() {
    const el = renderer.domElement;
    const pts = new Map();
    let pinch = null, panFrom = null, gesture = false;
    const wideView = () => !controls.enabled && camView !== 'attract' && (camView === 'board' || camView === 'overhead' || (follow && (shot.kind === 'board' || reduced)));
    const spread = () => { const [a, b] = [...pts.values()]; return Math.hypot(a.x - b.x, a.y - b.y) || 1; };
    el.addEventListener('pointerdown', (e) => {
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 2 && camView !== 'attract' && !controls.enabled) { pinch = { d: spread(), z: zoom }; panFrom = null; gesture = true; }
      downAt = { x: e.clientX, y: e.clientY, t: performance.now(), type: e.pointerType };
      dragging = true; wake();
    });
    el.addEventListener('pointermove', (e) => {
      if (!pts.has(e.pointerId)) { if (dragging) wake(); return; }
      const prev = pts.get(e.pointerId);
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && pts.size >= 2) { zoomTo(pinch.z * pinch.d / spread()); return; }
      if (!downAt || pts.size !== 1) return;
      // one-finger/mouse drag pans the wide views (on touch only when zoomed in, so the upward flick still throws the dice)
      const moved = Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y);
      const touch = downAt.type !== 'mouse';
      if (!panFrom && moved > 8 && (wideView() || (follow && shot.kind !== 'board' && downAt.type === 'mouse')) && (!touch || zoom < 0.95)) {
        toBoardView();
        panFrom = true; panActive = true; gesture = true;
      }
      if (panFrom) { panByPixels(e.clientX - prev.x, e.clientY - prev.y); if (api.onZoom) api.onZoom(zoom); }
      if (dragging) wake();
    });
    const endPointer = (e) => {
      pts.delete(e.pointerId);
      if (pts.size < 2) pinch = null;
      if (!pts.size) { panFrom = null; panActive = false; }
    };
    el.addEventListener('pointercancel', (e) => { endPointer(e); dragging = false; downAt = null; gesture = false; });
    el.addEventListener('wheel', (e) => {
      if (controls.enabled || camView === 'attract') return;
      e.preventDefault();
      zoomTo(zoom * Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * 0.004));
    }, { passive: false });
    el.addEventListener('pointerup', (e) => {
      endPointer(e);
      dragging = pts.size > 0;
      if (gesture) { if (!pts.size) { gesture = false; downAt = null; } return; } // pinches and pans aren't taps
      if (!downAt) return;
      const dx = e.clientX - downAt.x, dy = e.clientY - downAt.y, dist = Math.hypot(dx, dy);
      const quick = performance.now() - downAt.t < 700;
      const type = downAt.type;
      downAt = null;
      // a flick upward (touch or pen) throws the dice when rolling is allowed
      if (!controls.enabled && type !== 'mouse' && dy < -50 && quick && api.onThrow && api.canThrow && api.canThrow()) {
        throwHint = new THREE.Vector2(dx / dist, dy / dist);
        api.onThrow();
        return;
      }
      if (dist > 6) return;
      const r = el.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
      const people = Object.entries(chars).filter(([, c]) => c.holder.visible).map(([, c]) => c.holder);
      const who = camView !== 'attract' ? ray.intersectObjects(people, true)[0] : null;
      if (who && api.onCharacter) {
        let o = who.object;
        while (o && o.userData.pid == null) o = o.parent;
        if (o) { api.onCharacter(o.userData.pid, e.clientX, e.clientY); return; }
      }
      const hit = ray.intersectObjects(pick, false)[0];
      if (!hit) return;
      const info = hit.object.userData.pick;
      if (info.kind === 'tile' && api.onTile) api.onTile(info.i);
      if (info.kind === 'statue') { rubPaw(); if (api.onStatue) api.onStatue(); }
    });
  }
  function rubPaw() {
    const st = api._statue, paw = api._paw;
    sound('chime');
    tween(700, (t) => { st.rotation.y = Math.sin(t * Math.PI * 4) * 0.12; paw.material.emissive = new THREE.Color(0xffd36a).multiplyScalar(Math.sin(t * Math.PI)); });
  }

  /* ---------- sound hook ---------- */
  function sound(name) { if (!muted && api.sound) api.sound(name); }

  /* ---------- portraits & live preview (setup, challenges, results) ---------- */
  let pr = null;
  const portraitCache = {}; // keyed by look + color
  function portraitRig() {
    if (pr) return pr;
    const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    r.setPixelRatio(1); r.setSize(192, 192, false);
    r.outputColorSpace = THREE.SRGBColorSpace;
    const sc = new THREE.Scene();
    sc.add(new THREE.HemisphereLight(0xffffff, 0x8a7a62, 1.6));
    const l = new THREE.DirectionalLight(0xffffff, 1.8); l.position.set(2, 3, 4); sc.add(l);
    const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 20);
    cam.position.set(0.18, 0.96, 1.72); cam.lookAt(0, 0.82, 0);
    pr = { r, sc, cam };
    return pr;
  }
  async function portrait(look, color) {
    await ensureModels();
    const key = JSON.stringify(look) + color;
    if (portraitCache[key]) return portraitCache[key];
    const { r, sc, cam } = portraitRig();
    const ch = makeCharacter(look, color);
    ch.mixer.update(0.4);
    ch.root.rotation.y = -0.35;
    sc.add(ch.root);
    r.render(sc, cam);
    const url = r.domElement.toDataURL('image/png');
    sc.remove(ch.root);
    return (portraitCache[key] = url);
  }
  /* ---------- game lobby (setup screen) ----------
   * Every player's character stands on a little toy stage. They drop in when added, pop out when removed,
   * slide over when the order changes, glance toward the pointer, and now and then do a little emote.
   * Tapping a character (or its name tag) asks the setup screen to open the character editor. */
  function lobby(canvas, layer, cb) {
    const r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    const sc = new THREE.Scene();
    sc.add(new THREE.HemisphereLight(0xe4f3ff, 0x86b25e, 1.45));
    const sun = new THREE.DirectionalLight(0xfff1dc, 2.0);
    sun.position.set(-2.5, 5, 4); sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 0.5, far: 20 });
    sun.shadow.bias = -0.0008;
    sc.add(sun);
    // the stage: a cream oval with UH red sides and a gold rim, like the board tray
    const stage = new THREE.Mesh(new THREE.CylinderGeometry(1, 1.04, 0.18, 72), [mat(0xc8102e), mat(0xfff6e6, { roughness: 0.9 }), mat(0xa30d26)]);
    stage.scale.set(3.1, 1, 1.15); stage.position.y = -0.09; stage.receiveShadow = true;
    sc.add(stage);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(1, 0.035, 8, 72), mat(0xf6be00, { metalness: 0.35, roughness: 0.4 }));
    rim.rotation.x = -Math.PI / 2; rim.scale.set(3.1, 1.15, 1); rim.position.y = 0.002;
    sc.add(rim);
    // bunting strung between two poles behind the line-up
    const pennants = [0xc8102e, 0xf6be00, 0xffffff];
    for (const x of [-3.2, 3.2]) {
      const pole = M(GEO.cyl, mat(0xf4ead6), [x, 0.85, -0.75], [0.04, 1.7, 0.04]);
      sc.add(pole);
      sc.add(M(GEO.sphere, mat(0xf6be00, { metalness: 0.35 }), [x, 1.72, -0.75], [0.09, 0.09, 0.09]));
    }
    for (let k = 0; k <= 22; k++) {
      const t = k / 22, x = -3.2 + 6.4 * t, y = 1.62 - 0.32 * Math.sin(Math.PI * t);
      const p = M(new THREE.ConeGeometry(0.075, 0.16, 3), mat(pennants[k % 3], { side: THREE.DoubleSide }), [x, y - 0.08, -0.75], null, [Math.PI, 0, 0]);
      p.castShadow = false;
      sc.add(p);
    }
    // a couple of round shrubs at the ends of the stage
    for (const [x, s] of [[-2.85, 1], [2.9, 0.85], [-2.5, 0.6], [2.58, 0.55]]) {
      sc.add(M(new THREE.IcosahedronGeometry(0.5, 1), mat(0x5fb54c, { flatShading: true }), [x, 0.16 * s, -0.25], [0.42 * s, 0.38 * s, 0.42 * s]));
    }
    const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 40);
    const camState = { dist: 5, look: new THREE.Vector3(0, 0.62, 0) };
    const entries = new Map(); // id -> { ch, body, key, slot, x, z, drop, leave, emoteAt, tag }
    let order = [], alive = true, w0 = 0, h0 = 0, last = performance.now(), nextEmote = performance.now() + 2500;
    const pointer = { x: 0, y: 0 };
    let addBtn = null;
    const SP = 0.82;
    // the empty "Join" spot takes the next slot, so everyone (and it) stays evenly spaced
    const slotsFor = (n) => n + (cb.onAdd && n < 6 ? 1 : 0);
    const slotPos = (k, n) => { const x = (k - (n - 1) / 2) * SP; return [x, 0.22 - 0.05 * x * x]; };
    function fit() {
      const w = canvas.clientWidth || 600, h = canvas.clientHeight || 300;
      if (w !== w0 || h !== h0) { r.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); w0 = w; h0 = h; }
      const n = Math.max(3, slotsFor(order.length));
      const half = (n * SP) / 2 + 0.2, tan = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
      return Math.max(half / (tan * cam.aspect), 1.0 / tan);
    }
    function tagFor(id) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'lobby-tag';
      b.addEventListener('click', () => { const k = order.indexOf(id); if (k >= 0) { poke(id); cb.onPick && cb.onPick(k); } });
      layer.appendChild(b);
      return b;
    }
    function setPlayers(rows) {
      const ids = rows.map((x) => x.id);
      for (const [id, e] of entries) if (!ids.includes(id) && !e.leave) { e.leave = 0.001; e.tag.remove(); }
      rows.forEach((row, k) => {
        let e = entries.get(row.id);
        const key = JSON.stringify(row.look) + row.color;
        if (!e) {
          const ch = makeCharacter(row.look, row.color);
          ch.root.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.userData.lobbyId = row.id; } });
          sc.add(ch.root);
          const [x, z] = slotPos(k, slotsFor(rows.length));
          e = { ch, body: row.look.body, key, lookKey: JSON.stringify(row.look), x, z, drop: reduced ? 1 : 0.001, leave: 0, tag: tagFor(row.id) };
          entries.set(row.id, e);
          if (!reduced) setTimeout(() => alive && play(ch, 'Celebrate', true), 520);
        } else if (e.key !== key) {
          if (row.look.body !== e.body) {
            // a different body is a different model: swap it in place
            const ch = makeCharacter(row.look, row.color);
            ch.root.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.userData.lobbyId = row.id; } });
            sc.remove(e.ch.root); sc.add(ch.root);
            e.ch = ch; e.body = row.look.body;
          } else applyLook(e.ch, row.look, row.color);
          const lookChanged = e.lookKey !== JSON.stringify(row.look);
          e.key = key; e.lookKey = JSON.stringify(row.look);
          if (lookChanged && !reduced) play(e.ch, 'Celebrate', true);
        }
        e.tag.innerHTML = `<span class="lt-dot" style="background:${row.color}"></span><span class="lt-name">${escHTML(row.name)}</span>${row.isBot ? '<span class="lt-cpu">CPU</span>' : ''}`;
        e.tag.setAttribute('aria-label', `Customize ${row.name}`);
        e.tag.disabled = row.editable === false;
        e.tag.style.setProperty('--pc', row.color);
      });
      order = ids;
      if (!addBtn) {
        addBtn = document.createElement('button');
        addBtn.type = 'button'; addBtn.className = 'lobby-join';
        addBtn.innerHTML = `<span aria-hidden="true">+</span> ${cb.addLabel || 'Join'}`;
        addBtn.setAttribute('aria-label', cb.addLabel || 'Add a player');
        addBtn.addEventListener('click', () => cb.onAdd && cb.onAdd());
        layer.appendChild(addBtn);
      }
      addBtn.hidden = !cb.onAdd || order.length >= 6;
    }
    function poke(id) {
      const e = entries.get(id);
      if (e && !reduced) play(e.ch, 'Celebrate', true);
    }
    function cheer() {
      if (reduced) return Promise.resolve();
      let k = 0;
      for (const id of order) { const e = entries.get(id); if (e) setTimeout(() => alive && play(e.ch, 'Celebrate', true), 90 * k++); }
      return new Promise((res) => setTimeout(res, 900 + 90 * k));
    }
    const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
    let down = null;
    function hit(ev) {
      const b = canvas.getBoundingClientRect();
      ndc.set(((ev.clientX - b.left) / b.width) * 2 - 1, -((ev.clientY - b.top) / b.height) * 2 + 1);
      ray.setFromCamera(ndc, cam);
      const meshes = [];
      for (const [id, e] of entries) if (!e.leave) e.ch.root.traverse((o) => { if (o.isMesh) meshes.push(o); });
      const h = ray.intersectObjects(meshes, false)[0];
      return h ? h.object.userData.lobbyId : null;
    }
    const onMove = (ev) => {
      const b = canvas.getBoundingClientRect();
      pointer.x = Math.max(-1, Math.min(1, ((ev.clientX - b.left) / b.width) * 2 - 1));
      pointer.y = Math.max(-1, Math.min(1, ((ev.clientY - b.top) / b.height) * 2 - 1));
      if (ev.pointerType === 'mouse') canvas.style.cursor = hit(ev) != null ? 'pointer' : 'default';
    };
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerdown', (ev) => { down = { x: ev.clientX, y: ev.clientY }; onMove(ev); });
    canvas.addEventListener('pointerup', (ev) => {
      if (!down || Math.hypot(ev.clientX - down.x, ev.clientY - down.y) > 8) { down = null; return; }
      down = null;
      const id = hit(ev);
      if (id != null) { poke(id); const k = order.indexOf(id); if (k >= 0 && cb.onPick) cb.onPick(k); }
    });
    const v = new THREE.Vector3();
    function frame(now) {
      if (!alive) return;
      requestAnimationFrame(frame);
      if (document.hidden || !canvas.offsetParent) return;
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      const want = fit();
      camState.dist += (want - camState.dist) * Math.min(1, dt * 4);
      cam.position.set(0, 1.05 + camState.dist * 0.1, camState.dist);
      cam.lookAt(camState.look);
      // an occasional emote from someone who isn't busy
      if (!reduced && now > nextEmote && order.length) {
        const id = order[Math.floor(Math.random() * order.length)], e = entries.get(id);
        if (e && e.ch.current === 'Idle') play(e.ch, ['Celebrate', 'TossDice', 'Build', 'PlantFlag'][Math.floor(Math.random() * 4)], true);
        nextEmote = now + 2600 + Math.random() * 2600;
      }
      const n = order.length;
      // name tags never get wider than the gap between two characters
      const sa = slotPos(0, slotsFor(n)), sb = slotPos(1, slotsFor(n));
      const pa = v.set(sa[0], 0, sa[1]).project(cam).x, pb = v.set(sb[0], 0, sb[1]).project(cam).x;
      const gap = Math.abs(pb - pa) / 2 * w0;
      // when space is tight, tags alternate between two rows so each can be twice as wide
      const stagger = gap < 160;
      const tagMax = Math.max(64, Math.min(150, (stagger ? gap * 2 : gap) - 8)) + 'px';
      for (const [id, e] of entries) {
        const k = order.indexOf(id);
        if (k >= 0) { const [tx, tz] = slotPos(k, slotsFor(n)); e.x += (tx - e.x) * Math.min(1, dt * 6); e.z += (tz - e.z) * Math.min(1, dt * 6); }
        let y = 0, s = 1;
        if (e.drop > 0 && e.drop < 1) {
          e.drop = Math.min(1, e.drop + dt / 0.6);
          const t = e.drop;
          y = t < 0.62 ? 1.8 * (1 - (t / 0.62) ** 2) : Math.abs(Math.sin((t - 0.62) / 0.38 * Math.PI)) * 0.12 * (1 - t);
          s = t < 0.62 ? 1 : 1 + Math.sin((t - 0.62) / 0.38 * Math.PI * 2) * 0.08 * (1 - t);
        }
        if (e.leave) {
          e.leave = Math.min(1, e.leave + dt / 0.32);
          s = Math.max(0.001, 1 - e.leave) * (1 + Math.sin(e.leave * Math.PI) * 0.3);
          y = Math.sin(e.leave * Math.PI) * 0.3;
          if (e.leave >= 1) { sc.remove(e.ch.root); entries.delete(id); continue; }
        }
        e.ch.root.position.set(e.x, y, e.z);
        e.ch.root.scale.set(s, s, s);
        e.ch.root.rotation.y = -e.x * 0.1;
        e.ch.mixer.update(reduced ? 0 : dt);
        petTick(e.ch, now);
        // glance toward the pointer
        const neck = e.ch.nodes.Neck;
        if (neck) {
          const ty = reduced ? 0 : (pointer.x * 1.6 - e.x * 0.35) * 0.45, tx = reduced ? 0 : pointer.y * 0.25;
          neck.rotation.y += (Math.max(-0.7, Math.min(0.7, ty)) - neck.rotation.y) * Math.min(1, dt * 5);
          neck.rotation.x += (tx - neck.rotation.x) * Math.min(1, dt * 5);
        }
        // name tag under the feet
        v.set(e.x, -0.02, e.z + 0.18).project(cam);
        e.tag.style.maxWidth = tagMax;
        // when tight, every other tag floats above the head instead of under the feet
        const above = stagger && k % 2 === 1;
        if (above) v.set(e.x, 1.32, e.z).project(cam);
        e.tag.style.transform = `translate(${((v.x + 1) / 2) * w0}px, ${((1 - v.y) / 2) * h0}px) translate(-50%, ${above ? '-100%' : '0'})`;
      }
      if (addBtn && !addBtn.hidden) {
        const [x, z] = slotPos(n, slotsFor(n));
        v.set(x, 0.45, z).project(cam);
        addBtn.style.transform = `translate(${((v.x + 1) / 2) * w0}px, ${((1 - v.y) / 2) * h0}px) translate(-50%, -50%)`;
      }
      r.render(sc, cam);
    }
    ensureModels().then(() => requestAnimationFrame(frame));
    return {
      setPlayers: (rows) => ensureModels().then(() => alive && setPlayers(rows)),
      cheer, poke,
      dispose() { alive = false; layer.innerHTML = ''; r.dispose(); if (r.forceContextLoss) r.forceContextLoss(); },
    };
  }
  const escHTML = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function preview(canvas) {
    const r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    r.outputColorSpace = THREE.SRGBColorSpace;
    const sc = new THREE.Scene();
    sc.add(new THREE.HemisphereLight(0xffffff, 0x8a7a62, 1.5));
    const l = new THREE.DirectionalLight(0xffffff, 1.8); l.position.set(2, 4, 4); sc.add(l);
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.05, 40), mat(0xe7dccb)); disc.position.y = -0.025; sc.add(disc);
    const cam = new THREE.PerspectiveCamera(32, 1, 0.1, 20);
    cam.position.set(0, 0.8, 2.75); cam.lookAt(0, 0.58, 0);
    let ch = null, yaw = -0.4, alive = true, clk = new THREE.Timer(), clipName = 'Idle';
    function size() { const w = canvas.clientWidth || 240, h = canvas.clientHeight || 280; r.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); }
    function frameLoop() {
      if (!alive) return;
      size();
      clk.update();
      if (ch) { ch.mixer.update(Math.min(0.05, clk.getDelta())); ch.root.rotation.y = yaw; petTick(ch, performance.now()); }
      r.render(sc, cam);
      requestAnimationFrame(frameLoop);
    }
    let dragX = null;
    canvas.addEventListener('pointerdown', (e) => { dragX = e.clientX; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener('pointermove', (e) => { if (dragX != null) { yaw += (e.clientX - dragX) * 0.012; dragX = e.clientX; } });
    canvas.addEventListener('pointerup', () => { dragX = null; });
    ensureModels().then(frameLoop);
    return {
      async setLook(look, color) {
        await ensureModels();
        if (ch) sc.remove(ch.root);
        ch = makeCharacter(look, color);
        sc.add(ch.root);
        if (clipName !== 'Idle') play(ch, clipName, true);
      },
      rotate(d) { yaw += d; },
      demo(name) { clipName = name; if (ch) play(ch, name, true).then(() => { clipName = 'Idle'; }); },
      dispose() { alive = false; r.dispose(); },
    };
  }

  Object.defineProperty(api, 'view', { get: () => camView, enumerable: true });
  Object.defineProperty(api, 'zoom', { get: () => zoom, enumerable: true });
  Object.defineProperty(api, 'mode', { get: () => camView, enumerable: true });
  Object.defineProperty(api, 'yawSteps', { get: () => ((Math.round(yaw / (Math.PI / 2)) % 4) + 4) % 4, enumerable: true });
  Object.assign(api, {
    init, mount, sync, animate, setCamera, focus, rotate, setYaw, throwAt,
    zoomBy: (f) => zoomTo(zoom * f),
    setZoom: (z) => { zoom = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, z || 1)); pan.set(0, 0); snapNext = true; wake(); },
    resetZoom: () => { zoom = 1; pan.set(0, 0); wake(1.5); },
    skip() { skipping = true; if (overlay) overlay.querySelectorAll('.world-label').forEach((e) => e.remove()); wake(); },
    setMuted(m) { muted = !!m; },
    setReduced(r) {
      if (reduced === !!r) return;
      reduced = !!r;
      snapNext = true;
      if (built && lastState && !animating) sync(lastState);
    },
    portrait, preview, lobby,
    debugDice: () => dice.map(upValue),
    debugCharacters: () => Object.fromEntries(Object.entries(chars).map(([pid, c]) => [pid, { x: c.holder.position.x, z: c.holder.position.z, visible: c.holder.visible }])),
    debugTile: (i) => { const t = tiles[i], pr2 = lastState && lastState.props[i]; return t && t.lot ? { flag: t.flag.visible, color: '#' + t.cloth.material.color.getHexString(), house: t.house ? t.houseLevel : null, base: t.base.visible, plaque: t.plaque.visible, level: pr2 && pr2.level } : null; },
    standPoint, slotPoint,
    wake,
    debugCamera: () => ({ view: camView, shot: Object.assign({}, shot), think, walking: walking && Object.assign({}, walking), inset: inset && inset.i, bubble: !!(bubbleEl && !bubbleEl.hidden), rig: rig.cur && Object.assign({}, rig.cur), offset: camera.view && camera.view.enabled ? [camera.view.offsetX, camera.view.offsetY] : null }),
    debugHouse: (i) => { const t = tiles[i]; if (!t || !t.house) return null; const m = t.house.children.find((c) => c.userData.parts); return { level: t.houseLevel, models: t.house.children.length, scale: m ? m.scale.toArray().map((x) => +x.toFixed(3)) : null, litWindows: m ? m.userData.parts.windows.filter((w) => w.material.emissiveIntensity > 0.5).length : 0, windows: m ? m.userData.parts.windows.length : 0, base: t.base.visible, flag: t.flag.visible }; },
  });
})();
