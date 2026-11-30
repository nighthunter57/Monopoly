/* Coog Estates — stylized SVG illustrations for campus locations, artworks, and the cougar statue.
 * Original flat-art impressions for a fan game; not photographs or official artwork. */
(function () {
  'use strict';

  const W = 320, H = 180;
  const RED = '#c8102e', INK = '#1c1917';
  const wrap = (body, label, sky) => `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${label}" class="art-scene">
    <defs><linearGradient id="sky-${label.replace(/\W/g, '')}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${(sky || ['#bfe0f5', '#f3ede3'])[0]}"/><stop offset="1" stop-color="${(sky || ['#bfe0f5', '#f3ede3'])[1]}"/></linearGradient></defs>
    <rect width="${W}" height="${H}" fill="url(#sky-${label.replace(/\W/g, '')})"/>${body}</svg>`;
  const ground = (y = 150, c = '#b9cf9a') => `<rect x="0" y="${y}" width="${W}" height="${H - y}" fill="${c}"/><rect x="0" y="${y}" width="${W}" height="3" fill="#8fae6e"/>`;
  const walk = (y = 158) => `<path d="M0 ${y + 10} L${W} ${y + 4} L${W} ${y + 14} L0 ${y + 22}z" fill="#e7dccb"/>`;
  const tree = (x, y, s = 1) => `<g transform="translate(${x} ${y}) scale(${s})"><rect x="-2" y="-4" width="4" height="16" fill="#6b4a2f"/><circle cx="0" cy="-12" r="11" fill="#4f8a4b"/><circle cx="-7" cy="-6" r="7" fill="#5f9b57"/><circle cx="7" cy="-7" r="7" fill="#467a42"/></g>`;
  function windows(x, y, cols, rows, cw, ch, gx, gy, fill = '#dbeaf3') {
    let s = '';
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) s += `<rect x="${x + c * (cw + gx)}" y="${y + r * (ch + gy)}" width="${cw}" height="${ch}" fill="${fill}" stroke="rgba(0,0,0,.15)" stroke-width=".6"/>`;
    return s;
  }
  const sign = (x, y, text, w) => `<g><rect x="${x}" y="${y}" width="${w || text.length * 6.4 + 14}" height="16" rx="3" fill="${RED}"/><text x="${x + (w || text.length * 6.4 + 14) / 2}" y="${y + 11.5}" text-anchor="middle" font-family="Barlow Condensed, Arial Narrow, sans-serif" font-weight="700" font-size="11" fill="#fff">${text}</text></g>`;
  const person = (x, y, c = RED) => `<g transform="translate(${x} ${y})"><circle cx="0" cy="-15" r="4" fill="#f0c9a0"/><path d="M-4 -10h8l1 10h-10z" fill="${c}"/><path d="M-3 0v7M3 0v7" stroke="${INK}" stroke-width="1.6"/></g>`;

  const SCENES = {
    cbb: () => wrap(`${ground()}${walk()}
      <rect x="70" y="52" width="180" height="98" fill="#b4563c"/><rect x="70" y="52" width="180" height="8" fill="#8f3f2a"/>
      <rect x="128" y="40" width="64" height="110" fill="#9fc3d8" stroke="#6d8fa3"/>${windows(134, 46, 4, 6, 10, 12, 4, 4, '#cfe4f0')}
      ${windows(80, 70, 3, 4, 12, 10, 4, 8)}${windows(202, 70, 3, 4, 12, 10, 4, 8)}
      <rect x="148" y="128" width="24" height="22" fill="#6d8fa3"/>${sign(132, 152, 'CBB · ROOM 234', 56)}
      ${tree(40, 150)}${tree(282, 150, 1.1)}${person(110, 158)}${person(214, 160, '#1f5fbf')}`, 'Classroom and Business Building'),
    scs: () => wrap(`<rect width="${W}" height="${H}" fill="#2b2622"/>
      <rect x="0" y="120" width="${W}" height="60" fill="#c9a26b"/>${[0, 1, 2, 3].map((k) => `<path d="M${40 + k * 70} 180 L${120 + k * 30} 92 L${130 + k * 30} 92 L${60 + k * 70} 180z" fill="${k % 2 ? '#d8b47a' : '#e4c38c'}"/>`).join('')}
      ${[0, 1, 2, 3].map((k) => [0, 1, 2].map((p) => `<ellipse cx="${118 + k * 30 + p * 4}" cy="${88 - p * 2}" rx="1.8" ry="4" fill="#fff"/>`).join('')).join('')}
      <rect x="0" y="0" width="${W}" height="40" fill="#1c1917"/>${[0, 1, 2, 3, 4, 5].map((k) => `<rect x="${12 + k * 52}" y="10" width="40" height="18" rx="3" fill="${k % 2 ? RED : '#f6be00'}" opacity=".85"/><text x="${32 + k * 52}" y="23" text-anchor="middle" font-size="10" font-family="Barlow, sans-serif" font-weight="700" fill="#fff">${k + 1}</text>`).join('')}
      <circle cx="70" cy="160" r="9" fill="${RED}"/><circle cx="67" cy="157" r="1.6" fill="#1c1917"/>${sign(110, 150, 'GAMES ROOM · LOWER LEVEL', 120)}`, 'Student Center South Games Room', ['#2b2622', '#2b2622']),
    rec: () => wrap(`${ground()}${walk()}
      <rect x="40" y="50" width="240" height="100" fill="#d9dfe3"/><rect x="40" y="50" width="240" height="10" fill="#8a9aa5"/>
      <rect x="60" y="64" width="110" height="86" fill="#9fc3d8" stroke="#6d8fa3"/>
      <path d="M72 150 L88 70 L120 74 L150 66 L160 150z" fill="#c4a27a"/>
      ${[[90, 132, '#f6be00'], [100, 118, RED], [110, 104, '#1f5fbf'], [104, 90, RED], [118, 80, '#1d8a4e'], [132, 96, '#f6be00'], [140, 120, '#1f5fbf']].map(([x, y, c]) => `<circle cx="${x}" cy="${y}" r="3.4" fill="${c}"/>`).join('')}
      ${person(118, 98, RED)}${windows(186, 70, 4, 3, 16, 14, 6, 8)}${sign(190, 126, 'CAMPUS REC', 72)}${tree(26, 150)}${tree(296, 150)}`, 'Campus Recreation and Wellness Center climbing wall'),
    robot: () => wrap(`${ground(118, '#c9d8b0')}<path d="M0 140 C80 120 160 160 320 128 L320 146 C160 176 80 136 0 156z" fill="#e7dccb"/>
      <rect x="20" y="62" width="90" height="56" fill="#b98a5a"/><path d="M14 64 L65 40 L116 64z" fill="#7a5638"/><rect x="34" y="78" width="62" height="26" fill="#9fc3d8"/>${sign(28, 104, 'PICKUP', 50)}
      <rect x="236" y="28" width="30" height="90" fill="#cfc4b3"/><rect x="272" y="40" width="30" height="78" fill="#d9cfbf"/>${windows(240, 34, 2, 7, 9, 7, 4, 4)}${windows(276, 46, 2, 6, 9, 7, 4, 4)}
      <g transform="translate(150 132)"><rect x="-16" y="-14" width="32" height="18" rx="5" fill="#f3f3f3" stroke="#555"/><rect x="-6" y="-22" width="2" height="8" fill="#555"/><circle cx="-5" cy="-24" r="2.4" fill="${RED}"/>${[-11, 0, 11].map((x) => `<circle cx="${x}" cy="6" r="3.6" fill="${INK}"/>`).join('')}<text x="0" y="-2" text-anchor="middle" font-size="7" font-family="Barlow, sans-serif" font-weight="700" fill="${RED}">LUNCH</text></g>`, 'A delivery robot heading to a residence hall'),
    cougarline: () => wrap(`${ground(136)}<rect x="0" y="146" width="${W}" height="20" fill="#555"/><path d="M0 156 H${W}" stroke="#f6be00" stroke-dasharray="10 8" stroke-width="2"/>
      <rect x="18" y="56" width="104" height="80" fill="#cfcac2"/>${[0, 1, 2, 3].map((k) => `<rect x="18" y="${60 + k * 19}" width="104" height="4" fill="#a8a29a"/>`).join('')}${sign(30, 40, 'GARAGE', 56)}
      <rect x="220" y="62" width="84" height="74" fill="#c98f5a"/>${windows(228, 70, 4, 3, 12, 12, 6, 8)}${sign(236, 46, 'PGH', 40)}
      <g transform="translate(150 140)"><rect x="-34" y="-26" width="68" height="26" rx="6" fill="${RED}"/>${windows(-28, -21, 5, 1, 9, 9, 3, 0, '#dbeaf3')}<circle cx="-20" cy="2" r="5" fill="${INK}"/><circle cx="20" cy="2" r="5" fill="${INK}"/><text x="0" y="-4" text-anchor="middle" font-size="7" fill="#fff" font-family="Barlow, sans-serif" font-weight="700">COUGAR LINE</text></g>`, 'A garage, a Cougar Line shuttle, and PGH'),
    statue: () => wrap(`${ground(140, '#d6cbb8')}<path d="M0 140 H${W}" stroke="#bfb2a0"/>${tree(36, 140, 1.2)}${tree(290, 140, 1.1)}<g transform="translate(160 150) scale(1.35)">${statueSVG(true)}</g>`, 'Bronze cougar statue'),
    library: () => wrap(`${ground()}${walk()}
      <rect x="60" y="46" width="200" height="104" fill="#d8ccb4"/><rect x="128" y="26" width="64" height="124" fill="#cbbd9f"/>
      ${[0, 1, 2, 3, 4].map((k) => `<rect x="${136 + k * 11}" y="38" width="6" height="96" fill="#b3a585"/>`).join('')}${windows(70, 60, 3, 4, 14, 14, 6, 6)}${windows(202, 60, 3, 4, 14, 14, 6, 6)}
      <rect x="148" y="126" width="24" height="24" fill="#7a6a4f"/>${sign(118, 152, 'M.D. ANDERSON LIBRARY', 84)}${tree(30, 150)}${tree(292, 150)}`, 'M.D. Anderson Library'),
    fertitta: () => wrap(`${ground()}${walk()}
      <path d="M30 150 V92 Q160 34 290 92 V150z" fill="#d7d3cd"/><path d="M30 92 Q160 34 290 92" fill="none" stroke="${RED}" stroke-width="7"/>
      ${windows(50, 104, 10, 2, 16, 12, 6, 8, '#9fc3d8')}<rect x="140" y="124" width="40" height="26" fill="#6d8fa3"/>${sign(122, 74, 'FERTITTA CENTER', 76)}${person(100, 162)}${person(230, 162, '#1d8a4e')}`, 'Fertitta Center arena'),
    artsdistrict: () => wrap(`${ground()}${walk()}
      <rect x="196" y="44" width="100" height="106" fill="#efefef" stroke="#cfcfcf"/><rect x="206" y="58" width="80" height="34" fill="#9fc3d8"/>${sign(214, 104, 'BLAFFER', 64)}
      <g transform="translate(20 104)">${Array.from({ length: 40 }, (_, k) => `<rect x="${k * 4}" y="${k % 2 ? 0 : 4}" width="2.2" height="${k % 2 ? 40 : 36}" fill="${['#1c1917', RED, '#1f5fbf', '#f6be00'][k % 4]}"/>`).join('')}</g>
      <text x="100" y="160" text-anchor="middle" font-size="9" font-family="Barlow, sans-serif" fill="${INK}">Double Physichromie (stylized)</text>`, 'UH Arts District with Blaffer Art Museum'),
    fiesta: () => wrap(`${ground(140, '#d9c391')}<path d="M40 70 L160 30 L280 70z" fill="${RED}"/>${[0, 1, 2, 3, 4, 5].map((k) => `<path d="M${40 + k * 40} 70 l20 0 l-10 14z" fill="${k % 2 ? '#fff' : '#f6be00'}"/>`).join('')}
      <rect x="52" y="70" width="216" height="70" fill="#8a5a3c"/><rect x="60" y="78" width="200" height="56" fill="#f3e2c2"/>
      ${[[100, 122], [160, 104], [220, 90]].map(([x, y], k) => `<rect x="${x - 2}" y="${y}" width="4" height="${134 - y}" fill="#5b3a29"/><ellipse cx="${x}" cy="${y}" rx="10" ry="3" fill="none" stroke="${k === 1 ? RED : INK}" stroke-width="2"/>`).join('')}
      ${sign(116, 40, 'FRONTIER FIESTA', 88)}`, 'Frontier Fiesta ring-toss booth'),
    moody: () => wrap(`${ground()}${walk()}
      <rect x="94" y="22" width="56" height="128" fill="#cfc4b3"/><rect x="170" y="30" width="56" height="120" fill="#d9cfbf"/>${windows(100, 30, 4, 12, 8, 6, 4, 3.6)}${windows(176, 38, 4, 11, 8, 6, 4, 3.6)}
      ${sign(116, 152, 'MOODY TOWERS', 88)}${tree(50, 150, 1.1)}${tree(272, 150)}`, 'Moody Towers residence halls'),
    moores: () => wrap(`${ground()}${walk()}
      <rect x="60" y="66" width="200" height="84" fill="#e3d6bf"/><path d="M50 66 L160 30 L270 66z" fill="#cbb894"/>${[0, 1, 2, 3, 4, 5].map((k) => `<rect x="${80 + k * 30}" y="72" width="10" height="70" fill="#f4ecdc" stroke="#c8b89a"/>`).join('')}
      ${sign(118, 152, 'MOORES OPERA HOUSE', 84)}${tree(30, 150)}${tree(292, 150)}`, 'Moores Opera House'),
    blaffer: () => SCENES.artsdistrict(),
    satellite: () => wrap(`${ground(98, '#b9cf9a')}<rect x="40" y="98" width="240" height="60" fill="#8f8a82"/><rect x="40" y="98" width="240" height="6" fill="#6f6a62"/>
      <rect x="70" y="112" width="180" height="40" fill="#6d6a65"/>${windows(80, 118, 6, 1, 20, 14, 8, 0, '#a9b9c2')}<path d="M40 98 L20 82 H300 L280 98" fill="#cfc4b3"/>
      ${sign(108, 64, 'STUDENT CENTER SATELLITE', 104)}<text x="160" y="172" text-anchor="middle" font-size="9" font-family="Barlow, sans-serif" fill="#fff">below-grade, 1970s</text>`, 'The former underground Student Center Satellite'),
    testing: () => wrap(`${ground()}${walk()}<rect x="40" y="60" width="110" height="90" fill="#c98f5a"/>${windows(50, 70, 4, 3, 16, 14, 8, 8)}${sign(50, 44, 'GARRISON HALL', 90)}
      <rect x="180" y="52" width="110" height="98" fill="#b4563c"/>${windows(190, 64, 4, 4, 16, 12, 8, 8)}${sign(198, 36, 'CBB', 74)}`, 'Garrison Hall and CBB'),
    bruce: () => wrap(`${ground()}${walk()}<rect x="80" y="60" width="160" height="90" fill="#e3d6bf"/><path d="M70 60 L160 28 L250 60z" fill="#b98a5a"/>${windows(96, 74, 5, 2, 14, 16, 12, 12)}${sign(102, 152, 'A.D. BRUCE RELIGION CENTER', 116)}`, 'A.D. Bruce Religion Center'),
  };

  /* ---------- bronze cougar statue ---------- */
  function statueSVG(inline) {
    const body = `<defs><linearGradient id="bronze" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#c99a5b"/><stop offset=".55" stop-color="#8a5a2b"/><stop offset="1" stop-color="#5e3b1c"/></linearGradient>
      <radialGradient id="paw-shine" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#ffe7a6"/><stop offset="1" stop-color="#d9a441"/></radialGradient></defs>
      <path d="M-46 0 L-40 -18 H40 L46 0z" fill="#9b958c"/><rect x="-40" y="-22" width="80" height="6" fill="#b5afa5"/>
      <g class="statue-cat">
        <path d="M-34 -22 C-36 -40 -26 -52 -8 -52 L14 -52 C24 -52 30 -46 30 -38 L30 -22 Z" fill="url(#bronze)"/>
        <path d="M-34 -30 C-48 -34 -54 -48 -46 -58 C-44 -50 -40 -44 -32 -42" fill="none" stroke="#6b4423" stroke-width="5" stroke-linecap="round"/>
        <path d="M-30 -22 V-34 M-18 -22 V-36 M20 -22 V-36" stroke="#5e3b1c" stroke-width="7" stroke-linecap="round"/>
        <g class="statue-head"><path d="M12 -50 C10 -66 22 -76 36 -72 C46 -69 50 -60 46 -52 C42 -46 30 -44 22 -46 Z" fill="url(#bronze)"/>
          <path d="M22 -70 L20 -80 L28 -73 Z M36 -73 L38 -82 L42 -70 Z" fill="#6b4423"/><circle cx="36" cy="-62" r="1.8" fill="#2b1a0b"/><path d="M44 -56 l4 1" stroke="#2b1a0b" stroke-width="1.4"/></g>
        <g class="statue-paw"><path d="M26 -40 C34 -42 44 -40 50 -36" stroke="#6b4423" stroke-width="7" stroke-linecap="round" fill="none"/><ellipse class="paw-pad" cx="53" cy="-35" rx="6" ry="4.5" fill="url(#paw-shine)"/></g>
      </g>`;
    return inline ? body : `<svg viewBox="-60 -90 120 92" class="statue-svg" aria-hidden="true">${body}</svg>`;
  }

  /* ---------- artworks for Campus Art Hunt (100×100) ---------- */
  function artwork(k, viewBox) {
    const vb = viewBox || '0 0 100 100';
    let g = '';
    switch (k) {
      case 'physichromie':
        g = `<rect width="100" height="100" fill="#f4f1ea"/><rect y="78" width="100" height="22" fill="#cfc7b8"/>${Array.from({ length: 25 }, (_, i) => `<rect x="${2 + i * 4}" y="20" width="1.6" height="58" fill="#1c1917"/><rect x="${3.6 + i * 4}" y="${20 + (i % 3) * 2}" width="1.6" height="54" fill="${['#c8102e', '#1f5fbf', '#f6be00'][i % 3]}"/>`).join('')}`;
        break;
      case 'rings':
        g = `<rect width="100" height="100" fill="#f4f1ea"/>${[44, 36, 28, 20, 12, 5].map((r, i) => `<circle cx="50" cy="50" r="${r}" fill="none" stroke="${i % 2 ? '#1f5fbf' : '#1c1917'}" stroke-width="4"/>`).join('')}`;
        break;
      case 'arcs':
        g = `<rect width="100" height="100" fill="#f4f1ea"/>${[40, 30, 20].map((r, i) => `<path d="M${50 - r} 90 A${r} ${r} 0 0 1 ${50 + r} 90" fill="none" stroke="${['#c8102e', '#1c1917', '#f6be00'][i]}" stroke-width="7"/>`).join('')}`;
        break;
      case 'mosaic':
        g = `<rect width="100" height="100" fill="#f4f1ea"/>${Array.from({ length: 64 }, (_, i) => ((i + Math.floor(i / 8)) % 2 ? `<rect x="${10 + (i % 8) * 10}" y="${10 + Math.floor(i / 8) * 10}" width="10" height="10" fill="${i % 3 ? '#1c1917' : '#1d8a4e'}"/>` : '')).join('')}`;
        break;
      case 'zigzag':
        g = `<rect width="100" height="100" fill="#f4f1ea"/>${[20, 38, 56, 74].map((y, i) => `<polyline points="${Array.from({ length: 11 }, (_, k) => `${k * 10},${y + (k % 2 ? -8 : 8)}`).join(' ')}" fill="none" stroke="${i % 2 ? '#c8102e' : '#1c1917'}" stroke-width="5"/>`).join('')}`;
        break;
      default: break;
    }
    return `<svg viewBox="${vb}" class="artwork" aria-hidden="true" preserveAspectRatio="xMidYMid slice">${g}</svg>`;
  }

  window.CoogArt = {
    scene: (key) => (SCENES[key] ? SCENES[key]() : SCENES.cbb()),
    statue: () => statueSVG(false),
    artwork,
  };
})();
