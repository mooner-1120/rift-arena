// Shared game data: heroes, items, summoner spells, map. Used by server and client.
(function (root) {
  const D = {};
  D.MAP_W = 8000; D.MAP_H = 8000;
  D.TICK = 30; // server ticks / sec

  // ---------------- deterministic RNG ----------------
  function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

  // ---------------- MAP ----------------
  const BASE = { 0: { x: 620, y: 7380 }, 1: { x: 7380, y: 620 } };
  D.BASE = BASE;
  D.FOUNTAIN = { 0: { x: 260, y: 7740 }, 1: { x: 7740, y: 260 } };
  D.NEXUS = { 0: { x: 780, y: 7220 }, 1: { x: 7220, y: 780 } };
  D.FOUNTAIN_R = 560;
  D.LANES = {
    top: [[1000, 7000], [760, 5600], [760, 1600], [1150, 1150], [1600, 760], [5600, 760], [7000, 1000]],
    mid: [[1000, 7000], [4000, 4000], [7000, 1000]],
    bot: [[1000, 7000], [2400, 7240], [6400, 7240], [6850, 6850], [7240, 6400], [7240, 2400], [7000, 1000]],
  };
  D.RIVER = [[1250, 1250], [6750, 6750]];
  D.PITS = { dragon: { x: 5250, y: 5250 }, titan: { x: 2750, y: 2750 } };

  function pathLen(p) { let l = 0; for (let i = 1; i < p.length; i++) l += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); return l; }
  function pointAt(p, d) {
    for (let i = 1; i < p.length; i++) {
      const sl = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
      if (d <= sl) { const t = d / sl; return { x: p[i - 1][0] + (p[i][0] - p[i - 1][0]) * t, y: p[i - 1][1] + (p[i][1] - p[i - 1][1]) * t }; }
      d -= sl;
    }
    const l = p[p.length - 1]; return { x: l[0], y: l[1] };
  }
  D.pathLen = pathLen; D.pointAt = pointAt;
  function segDist(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay; const l2 = dx * dx + dy * dy;
    let t = l2 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0; t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
  }
  D.segDist = segDist;
  function laneDist(x, y) {
    let m = 1e9;
    for (const k in D.LANES) { const p = D.LANES[k]; for (let i = 1; i < p.length; i++) m = Math.min(m, segDist(x, y, p[i - 1][0], p[i - 1][1], p[i][0], p[i][1])); }
    return m;
  }
  D.laneDist = laneDist;

  // Structures: per lane per team. distance measured from own base end of lane path.
  D.STRUCT_DIST = { top: [4700, 3100, 1650], mid: [3300, 2350, 1500], bot: [4700, 3100, 1650] };
  D.INHIB_DIST = 1150;
  D.structures = function () {
    const out = [];
    for (const lane of ['top', 'mid', 'bot']) {
      const p = D.LANES[lane]; const L = pathLen(p); const rev = p.slice().reverse();
      for (const team of [0, 1]) {
        const path = team === 0 ? p : rev;
        const names = ['outer', 'inner', 'inhibtower'];
        D.STRUCT_DIST[lane].forEach((d, i) => { const pt = pointAt(path, d); out.push({ type: 'tower', tier: i + 1, lane, team, x: pt.x, y: pt.y, name: names[i] }); });
        const ip = pointAt(path, D.INHIB_DIST); out.push({ type: 'inhib', lane, team, x: ip.x, y: ip.y });
      }
    }
    for (const team of [0, 1]) {
      const n = D.NEXUS[0]; const pts = [[n.x + 330, n.y - 120], [n.x + 120, n.y - 330]];
      for (const [x, y] of pts) out.push({ type: 'tower', tier: 4, lane: 'nexus', team, x: team ? y : x, y: team ? x : y, name: 'nexustower' });
      out.push({ type: 'nexus', team, x: D.NEXUS[team].x, y: D.NEXUS[team].y });
    }
    return out;
  };

  // Jungle camps (blue side, red mirrored by swapping x/y)
  const CAMPS_BLUE = [
    { id: 'blue', x: 2000, y: 4250, kind: 'sentinel' },
    { id: 'gromp', x: 1480, y: 3600, kind: 'croaker' },
    { id: 'wolves', x: 2350, y: 4950, kind: 'fangs' },
    { id: 'ravens', x: 3550, y: 5150, kind: 'ravens' },
    { id: 'red', x: 4250, y: 5950, kind: 'brute' },
    { id: 'mites', x: 4850, y: 6480, kind: 'mites' },
  ];
  D.CAMPS = [];
  CAMPS_BLUE.forEach(c => { D.CAMPS.push({ ...c, id: 'b_' + c.id, side: 0 }); D.CAMPS.push({ ...c, id: 'r_' + c.id, x: c.y, y: c.x, side: 1 }); });
  D.REC_BUILDS = {
    '탱커': ['starter_shield', 'boots', 'boots_steel', 'titan_heart', 'thorn_mail', 'warden_cloak', 'spirit_plate', 'guardian_relic'],
    '전사': ['starter_blade', 'boots', 'war_axe', 'boots_steel', 'blood_blade', 'titan_heart', 'warden_cloak', 'thorn_mail'],
    '정글러': ['hunter_charm', 'boots', 'war_axe', 'boots_steel', 'thorn_mail', 'blood_blade', 'warden_cloak', 'titan_heart'],
    '암살자': ['starter_blade', 'boots', 'shadow_edge', 'boots_swift', 'blood_blade', 'reaper', 'warden_cloak', 'war_axe'],
    '원거리 딜러': ['starter_blade', 'boots', 'storm_bow', 'boots_berserk', 'rapid_bow', 'reaper', 'blood_blade', 'warden_cloak'],
    '메이지': ['starter_ring', 'boots', 'mana_tome', 'boots_mage', 'arch_crown', 'void_staff', 'hourglass', 'frost_orb'],
    '서포터': ['starter_shield', 'boots', 'guardian_relic', 'boots_wise', 'spirit_plate', 'hourglass', 'titan_heart', 'warden_cloak'],
  };
  D.RUNES = {
    burst: { name: '삼연격', icon: '⚡', desc: '3초 안에 같은 적 영웅을 3번 맞히면 추가 피해 (40 + 레벨×12 + 추가 공격력 30% + 주문력 20%). 재사용 20초' },
    march: { name: '전진의 맹세', icon: '⚔', desc: '적 영웅에게 피해를 줄 때마다 중첩(최대 6, 5초): 중첩당 피해 +2%. 최대 중첩 시 준 피해의 8% 회복' },
    bulwark: { name: '불굴의 방벽', icon: '🛡', desc: '적 영웅에게 맞아 체력이 40% 아래로 떨어지면 3초간 보호막 (60 + 레벨×20 + 최대 체력 8%). 재사용 45초' },
    gale: { name: '질풍', icon: '💨', desc: '이동 속도 +4%, 스킬 가속 +8. 적 영웅에게 피해를 주면 2초간 이동 속도 +20% (재사용 8초)' },
  };
  D.DRAKES = ['fire', 'ocean', 'wind', 'earth'];
  D.DRAKE_INFO = { fire: ['화염', '#ff6a30', '공격력/주문력 +5%', '영혼: 공격력/주문력 +15%'], ocean: ['바다', '#40b0ff', '최대 체력 +5%', '영혼: 기본 공격 흡혈 +10%'], wind: ['바람', '#b0f0e0', '이동 속도 +3%', '영혼: 이동 속도 +8%, 스킬 가속 15'], earth: ['대지', '#c09050', '방어력/마법 저항력 +6', '영혼: 방어력/마법 저항력 +25'] };
  D.CAMPS.push({ id: 'dragon', x: D.PITS.dragon.x, y: D.PITS.dragon.y, kind: 'drake', side: -1 });
  D.CAMPS.push({ id: 'titan', x: D.PITS.titan.x, y: D.PITS.titan.y, kind: 'titan', side: -1 });

  D.MONSTERS = {
    sentinel: { name: '창공의 파수꾼', units: [{ hp: 1800, ad: 70, r: 70, gold: 90, xp: 190, buff: 'azure' }], respawn: 240, first: 90 },
    brute: { name: '진홍 야수', units: [{ hp: 1800, ad: 80, r: 70, gold: 90, xp: 190, buff: 'crimson' }], respawn: 240, first: 90 },
    croaker: { name: '늪 두꺼비', units: [{ hp: 1600, ad: 70, r: 60, gold: 80, xp: 150 }], respawn: 120, first: 90 },
    fangs: { name: '회색 송곳니', units: [{ hp: 1300, ad: 40, r: 55, gold: 55, xp: 100 }, { hp: 400, ad: 18, r: 35, gold: 15, xp: 30, ox: 90, oy: 60 }, { hp: 400, ad: 18, r: 35, gold: 15, xp: 30, ox: -90, oy: 60 }], respawn: 120, first: 90 },
    ravens: { name: '잿빛 까마귀', units: [{ hp: 800, ad: 30, r: 45, gold: 35, xp: 60 }, { hp: 300, ad: 12, r: 28, gold: 10, xp: 20, ox: 70, oy: 40 }, { hp: 300, ad: 12, r: 28, gold: 10, xp: 20, ox: -70, oy: 40 }, { hp: 300, ad: 12, r: 28, gold: 10, xp: 20, ox: 0, oy: -70 }], respawn: 120, first: 90 },
    mites: { name: '바위 진드기', units: [{ hp: 1400, ad: 60, r: 60, gold: 70, xp: 140 }, { hp: 500, ad: 25, r: 38, gold: 20, xp: 30, ox: 90, oy: -40 }], respawn: 120, first: 90 },
    drake: { name: '원소 비룡', units: [{ hp: 4000, ad: 120, r: 100, gold: 150, xp: 400, epic: 'drake', ranged: 500 }], respawn: 300, first: 300 },
    titan: { name: '심연의 거신', units: [{ hp: 9000, ad: 200, r: 130, gold: 300, xp: 800, epic: 'titan', ranged: 0, armor: 120 }], respawn: 360, first: 1200 },
  };

  // Rocks + brush (symmetric, deterministic)
  D.buildTerrain = function () {
    const R = rng(1337); const rocks = []; const brush = [];
    const camps = D.CAMPS; const pits = [D.PITS.dragon, D.PITS.titan];
    const riverD = (x, y) => segDist(x, y, D.RIVER[0][0], D.RIVER[0][1], D.RIVER[1][0], D.RIVER[1][1]);
    // brush: lane-side + river
    const bseed = [];
    const addB = (x, y, r) => { bseed.push({ x, y, r }); };
    // lane side bushes (blue half, mirrored via swap)
    addB(1250, 3000, 190); addB(1250, 4800, 190); addB(1500, 6200, 170);
    addB(3200, 4800, 170); addB(2900, 6000, 170); addB(5100, 6800, 190); addB(3300, 6750, 190);
    addB(2850, 3500, 160); addB(4900, 5800, 160);
    // river bushes
    addB(2300, 2050, 180); addB(5700, 5950, 180); addB(3500, 3300, 150);
    for (const b of bseed) { brush.push({ ...b }); if (Math.abs(b.x - b.y) > 50) brush.push({ x: b.y, y: b.x, r: b.r }); }
    for (let gx = 300; gx < 7800; gx += 400) for (let gy = 300; gy < 7800; gy += 400) {
      if (gy < gx) continue;
      const x = gx + (R() - 0.5) * 200, y = gy + (R() - 0.5) * 200; const r = 150 + R() * 90; const skip = R();
      if (y < x + 60) continue;
      if (laneDist(x, y) < 470 + r * 0.4) continue;
      if (riverD(x, y) < 430 + r * 0.4) continue;
      if (Math.hypot(x - BASE[0].x, y - BASE[0].y) < 1800) continue;
      if (Math.hypot(x - BASE[1].x, y - BASE[1].y) < 1800) continue;
      if (camps.some(c => Math.hypot(x - c.x, y - c.y) < 430 + r)) continue;
      if (pits.some(c => Math.hypot(x - c.x, y - c.y) < 600 + r)) continue;
      if (brush.some(c => Math.hypot(x - c.x, y - c.y) < c.r + r + 60)) continue;
      if (skip < 0.38) continue;
      rocks.push({ x, y, r }); rocks.push({ x: y, y: x, r });
    }
    // pit walls (half rings)
    for (const p of pits) {
      const a0 = p === D.PITS.dragon ? Math.PI * 0.25 : Math.PI * 1.25;
      for (let a = -1.1; a <= 1.1; a += 0.37) rocks.push({ x: p.x + Math.cos(a0 + a) * 560, y: p.y + Math.sin(a0 + a) * 560, r: 130 });
    }
    // ---- walkable mask: lanes, river, bases, camps, pits, brush and jungle corridors; everything else is wall
    const CS = D.WALL_CELL = 50; const GW = D.MAP_W / CS, GH = D.MAP_H / CS;
    const corridors = [];
    const lanePts = []; for (const k in D.LANES) { const pl = D.LANES[k]; for (let i = 1; i < pl.length; i++) { const L = Math.hypot(pl[i][0] - pl[i - 1][0], pl[i][1] - pl[i - 1][1]); for (let d = 0; d <= L; d += 100) lanePts.push([pl[i - 1][0] + (pl[i][0] - pl[i - 1][0]) * d / L, pl[i - 1][1] + (pl[i][1] - pl[i - 1][1]) * d / L]); } }
    const nearestOn = (x, y, pts) => { let b = null, bd = 1e9; for (const p of pts) { const d = Math.hypot(p[0] - x, p[1] - y); if (d < bd) { bd = d; b = p; } } return [b, bd]; };
    const riverPts = []; for (let t = 0; t <= 1; t += 0.01) riverPts.push([D.RIVER[0][0] + (D.RIVER[1][0] - D.RIVER[0][0]) * t, D.RIVER[0][1] + (D.RIVER[1][1] - D.RIVER[0][1]) * t]);
    const jcamps = camps.filter(c => c.side >= 0);
    for (const c of jcamps) {
      const [lp] = nearestOn(c.x, c.y, lanePts); corridors.push([c.x, c.y, lp[0], lp[1]]);
      const [rp, rd] = nearestOn(c.x, c.y, riverPts); if (rd < 2600) corridors.push([c.x, c.y, rp[0], rp[1]]);
      const others = jcamps.filter(o => o !== c && o.side === c.side).sort((a, b) => Math.hypot(a.x - c.x, a.y - c.y) - Math.hypot(b.x - c.x, b.y - c.y)).slice(0, 2);
      for (const o of others) if (Math.hypot(o.x - c.x, o.y - c.y) < 2600) corridors.push([c.x, c.y, o.x, o.y]);
    }
    for (const b of brush) { const [lp, ld] = nearestOn(b.x, b.y, lanePts); const [rp, rd] = nearestOn(b.x, b.y, riverPts); const p = ld < rd ? lp : rp; if (Math.min(ld, rd) > 250) corridors.push([b.x, b.y, p[0], p[1]]); }
    const walk = (x, y) => {
      if (x < 140 || y < 140 || x > D.MAP_W - 140 || y > D.MAP_H - 140) return false;
      if (laneDist(x, y) < 330) return true;
      if (riverD(x, y) < 400) return true;
      for (const t of [0, 1]) if (Math.hypot(x - BASE[t].x, y - BASE[t].y) < 1750 || Math.hypot(x - D.FOUNTAIN[t].x, y - D.FOUNTAIN[t].y) < D.FOUNTAIN_R + 150) return true;
      for (const c of camps) if (Math.hypot(x - c.x, y - c.y) < (c.side < 0 ? 680 : 430)) return true;
      for (const b of brush) if (Math.hypot(x - b.x, y - b.y) < b.r + 70) return true;
      for (const q of corridors) if (segDist(x, y, q[0], q[1], q[2], q[3]) < 210) return true;
      return false;
    };
    let mask = '';
    for (let gy = 0; gy < GH; gy++) for (let gx = 0; gx < GW; gx++) { const x = gx * CS + CS / 2, y = gy * CS + CS / 2; mask += (walk(x, y) || walk(y, x)) ? '1' : '0'; }
    // decorative rocks only where they don't block paths
    const deco = rocks.filter(r => !walk(r.x, r.y) && !walk(r.y, r.x));
    const pitWalls = rocks.filter(r => pits.some(p => Math.abs(Math.hypot(r.x - p.x, r.y - p.y) - 560) < 5));
    return { rocks: pitWalls, deco, brush, mask, cell: CS, corridors };
  };

  // ---------------- HEROES ----------------
  // ability effect fields: dmg (per rank), ad, bad (bonus ad), ap, magic, slow:[pct,dur], stun, root, knockup, silence, pull, heal, shield
  D.HEROES = {
    brakka: {
      name: '브락카', title: '부서지지 않는 산', role: '탱커', color: '#a07850', glyph: '⛰',
      ranged: false, range: 150, base: { hp: 680, mp: 330, ad: 62, armor: 38, mr: 32, as: 0.62, ms: 335, hpg: 108, mpg: 45, adg: 3.5, armorg: 4.5, mrg: 2, asg: 0.02 },
      passive: { name: '바위 피부', desc: '전투에서 벗어난 지 6초가 지나면 최대 체력 8%의 보호막을 얻습니다.', type: 'oocShield', pct: 0.08 },
      abilities: [
        { key: 'Q', name: '대지 강타', type: 'aoe_self', radius: 320, cd: [10, 9.5, 9, 8.5, 8], mana: [50, 55, 60, 65, 70], dmg: [70, 115, 160, 205, 250], ap: 0.5, magic: true, knockup: 0.8, desc: '주변 지면을 내리쳐 적을 띄워 올리고 마법 피해를 줍니다.' },
        { key: 'W', name: '강철 의지', type: 'buff_self', cd: [14, 13, 12, 11, 10], mana: [60, 60, 60, 60, 60], dur: 4, shield: [60, 90, 120, 150, 180], shieldHp: 0.08, armor: [15, 20, 25, 30, 35], desc: '보호막과 추가 방어력을 얻습니다.' },
        { key: 'E', name: '돌진', type: 'dash', range: 550, speed: 1400, cd: [13, 12, 11, 10, 9], mana: [50, 50, 50, 50, 50], dmg: [60, 95, 130, 165, 200], ap: 0.6, magic: true, stun: 1.0, stopOnHero: true, desc: '전방으로 돌진해 처음 부딪힌 적 영웅을 기절시킵니다.' },
        { key: 'R', name: '대지 붕괴', type: 'aoe_ground', range: 650, radius: 420, delay: 0.7, cd: [110, 95, 80], mana: [100, 100, 100], dmg: [150, 250, 350], ap: 0.8, magic: true, stun: 1.5, desc: '지정한 지역을 무너뜨려 모든 적을 기절시킵니다.' },
      ],
    },
    vesh: {
      name: '베쉬', title: '그림자 칼날', role: '암살자', color: '#7a4ec7', glyph: '🗡',
      ranged: false, range: 140, base: { hp: 590, mp: 300, ad: 66, armor: 28, mr: 32, as: 0.67, ms: 345, hpg: 96, mpg: 40, adg: 3.6, armorg: 4.2, mrg: 1.5, asg: 0.03 },
      passive: { name: '세 번째 칼날', desc: '세 번째 기본 공격마다 추가 물리 피해(20 + 레벨×8)를 줍니다.', type: 'nthHit', n: 3, base: 20, perLvl: 8 },
      abilities: [
        { key: 'Q', name: '그림자 단검', type: 'skillshot', range: 950, speed: 1700, width: 60, cd: [7, 6.5, 6, 5.5, 5], mana: [40, 45, 50, 55, 60], dmg: [70, 105, 140, 175, 210], bad: 0.9, desc: '단검을 던져 처음 맞은 적에게 물리 피해를 줍니다.' },
        { key: 'W', name: '장막', type: 'buff_self', cd: [18, 17, 16, 15, 14], mana: [60, 60, 60, 60, 60], dur: 2.5, stealth: true, ms: [0.3, 0.35, 0.4, 0.45, 0.5], desc: '은신하고 이동 속도가 증가합니다. 공격하면 은신이 풀립니다.' },
        { key: 'E', name: '그림자 걸음', type: 'targeted', target: 'enemy', range: 600, blinkTo: true, cd: [12, 11, 10, 9, 8], mana: [50, 50, 50, 50, 50], dmg: [60, 95, 130, 165, 200], bad: 0.6, desc: '대상 적에게 순간이동해 물리 피해를 줍니다.' },
        { key: 'R', name: '처형', type: 'targeted', target: 'enemy', heroOnly: true, range: 500, cd: [90, 70, 50], mana: [100, 100, 100], dmg: [150, 250, 350], bad: 1.0, missingHp: 0.25, resetOnKill: true, desc: '적 영웅을 베어 잃은 체력에 비례한 피해를 줍니다. 처치 시 재사용 대기시간 초기화.' },
      ],
    },
    lyra: {
      name: '라이라', title: '별빛 사수', role: '원거리 딜러', color: '#e8c547', glyph: '🏹',
      ranged: true, range: 600, projSpeed: 2000, base: { hp: 560, mp: 320, ad: 60, armor: 26, mr: 30, as: 0.66, ms: 330, hpg: 92, mpg: 40, adg: 3.0, armorg: 4.2, mrg: 1.3, asg: 0.03 },
      passive: { name: '가속 사격', desc: '기본 공격 시 4초간 공격 속도가 6% 증가합니다(최대 5중첩).', type: 'asStack', pct: 0.06, max: 5 },
      abilities: [
        { key: 'Q', name: '관통 화살', type: 'skillshot', range: 1050, speed: 2200, width: 55, pierce: true, cd: [8, 7.5, 7, 6.5, 6], mana: [50, 55, 60, 65, 70], dmg: [30, 65, 100, 135, 170], ad: 1.1, desc: '일직선의 모든 적을 관통하는 화살을 쏩니다.' },
        { key: 'W', name: '속사', type: 'buff_self', cd: [16, 15, 14, 13, 12], mana: [40, 40, 40, 40, 40], dur: 5, as: [0.35, 0.45, 0.55, 0.65, 0.75], desc: '5초 동안 공격 속도가 크게 증가합니다.' },
        { key: 'E', name: '구르기', type: 'dash', range: 330, speed: 1300, cd: [10, 9, 8, 7, 6], mana: [30, 30, 30, 30, 30], resetAA: true, desc: '짧게 구르며 기본 공격을 초기화합니다.' },
        { key: 'R', name: '별의 화살', type: 'skillshot', range: 12000, speed: 1700, width: 120, heroOnly: true, cd: [90, 75, 60], mana: [100, 100, 100], dmg: [200, 350, 500], ap: 1.0, ad: 0.5, magic: true, stun: 1.75, desc: '맵 전체를 가로지르는 거대한 화살로 처음 맞은 적 영웅을 기절시킵니다.' },
      ],
    },
    orin: {
      name: '오린', title: '잿불의 현자', role: '메이지', color: '#e8602c', glyph: '🔥',
      ranged: true, range: 525, projSpeed: 1600, base: { hp: 540, mp: 420, ad: 52, armor: 21, mr: 30, as: 0.63, ms: 330, hpg: 88, mpg: 55, adg: 3.0, armorg: 4, mrg: 1.3, asg: 0.015 },
      passive: { name: '잔불', desc: '스킬이 적을 3초간 불태워 최대 체력의 3% 마법 피해를 입힙니다.', type: 'spellBurn', pct: 0.03 },
      abilities: [
        { key: 'Q', name: '화염구', type: 'skillshot', range: 950, speed: 1500, width: 70, explode: 180, cd: [6, 5.5, 5, 4.5, 4], mana: [50, 55, 60, 65, 70], dmg: [80, 120, 160, 200, 240], ap: 0.75, magic: true, desc: '폭발하는 화염구를 던져 주변 적에게 마법 피해를 줍니다.' },
        { key: 'W', name: '불기둥', type: 'aoe_ground', range: 850, radius: 230, delay: 0.6, cd: [9, 8.5, 8, 7.5, 7], mana: [70, 75, 80, 85, 90], dmg: [90, 135, 180, 225, 270], ap: 0.8, magic: true, knockup: 0.75, desc: '잠시 후 불기둥이 솟아 적을 띄워 올립니다.' },
        { key: 'E', name: '서리 파동', type: 'aoe_self', radius: 380, cd: [12, 11, 10, 9, 8], mana: [60, 60, 60, 60, 60], dmg: [50, 80, 110, 140, 170], ap: 0.4, magic: true, slow: [0.5, 1.5], desc: '냉기를 방출해 주변 적을 둔화시킵니다.' },
        { key: 'R', name: '운석 낙하', type: 'aoe_ground', range: 1300, radius: 400, delay: 1.1, cd: [90, 80, 70], mana: [100, 100, 100], dmg: [250, 375, 500], ap: 0.9, magic: true, desc: '거대한 운석을 떨어뜨려 넓은 범위에 막대한 피해를 줍니다.' },
      ],
    },
    sela: {
      name: '셀라', title: '심해의 인도자', role: '서포터', color: '#3fb0a8', glyph: '⚓',
      ranged: true, range: 500, projSpeed: 1500, base: { hp: 600, mp: 380, ad: 52, armor: 30, mr: 30, as: 0.63, ms: 335, hpg: 100, mpg: 50, adg: 2.8, armorg: 4.5, mrg: 1.5, asg: 0.015 },
      passive: { name: '조수의 축복', desc: '근처 아군 영웅이 초당 (1 + 레벨×0.4) 체력을 회복합니다.', type: 'auraRegen' },
      abilities: [
        { key: 'Q', name: '사슬 갈고리', type: 'skillshot', range: 1000, speed: 1800, width: 70, pull: true, cd: [18, 16.5, 15, 13.5, 12], mana: [70, 75, 80, 85, 90], dmg: [80, 125, 170, 215, 260], ap: 0.7, magic: true, stun: 0.6, desc: '갈고리를 던져 처음 맞은 적을 끌어당기고 잠시 기절시킵니다.' },
        { key: 'W', name: '치유의 물결', type: 'targeted', target: 'ally', range: 750, selfOk: true, cd: [12, 11, 10, 9, 8], mana: [70, 80, 90, 100, 110], heal: [70, 100, 130, 160, 190], ap: 0.5, alsoSelf: 0.5, desc: '아군과 자신의 체력을 회복시킵니다.' },
        { key: 'E', name: '수호 방패', type: 'targeted', target: 'ally', range: 750, selfOk: true, cd: [14, 13, 12, 11, 10], mana: [60, 60, 60, 60, 60], shield: [80, 115, 150, 185, 220], ap: 0.6, dur: 2.5, desc: '아군에게 보호막을 씌웁니다.' },
        { key: 'R', name: '성역', type: 'zone', range: 600, radius: 480, dur: 4, cd: [120, 105, 90], mana: [100, 100, 100], healPs: [60, 90, 120], ap: 0.15, slow: [0.4, 0.5], desc: '성역을 펼쳐 아군을 지속 치유하고 적을 둔화시킵니다.' },
      ],
    },
    korr: {
      name: '코르', title: '피의 도끼', role: '전사', color: '#c23b3b', glyph: '🪓',
      ranged: false, range: 175, base: { hp: 680, mp: 0, ad: 72, armor: 39, mr: 34, as: 0.65, ms: 345, hpg: 108, mpg: 0, adg: 3.9, armorg: 4.6, mrg: 2, asg: 0.025 },
      passive: { name: '피의 굶주림', desc: '모든 피해의 13%만큼 체력을 회복합니다. 마나를 사용하지 않습니다.', type: 'omnivamp', pct: 0.13 },
      abilities: [
        { key: 'Q', name: '가르기', type: 'cone', range: 380, angle: 1.9, cd: [7, 6.5, 6, 5.5, 5], mana: [0, 0, 0, 0, 0], dmg: [75, 115, 155, 195, 235], bad: 1.0, healPct: 0.4, desc: '전방을 크게 베고 영웅에게 준 피해의 40%만큼 회복합니다.' },
        { key: 'W', name: '전투 함성', type: 'aoe_self', radius: 420, cd: [13, 12, 11, 10, 9], mana: [0, 0, 0, 0, 0], dmg: [40, 70, 100, 130, 160], bad: 0.5, slow: [0.45, 2], desc: '함성을 질러 주변 적을 둔화시킵니다.' },
        { key: 'E', name: '도약', type: 'dash', range: 650, speed: 1500, leap: true, land: 220, cd: [14, 13, 12, 11, 10], mana: [0, 0, 0, 0, 0], dmg: [70, 105, 140, 175, 210], bad: 0.7, desc: '지정 위치로 도약해 착지 지점에 피해를 줍니다.' },
        { key: 'R', name: '광폭화', type: 'buff_self', cd: [100, 85, 70], mana: [0, 0, 0], dur: 8, as: [0.5, 0.7, 0.9], adFlat: [30, 50, 70], lifesteal: [0.2, 0.25, 0.3], grow: true, desc: '광폭화해 공격력, 공격 속도, 생명력 흡수가 크게 증가합니다.' },
      ],
    },
    nyx: {
      name: '닉스', title: '공허의 직조자', role: '메이지', color: '#5b3fb0', glyph: '🌀',
      ranged: true, range: 550, projSpeed: 1600, base: { hp: 530, mp: 450, ad: 50, armor: 20, mr: 30, as: 0.62, ms: 330, hpg: 86, mpg: 55, adg: 2.8, armorg: 4, mrg: 1.3, asg: 0.015 },
      passive: { name: '공허 흡수', desc: '스킬로 적을 처치하면 최대 마나의 5%를 회복합니다. 스킬 가속 +10.', type: 'manaOnKill', haste: 10 },
      abilities: [
        { key: 'Q', name: '공허 속박', type: 'skillshot', range: 1100, speed: 1300, width: 70, cd: [11, 10.5, 10, 9.5, 9], mana: [60, 65, 70, 75, 80], dmg: [80, 125, 170, 215, 260], ap: 0.75, magic: true, root: [1.5, 1.75, 2, 2.25, 2.5], desc: '속박 구체를 던져 처음 맞은 적을 묶습니다.' },
        { key: 'W', name: '공허 웅덩이', type: 'zone', range: 900, radius: 260, dur: 3, cd: [10, 9.5, 9, 8.5, 8], mana: [70, 75, 80, 85, 90], dps: [35, 55, 75, 95, 115], ap: 0.3, magic: true, slow: [0.25, 0.5], enemy: true, desc: '지정 위치에 웅덩이를 만들어 지속 피해를 줍니다.' },
        { key: 'E', name: '차원 이동', type: 'blink', range: 475, cd: [18, 16, 14, 12, 10], mana: [60, 60, 60, 60, 60], desc: '짧은 거리를 순간이동합니다.' },
        { key: 'R', name: '특이점', type: 'aoe_ground', range: 900, radius: 420, delay: 0.9, cd: [120, 100, 80], mana: [100, 100, 100], dmg: [200, 300, 400], ap: 0.8, magic: true, pullCenter: true, stun: 1.0, desc: '특이점을 만들어 범위의 적을 중심으로 끌어당기고 기절시킵니다.' },
      ],
    },
    thorne: {
      name: '쏜', title: '야생의 사냥꾼', role: '정글러', color: '#4c9a3a', glyph: '🌿',
      ranged: false, range: 160, base: { hp: 620, mp: 300, ad: 64, armor: 33, mr: 32, as: 0.65, ms: 345, hpg: 100, mpg: 40, adg: 3.5, armorg: 4.2, mrg: 1.8, asg: 0.025 },
      passive: { name: '사냥 본능', desc: '몬스터에게 30% 추가 피해를 주고, 몬스터 처치 시 체력 40을 회복합니다.', type: 'monsterBonus' },
      abilities: [
        { key: 'Q', name: '가시 채찍', type: 'targeted', target: 'enemy', range: 450, cd: [8, 7.5, 7, 6.5, 6], mana: [40, 45, 50, 55, 60], dmg: [70, 110, 150, 190, 230], bad: 0.8, slow: [0.5, 1.5], desc: '대상을 채찍질해 피해를 주고 둔화시킵니다.' },
        { key: 'W', name: '가시 덤불', type: 'buff_self', cd: [14, 13, 12, 11, 10], mana: [50, 50, 50, 50, 50], dur: 4, armor: [20, 25, 30, 35, 40], mr: [20, 25, 30, 35, 40], auraDps: [25, 40, 55, 70, 85], desc: '가시를 둘러 방어력과 마법 저항력을 얻고 주변 적에게 지속 피해를 줍니다.' },
        { key: 'E', name: '덩굴 도약', type: 'targeted', target: 'enemy', range: 650, dashTo: true, cd: [12, 11, 10, 9, 8], mana: [50, 50, 50, 50, 50], dmg: [60, 90, 120, 150, 180], bad: 0.6, stun: 0.5, desc: '대상에게 도약해 피해를 주고 잠시 기절시킵니다.' },
        { key: 'R', name: '야생의 사냥', type: 'buff_self', cd: [100, 85, 70], mana: [100, 100, 100], dur: 7, ms: [0.4, 0.5, 0.6], adFlat: [40, 60, 80], allyMs: 0.25, desc: '자신과 주변 아군의 이동 속도가 증가하고 공격력이 크게 증가합니다.' },
      ],
    },
    rook: {
      name: '루크', title: '포격 기술자', role: '메이지', color: '#8a8f99', glyph: '💣',
      ranged: true, range: 575, projSpeed: 1500, base: { hp: 550, mp: 400, ad: 54, armor: 22, mr: 30, as: 0.64, ms: 330, hpg: 90, mpg: 50, adg: 3.0, armorg: 4, mrg: 1.3, asg: 0.02 },
      passive: { name: '폭약 전문가', desc: '포탑에 25% 추가 피해를 줍니다.', type: 'towerBonus' },
      abilities: [
        { key: 'Q', name: '포탄', type: 'skillshot', range: 1150, speed: 1600, width: 80, explode: 210, cd: [7, 6.5, 6, 5.5, 5], mana: [50, 55, 60, 65, 70], dmg: [80, 125, 170, 215, 260], ap: 0.7, magic: true, desc: '폭발하는 포탄을 발사합니다.' },
        { key: 'W', name: '덫 설치', type: 'trap', range: 750, radius: 90, cd: [14, 13, 12, 11, 10], mana: [50, 50, 50, 50, 50], dmg: [60, 100, 140, 180, 220], ap: 0.5, magic: true, root: [1.5, 1.5, 1.5, 1.5, 1.5], maxTraps: 3, desc: '적이 밟으면 속박되는 덫을 설치합니다(최대 3개).' },
        { key: 'E', name: '반동 사격', type: 'dash', range: 420, speed: 1500, backward: true, cd: [14, 13, 12, 11, 10], mana: [60, 60, 60, 60, 60], dmg: [60, 90, 120, 150, 180], ap: 0.5, magic: true, slow: [0.5, 1.5], blastAtStart: 250, desc: '전방에 포격하며 뒤로 튕겨나갑니다. 맞은 적은 둔화됩니다.' },
        { key: 'R', name: '집중 포격', type: 'barrage', range: 3000, radius: 520, shells: 8, shellR: 170, dur: 3, cd: [100, 90, 80], mana: [100, 100, 100], dmg: [90, 130, 170], ap: 0.3, magic: true, desc: '먼 지역에 3초 동안 포탄 8발을 퍼붓습니다.' },
      ],
    },
    mira: {
      name: '미라', title: '새벽의 사도', role: '서포터', color: '#f2e6b8', glyph: '✨',
      ranged: true, range: 550, projSpeed: 1600, base: { hp: 560, mp: 400, ad: 50, armor: 26, mr: 30, as: 0.63, ms: 330, hpg: 92, mpg: 50, adg: 2.8, armorg: 4.2, mrg: 1.3, asg: 0.015 },
      passive: { name: '빛의 은총', desc: '스킬을 사용하면 주변 아군의 이동 속도가 2초간 15% 증가합니다.', type: 'castHaste' },
      abilities: [
        { key: 'Q', name: '빛의 창', type: 'skillshot', range: 1000, speed: 1800, width: 65, pierce: true, cd: [8, 7.5, 7, 6.5, 6], mana: [60, 65, 70, 75, 80], dmg: [70, 110, 150, 190, 230], ap: 0.6, magic: true, slow: [0.35, 1.5], desc: '관통하는 빛의 창을 던져 적을 둔화시킵니다.' },
        { key: 'W', name: '반짝임', type: 'targeted', target: 'ally', range: 750, selfOk: true, cd: [12, 11, 10, 9, 8], mana: [60, 60, 60, 60, 60], shield: [60, 90, 120, 150, 180], ap: 0.5, dur: 2.5, msBuff: 0.3, desc: '아군에게 보호막과 이동 속도를 부여합니다.' },
        { key: 'E', name: '섬광', type: 'aoe_ground', range: 800, radius: 260, delay: 0.5, cd: [14, 13, 12, 11, 10], mana: [70, 70, 70, 70, 70], dmg: [70, 105, 140, 175, 210], ap: 0.5, magic: true, stun: 1.2, desc: '지정 위치에 섬광을 터뜨려 적을 기절시킵니다.' },
        { key: 'R', name: '새벽의 빛', type: 'global_heal', cd: [130, 115, 100], mana: [100, 100, 100], heal: [150, 225, 300], ap: 0.5, radius: 600, dmg: [150, 225, 300], magic: true, desc: '모든 아군 영웅을 치유하고 주변 적에게 피해를 줍니다.' },
      ],
    },
    seren: {
      name: '세렌', title: '폭풍의 전령', role: '메이지', color: '#4fc3f7', glyph: '⚡',
      ranged: true, range: 550, projSpeed: 1700, base: { hp: 540, mp: 420, ad: 52, armor: 21, mr: 30, as: 0.64, ms: 330, hpg: 88, mpg: 52, adg: 3.0, armorg: 4, mrg: 1.3, asg: 0.015 },
      passive: { name: '정전기 축적', desc: '스킬을 3번 사용할 때마다 다음 스킬이 처음 맞힌 영웅을 0.75초 기절시킵니다.', type: 'nthSpellStun' },
      abilities: [
        { key: 'Q', name: '연쇄 번개', type: 'chain', target: 'enemy', range: 650, bounces: 4, bounceRange: 480, falloff: 0.85, cd: [7, 6.5, 6, 5.5, 5], mana: [55, 60, 65, 70, 75], dmg: [70, 105, 140, 175, 210], ap: 0.6, magic: true, desc: '번개가 대상과 주변 적 최대 4명에게 튕기며 마법 피해를 줍니다.' },
        { key: 'W', name: '폭풍 장막', type: 'buff_self', cd: [15, 14, 13, 12, 11], mana: [60, 60, 60, 60, 60], dur: 2.5, shield: [70, 105, 140, 175, 210], shieldAp: 0.5, ms: [0.25, 0.3, 0.35, 0.4, 0.45], desc: '보호막을 두르고 이동 속도가 증가합니다.' },
        { key: 'E', name: '위상 교환', type: 'swap', range: 700, cd: [20, 18, 16, 14, 12], mana: [70, 70, 70, 70, 70], dmg: [60, 90, 120, 150, 180], ap: 0.4, magic: true, slow: [0.4, 1.5], desc: '대상 영웅(아군 또는 적)과 위치를 맞바꿉니다. 적이면 피해를 주고 둔화시킵니다.' },
        { key: 'R', name: '뇌우', type: 'zone', range: 900, radius: 520, dur: 4, cd: [110, 95, 80], mana: [100, 100, 100], dps: [90, 140, 190], ap: 0.35, magic: true, slow: [0.35, 0.5], enemy: true, desc: '넓은 지역에 뇌우를 일으켜 4초 동안 강력한 지속 피해를 줍니다.' },
      ],
    },
    grim: {
      name: '그림', title: '방패의 맹세', role: '탱커', color: '#b0b8c8', glyph: '🛡',
      ranged: false, range: 160, base: { hp: 690, mp: 320, ad: 60, armor: 40, mr: 32, as: 0.62, ms: 335, hpg: 110, mpg: 45, adg: 3.2, armorg: 4.6, mrg: 2, asg: 0.02 },
      passive: { name: '굳건함', desc: '받는 모든 피해가 8% 감소합니다.', type: 'dmgReduce', pct: 0.08 },
      abilities: [
        { key: 'Q', name: '방패 투척', type: 'skillshot', range: 900, speed: 1600, width: 90, cd: [10, 9.5, 9, 8.5, 8], mana: [50, 55, 60, 65, 70], dmg: [70, 110, 150, 190, 230], ap: 0.5, magic: true, knockback: 320, slow: [0.3, 1.5], desc: '방패를 던져 처음 맞은 적을 밀쳐냅니다.' },
        { key: 'W', name: '도발', type: 'aoe_self', radius: 360, cd: [14, 13, 12, 11, 10], mana: [60, 60, 60, 60, 60], dmg: [40, 65, 90, 115, 140], ap: 0.3, magic: true, taunt: [1.0, 1.15, 1.3, 1.45, 1.6], selfShield: [60, 90, 120, 150, 180], desc: '주변 적이 자신을 강제로 공격하게 만들고 보호막을 얻습니다.' },
        { key: 'E', name: '수호 돌진', type: 'targeted', target: 'ally', range: 850, dashTo: true, cd: [16, 15, 14, 13, 12], mana: [60, 60, 60, 60, 60], shield: [70, 100, 130, 160, 190], shieldHp: 0.05, dur: 3, desc: '아군에게 돌진해 자신과 아군에게 보호막을 씌웁니다.' },
        { key: 'R', name: '대지의 분노', type: 'aoe_self', radius: 460, cd: [110, 95, 80], mana: [100, 100, 100], dmg: [150, 250, 350], ap: 0.6, magic: true, knockback: 380, stun: 1.0, desc: '땅을 내리쳐 주변 모든 적을 밀쳐내고 기절시킵니다.' },
      ],
    },
    yana: {
      name: '야나', title: '귀환하는 칼날', role: '원거리 딜러', color: '#e05a9a', glyph: '🪃',
      ranged: true, range: 575, projSpeed: 2100, base: { hp: 570, mp: 320, ad: 61, armor: 26, mr: 30, as: 0.65, ms: 330, hpg: 92, mpg: 40, adg: 3.1, armorg: 4.2, mrg: 1.3, asg: 0.03 },
      passive: { name: '마무리 일격', desc: '기본 공격이 대상의 잃은 체력 6%만큼 추가 피해를 줍니다.', type: 'execute', pct: 0.06 },
      abilities: [
        { key: 'Q', name: '귀환 칼날', type: 'skillshot', boomerang: true, pierce: true, range: 850, speed: 1500, width: 80, cd: [8, 7.5, 7, 6.5, 6], mana: [45, 50, 55, 60, 65], dmg: [40, 65, 90, 115, 140], ad: 0.8, desc: '칼날을 던집니다. 칼날은 되돌아오며 경로의 모든 적을 두 번 벱니다.' },
        { key: 'W', name: '사냥 표식', type: 'targeted', target: 'enemy', range: 900, cd: [14, 13, 12, 11, 10], mana: [50, 50, 50, 50, 50], mark: [0.1, 0.12, 0.14, 0.16, 0.18], markDur: 4, desc: '대상에게 표식을 남겨 4초간 모든 피해를 더 받게 하고 위치를 드러냅니다.' },
        { key: 'E', name: '측면 도약', type: 'dash', range: 380, speed: 1400, cd: [11, 10, 9, 8, 7], mana: [40, 40, 40, 40, 40], resetAA: true, asBuff: 0.4, desc: '짧게 도약하고 2초간 공격 속도가 증가합니다.' },
        { key: 'R', name: '칼날 폭풍', type: 'volley', range: 1000, speed: 1800, width: 55, count: 14, spread: 0.7, dur: 1.4, cd: [100, 85, 70], mana: [100, 100, 100], dmg: [45, 70, 95], ad: 0.35, desc: '1.4초에 걸쳐 전방 부채꼴로 칼날 14개를 난사합니다.' },
      ],
    },
    tork: {
      name: '토르크', title: '폭풍 도끼날', role: '전사', color: '#d88a2a', glyph: '🌪',
      ranged: false, range: 170, base: { hp: 640, mp: 0, ad: 66, armor: 34, mr: 32, as: 0.65, ms: 345, hpg: 102, mpg: 0, adg: 3.8, armorg: 4.3, mrg: 2, asg: 0.025 },
      passive: { name: '분노', desc: '잃은 체력에 비례해 기본 공격 피해가 최대 40% 증가합니다. 마나를 사용하지 않습니다.', type: 'rage' },
      abilities: [
        { key: 'Q', name: '회오리 베기', type: 'buff_self', cd: [9, 8.5, 8, 7.5, 7], mana: [0, 0, 0, 0, 0], dur: 2.5, auraDps: [50, 75, 100, 125, 150], auraBad: 0.6, ms: [0.15, 0.15, 0.15, 0.15, 0.15], desc: '2.5초 동안 회전하며 주변 적에게 지속 피해를 줍니다.' },
        { key: 'W', name: '집어던지기', type: 'fling', target: 'enemy', range: 260, cd: [14, 13, 12, 11, 10], mana: [0, 0, 0, 0, 0], dmg: [60, 95, 130, 165, 200], bad: 0.6, stun: 0.75, desc: '가까운 적을 붙잡아 등 뒤로 내던지고 기절시킵니다.' },
        { key: 'E', name: '돌파', type: 'dash', range: 520, speed: 1500, passHit: true, cd: [12, 11, 10, 9, 8], mana: [0, 0, 0, 0, 0], dmg: [60, 90, 120, 150, 180], bad: 0.7, desc: '적들을 뚫고 돌진하며 경로의 모든 적에게 피해를 줍니다.' },
        { key: 'R', name: '천둥 낙하', type: 'targeted', target: 'enemy', heroOnly: true, range: 750, dashTo: true, land: 320, cd: [100, 85, 70], mana: [0, 0, 0], dmg: [160, 260, 360], bad: 1.0, knockup: 1.0, desc: '적 영웅에게 뛰어올라 내리찍어 주변 적을 띄워 올립니다.' },
      ],
    },
    hael: {
      name: '하엘', title: '서리 창기사', role: '전사', color: '#8fd3ff', glyph: '❄',
      ranged: false, range: 190, base: { hp: 670, mp: 320, ad: 68, armor: 37, mr: 32, as: 0.65, ms: 345, hpg: 108, mpg: 42, adg: 3.7, armorg: 4.4, mrg: 2, asg: 0.025 },
      passive: { name: '서리 갑주', desc: '전투에서 벗어난 지 6초가 지나면 최대 체력 6%의 보호막을 얻습니다.', type: 'oocShield', pct: 0.06 },
      abilities: [
        { key: 'Q', name: '서리 투창', type: 'skillshot', range: 850, speed: 1800, width: 70, cd: [8, 7.5, 7, 6.5, 6], mana: [45, 50, 55, 60, 65], dmg: [80, 125, 170, 215, 260], bad: 1.0, slow: [0.45, 1.75], desc: '얼음 창을 던져 처음 맞은 적에게 피해를 주고 둔화시킵니다.' },
        { key: 'W', name: '빙결 갑옷', type: 'buff_self', cd: [15, 14, 13, 12, 11], mana: [60, 60, 60, 60, 60], dur: 4, shield: [70, 100, 130, 160, 190], shieldHp: 0.06, mr: [15, 20, 25, 30, 35], desc: '얼음 갑옷을 둘러 보호막과 마법 저항력을 얻습니다.' },
        { key: 'E', name: '빙판 돌격', type: 'dash', range: 550, speed: 1500, passHit: true, cd: [13, 12, 11, 10, 9], mana: [50, 50, 50, 50, 50], dmg: [60, 95, 130, 165, 200], bad: 0.6, desc: '얼음 위를 미끄러지듯 돌진하며 경로의 모든 적에게 피해를 줍니다.' },
        { key: 'R', name: '영구 동토', type: 'aoe_ground', range: 700, radius: 400, delay: 0.6, cd: [110, 95, 80], mana: [100, 100, 100], dmg: [150, 250, 350], bad: 0.8, root: [1.25, 1.5, 1.75], desc: '지정한 지역을 얼려 범위 안 모든 적을 속박합니다.' },
      ],
    },
    pell: {
      name: '펠', title: '역병 연금술사', role: '메이지', color: '#8bc34a', glyph: '⚗',
      ranged: true, range: 525, projSpeed: 1500, base: { hp: 545, mp: 430, ad: 51, armor: 22, mr: 30, as: 0.63, ms: 335, hpg: 90, mpg: 54, adg: 2.9, armorg: 4, mrg: 1.3, asg: 0.015 },
      passive: { name: '부식', desc: '스킬이 적을 3초간 부식시켜 최대 체력의 2.5% 마법 피해를 입힙니다.', type: 'spellBurn', pct: 0.025 },
      abilities: [
        { key: 'Q', name: '독 플라스크', type: 'skillshot', range: 900, speed: 1400, width: 70, explode: 220, cd: [7, 6.5, 6, 5.5, 5], mana: [50, 55, 60, 65, 70], dmg: [70, 110, 150, 190, 230], ap: 0.7, magic: true, slow: [0.3, 1.5], desc: '깨지면 터지는 독 플라스크를 던져 주변 적을 둔화시킵니다.' },
        { key: 'W', name: '독안개', type: 'zone', range: 850, radius: 280, dur: 3.5, cd: [11, 10.5, 10, 9.5, 9], mana: [70, 75, 80, 85, 90], dps: [30, 50, 70, 90, 110], ap: 0.3, magic: true, slow: [0.2, 0.5], enemy: true, desc: '지정 위치에 독안개를 피워 지속 피해를 줍니다.' },
        { key: 'E', name: '연막탄', type: 'buff_self', cd: [18, 17, 16, 15, 14], mana: [60, 60, 60, 60, 60], dur: 2, stealth: true, ms: [0.25, 0.3, 0.35, 0.4, 0.45], desc: '연막을 터뜨려 잠시 은신하고 이동 속도가 증가합니다.' },
        { key: 'R', name: '역병 구름', type: 'zone', range: 1000, radius: 560, dur: 5, cd: [110, 95, 80], mana: [100, 100, 100], dps: [70, 110, 150], ap: 0.3, magic: true, slow: [0.3, 0.5], enemy: true, desc: '거대한 역병 구름을 퍼뜨려 5초 동안 넓은 지역에 지속 피해를 줍니다.' },
      ],
    },
    hana: {
      name: '하나', title: '바람의 궁수', role: '원거리 딜러', color: '#7ee0b0', glyph: '🍃',
      ranged: true, range: 600, projSpeed: 2100, base: { hp: 560, mp: 310, ad: 59, armor: 26, mr: 30, as: 0.67, ms: 335, hpg: 92, mpg: 40, adg: 3.0, armorg: 4.2, mrg: 1.3, asg: 0.03 },
      passive: { name: '바람의 흐름', desc: '네 번째 기본 공격마다 추가 물리 피해(15 + 레벨×9)를 줍니다.', type: 'nthHit', n: 4, base: 15, perLvl: 9 },
      abilities: [
        { key: 'Q', name: '바람 부채', type: 'cone', range: 600, angle: 0.9, cd: [7, 6.5, 6, 5.5, 5], mana: [45, 50, 55, 60, 65], dmg: [40, 70, 100, 130, 160], ad: 0.9, desc: '전방 부채꼴로 바람 화살을 흩뿌려 물리 피해를 줍니다.' },
        { key: 'W', name: '순풍', type: 'buff_self', cd: [16, 15, 14, 13, 12], mana: [40, 40, 40, 40, 40], dur: 4, as: [0.25, 0.32, 0.4, 0.47, 0.55], ms: [0.15, 0.18, 0.21, 0.24, 0.27], desc: '바람을 타고 공격 속도와 이동 속도가 증가합니다.' },
        { key: 'E', name: '바람 걸음', type: 'blink', range: 380, cd: [14, 13, 12, 11, 10], mana: [40, 40, 40, 40, 40], desc: '바람이 되어 짧은 거리를 순간이동합니다.' },
        { key: 'R', name: '대돌풍', type: 'skillshot', range: 1300, speed: 1500, width: 160, pierce: true, knockback: 350, cd: [100, 85, 70], mana: [100, 100, 100], dmg: [180, 280, 380], ad: 0.8, desc: '거대한 돌풍 화살을 쏘아 경로의 모든 적을 밀쳐냅니다.' },
      ],
    },
    borun: {
      name: '보룬', title: '철벽 거인', role: '탱커', color: '#7f8c8d', glyph: '🗿',
      ranged: false, range: 160, base: { hp: 680, mp: 310, ad: 58, armor: 38, mr: 33, as: 0.6, ms: 330, hpg: 112, mpg: 44, adg: 3.3, armorg: 4.7, mrg: 2.1, asg: 0.02 },
      passive: { name: '강철 피부', desc: '받는 모든 피해가 6% 감소합니다.', type: 'dmgReduce', pct: 0.06 },
      abilities: [
        { key: 'Q', name: '지진파', type: 'cone', range: 500, angle: 1.2, cd: [9, 8.5, 8, 7.5, 7], mana: [50, 55, 60, 65, 70], dmg: [70, 110, 150, 190, 230], ap: 0.5, magic: true, slow: [0.45, 1.5], desc: '땅을 쳐 전방 부채꼴의 적에게 피해를 주고 둔화시킵니다.' },
        { key: 'W', name: '철벽', type: 'buff_self', cd: [16, 15, 14, 13, 12], mana: [60, 60, 60, 60, 60], dur: 3, shield: [80, 115, 150, 185, 220], shieldHp: 0.07, armor: [20, 25, 30, 35, 40], desc: '몸을 굳혀 큰 보호막과 방어력을 얻습니다.' },
        { key: 'E', name: '붙잡아 던지기', type: 'fling', target: 'enemy', range: 260, cd: [16, 15, 14, 13, 12], mana: [60, 60, 60, 60, 60], dmg: [40, 65, 90, 115, 140], ap: 0.35, magic: true, stun: 0.75, desc: '가까운 적을 붙잡아 등 뒤로 던지고 기절시킵니다.' },
        { key: 'R', name: '거인의 일격', type: 'aoe_self', radius: 500, cd: [120, 100, 80], mana: [100, 100, 100], dmg: [150, 250, 350], ap: 0.6, magic: true, knockup: 1.25, desc: '거대한 발로 땅을 굴러 주변 모든 적을 띄워 올립니다.' },
      ],
    },
    sira: {
      name: '시라', title: '달그림자', role: '암살자', color: '#9fa8da', glyph: '🌙',
      ranged: false, range: 140, base: { hp: 600, mp: 290, ad: 69, armor: 30, mr: 32, as: 0.68, ms: 350, hpg: 98, mpg: 38, adg: 3.7, armorg: 4.1, mrg: 1.5, asg: 0.03 },
      passive: { name: '초승달', desc: '기본 공격이 대상의 잃은 체력 5%만큼 추가 피해를 줍니다.', type: 'execute', pct: 0.05 },
      abilities: [
        { key: 'Q', name: '달빛 베기', type: 'dash', range: 450, speed: 1600, passHit: true, cd: [8, 7.5, 7, 6.5, 6], mana: [40, 45, 50, 55, 60], dmg: [70, 105, 140, 175, 210], bad: 0.8, desc: '전방으로 질주하며 경로의 모든 적을 벱니다.' },
        { key: 'W', name: '초승 원무', type: 'aoe_self', radius: 300, cd: [10, 9.5, 9, 8.5, 8], mana: [50, 50, 50, 50, 50], dmg: [60, 95, 130, 165, 200], bad: 0.7, slow: [0.35, 1], desc: '원을 그리며 칼을 휘둘러 주변 적에게 피해를 주고 둔화시킵니다.' },
        { key: 'E', name: '그림자 숨기', type: 'buff_self', cd: [20, 18, 16, 14, 12], mana: [60, 60, 60, 60, 60], dur: 2.5, stealth: true, ms: [0.3, 0.35, 0.4, 0.45, 0.5], desc: '그림자에 숨어 은신하고 이동 속도가 증가합니다.' },
        { key: 'R', name: '만월의 처단', type: 'targeted', target: 'enemy', heroOnly: true, range: 600, blinkTo: true, cd: [85, 65, 45], mana: [100, 100, 100], dmg: [150, 250, 350], bad: 1.0, missingHp: 0.25, resetOnKill: true, desc: '적 영웅에게 순간이동해 잃은 체력에 비례한 큰 피해를 줍니다. 처치 시 재사용 대기시간 초기화.' },
      ],
    },
    teo: {
      name: '테오', title: '종소리 사제', role: '서포터', color: '#ffcc80', glyph: '🔔',
      ranged: true, range: 525, projSpeed: 1500, base: { hp: 620, mp: 400, ad: 52, armor: 32, mr: 30, as: 0.62, ms: 335, hpg: 98, mpg: 50, adg: 2.7, armorg: 4.4, mrg: 1.5, asg: 0.015 },
      passive: { name: '평온의 종', desc: '근처 아군 영웅이 초당 (1 + 레벨×0.4) 체력을 회복합니다.', type: 'auraRegen' },
      abilities: [
        { key: 'Q', name: '음파', type: 'skillshot', range: 950, speed: 1600, width: 75, cd: [11, 10, 9, 8, 7], mana: [55, 60, 65, 70, 75], dmg: [80, 125, 170, 215, 260], ap: 0.65, magic: true, stun: 1.1, desc: '울려 퍼지는 음파를 날려 처음 맞은 적을 기절시킵니다.' },
        { key: 'W', name: '축복의 종', type: 'targeted', target: 'ally', range: 750, selfOk: true, cd: [11, 10, 9, 8, 7], mana: [70, 75, 80, 85, 90], heal: [60, 90, 120, 150, 180], ap: 0.45, alsoSelf: 0.4, desc: '아군과 자신의 체력을 회복시킵니다.' },
        { key: 'E', name: '정적', type: 'aoe_self', radius: 400, cd: [14, 13, 12, 11, 10], mana: [60, 60, 60, 60, 60], dmg: [40, 65, 90, 115, 140], ap: 0.3, magic: true, slow: [0.5, 2], desc: '종을 울려 주변 적을 크게 둔화시킵니다.' },
        { key: 'R', name: '대성당의 울림', type: 'aoe_ground', range: 800, radius: 450, delay: 0.8, cd: [120, 105, 90], mana: [100, 100, 100], dmg: [150, 225, 300], ap: 0.6, magic: true, stun: 1.25, desc: '거대한 종소리를 울려 지정 지역의 모든 적을 기절시킵니다.' },
      ],
    },
    baku: {
      name: '바쿠', title: '늪지의 포식자', role: '정글러', color: '#558b2f', glyph: '🐊',
      ranged: false, range: 165, base: { hp: 670, mp: 290, ad: 67, armor: 37, mr: 33, as: 0.65, ms: 350, hpg: 108, mpg: 38, adg: 3.6, armorg: 4.3, mrg: 1.9, asg: 0.025 },
      passive: { name: '포식', desc: '몬스터에게 30% 추가 피해를 주고, 몬스터 처치 시 체력 40을 회복합니다.', type: 'monsterBonus' },
      abilities: [
        { key: 'Q', name: '물어뜯기', type: 'targeted', target: 'enemy', range: 250, cd: [7, 6.5, 6, 5.5, 5], mana: [35, 40, 45, 50, 55], dmg: [80, 120, 160, 200, 240], bad: 1.0, slow: [0.3, 1], desc: '대상을 물어뜯어 큰 물리 피해를 주고 둔화시킵니다.' },
        { key: 'W', name: '꼬리 휘두르기', type: 'aoe_self', radius: 380, cd: [10, 9.5, 9, 8.5, 8], mana: [45, 45, 45, 45, 45], dmg: [60, 95, 130, 165, 200], bad: 0.6, desc: '꼬리를 휘둘러 주변 모든 적에게 피해를 줍니다.' },
        { key: 'E', name: '늪 잠수', type: 'dash', range: 600, speed: 1300, leap: true, land: 240, cd: [14, 13, 12, 11, 10], mana: [50, 50, 50, 50, 50], dmg: [60, 90, 120, 150, 180], bad: 0.6, desc: '늪에 잠수했다가 지정 위치에서 솟구쳐 착지 지점에 피해를 줍니다.' },
        { key: 'R', name: '사냥감 낚아채기', type: 'targeted', target: 'enemy', heroOnly: true, range: 650, dashTo: true, land: 280, cd: [110, 95, 80], mana: [100, 100, 100], dmg: [150, 250, 350], bad: 0.9, knockup: 1.25, desc: '적 영웅에게 뛰어들어 주변 적을 띄워 올립니다.' },
      ],
    },
    elo: {
      name: '엘로', title: '시간 직조자', role: '메이지', color: '#ce93d8', glyph: '⏳',
      ranged: true, range: 550, projSpeed: 1600, base: { hp: 535, mp: 440, ad: 50, armor: 21, mr: 30, as: 0.62, ms: 330, hpg: 87, mpg: 55, adg: 2.8, armorg: 4, mrg: 1.3, asg: 0.015 },
      passive: { name: '시간 가속', desc: '스킬을 3번 사용할 때마다 다음 스킬이 처음 맞힌 영웅을 0.75초 기절시킵니다.', type: 'nthSpellStun' },
      abilities: [
        { key: 'Q', name: '시간 탄환', type: 'skillshot', range: 1000, speed: 1700, width: 65, pierce: true, cd: [6, 5.5, 5, 4.5, 4], mana: [45, 50, 55, 60, 65], dmg: [70, 105, 140, 175, 210], ap: 0.65, magic: true, desc: '시간의 탄환을 쏘아 일직선의 모든 적에게 마법 피해를 줍니다.' },
        { key: 'W', name: '지연 폭발', type: 'aoe_ground', range: 850, radius: 260, delay: 1.0, cd: [10, 9.5, 9, 8.5, 8], mana: [70, 75, 80, 85, 90], dmg: [100, 150, 200, 250, 300], ap: 0.85, magic: true, stun: 0.75, desc: '1초 뒤 폭발하는 시간 균열을 만들어 적을 기절시킵니다.' },
        { key: 'E', name: '시간 도약', type: 'blink', range: 450, cd: [16, 15, 14, 13, 12], mana: [60, 60, 60, 60, 60], desc: '시간을 건너뛰어 짧은 거리를 순간이동합니다.' },
        { key: 'R', name: '시간 정지장', type: 'zone', range: 900, radius: 480, dur: 3, cd: [110, 95, 80], mana: [100, 100, 100], dps: [80, 120, 160], ap: 0.3, magic: true, slow: [0.6, 0.7], enemy: true, desc: '시간이 거의 멈춘 영역을 만들어 적을 크게 둔화시키고 지속 피해를 줍니다.' },
      ],
    },
    miro: {
      name: '미로', title: '덫 사냥꾼', role: '원거리 딜러', color: '#c9a66b', glyph: '🪤',
      ranged: true, range: 575, projSpeed: 2000, base: { hp: 565, mp: 320, ad: 60, armor: 26, mr: 30, as: 0.65, ms: 330, hpg: 92, mpg: 40, adg: 3.0, armorg: 4.2, mrg: 1.3, asg: 0.03 },
      passive: { name: '사냥꾼의 눈', desc: '세 번째 기본 공격마다 추가 물리 피해(15 + 레벨×8)를 줍니다.', type: 'nthHit', n: 3, base: 15, perLvl: 8 },
      abilities: [
        { key: 'Q', name: '갈고리 화살', type: 'skillshot', range: 950, speed: 2000, width: 60, cd: [8, 7.5, 7, 6.5, 6], mana: [45, 50, 55, 60, 65], dmg: [50, 85, 120, 155, 190], ad: 1.0, slow: [0.35, 1.5], desc: '화살을 쏘아 처음 맞은 적에게 피해를 주고 둔화시킵니다.' },
        { key: 'W', name: '강철 덫', type: 'trap', range: 700, radius: 90, cd: [12, 11, 10, 9, 8], mana: [40, 40, 40, 40, 40], dmg: [50, 85, 120, 155, 190], bad: 0.5, root: [1.25, 1.25, 1.25, 1.25, 1.25], maxTraps: 3, desc: '밟은 적을 속박하는 덫을 설치합니다(최대 3개).' },
        { key: 'E', name: '후퇴 사격', type: 'dash', range: 400, speed: 1500, backward: true, cd: [14, 13, 12, 11, 10], mana: [50, 50, 50, 50, 50], dmg: [50, 80, 110, 140, 170], bad: 0.5, slow: [0.4, 1.5], blastAtStart: 220, desc: '전방에 사격하며 뒤로 물러납니다. 맞은 적은 둔화됩니다.' },
        { key: 'R', name: '화살비', type: 'barrage', range: 2200, radius: 480, shells: 10, shellR: 150, dur: 2.5, cd: [100, 85, 70], mana: [100, 100, 100], dmg: [70, 105, 140], ad: 0.35, desc: '먼 지역에 2.5초 동안 화살 10발을 퍼붓습니다.' },
      ],
    },
    lumen: {
      name: '루멘', title: '등불지기', role: '서포터', color: '#ffe082', glyph: '🏮',
      ranged: true, range: 525, projSpeed: 1500, base: { hp: 585, mp: 400, ad: 50, armor: 28, mr: 30, as: 0.62, ms: 335, hpg: 96, mpg: 52, adg: 2.7, armorg: 4.4, mrg: 1.5, asg: 0.015 },
      passive: { name: '등불의 가호', desc: '스킬을 사용하면 주변 아군의 이동 속도가 2초간 15% 증가합니다.', type: 'castHaste' },
      abilities: [
        { key: 'Q', name: '등불 연쇄', type: 'chain', target: 'enemy', range: 650, bounces: 3, bounceRange: 450, falloff: 0.85, cd: [9, 8.5, 8, 7.5, 7], mana: [55, 60, 65, 70, 75], dmg: [60, 95, 130, 165, 200], ap: 0.55, magic: true, slow: [0.3, 1], desc: '등불의 빛이 대상과 주변 적 최대 3명에게 튕기며 둔화시킵니다.' },
        { key: 'W', name: '빛의 장막', type: 'targeted', target: 'ally', range: 750, selfOk: true, cd: [13, 12, 11, 10, 9], mana: [60, 60, 60, 60, 60], shield: [70, 105, 140, 175, 210], ap: 0.55, dur: 2.5, msBuff: 0.25, desc: '아군에게 보호막과 이동 속도를 부여합니다.' },
        { key: 'E', name: '등불 밭', type: 'zone', range: 700, radius: 320, dur: 3, cd: [16, 15, 14, 13, 12], mana: [70, 70, 70, 70, 70], healPs: [25, 35, 45, 55, 65], ap: 0.1, slow: [0.25, 0.5], desc: '빛의 영역을 만들어 아군을 치유하고 적을 둔화시킵니다.' },
        { key: 'R', name: '천 개의 등불', type: 'aoe_ground', range: 850, radius: 480, delay: 0.7, cd: [120, 105, 90], mana: [100, 100, 100], dmg: [150, 225, 300], ap: 0.6, magic: true, root: [1.25, 1.5, 1.75], desc: '하늘에서 등불이 쏟아져 지정 지역의 모든 적을 속박합니다.' },
      ],
    },
    dor: {
      name: '도르', title: '용광로 대장장이', role: '탱커', color: '#bf6b3a', glyph: '🔨',
      ranged: false, range: 165, base: { hp: 690, mp: 320, ad: 63, armor: 39, mr: 32, as: 0.62, ms: 335, hpg: 110, mpg: 44, adg: 3.4, armorg: 4.6, mrg: 2, asg: 0.02 },
      passive: { name: '단련된 몸', desc: '전투에서 벗어난 지 6초가 지나면 최대 체력 8%의 보호막을 얻습니다.', type: 'oocShield', pct: 0.08 },
      abilities: [
        { key: 'Q', name: '망치 투척', type: 'skillshot', range: 850, speed: 1500, width: 90, cd: [10, 9.5, 9, 8.5, 8], mana: [50, 55, 60, 65, 70], dmg: [70, 110, 150, 190, 230], ap: 0.5, magic: true, stun: 0.8, desc: '망치를 던져 처음 맞은 적을 기절시킵니다.' },
        { key: 'W', name: '모루 울림', type: 'aoe_self', radius: 350, cd: [14, 13, 12, 11, 10], mana: [60, 60, 60, 60, 60], dmg: [40, 65, 90, 115, 140], ap: 0.3, magic: true, taunt: [1.0, 1.1, 1.2, 1.3, 1.4], selfShield: [60, 90, 120, 150, 180], desc: '모루를 내리쳐 주변 적이 자신을 공격하게 만들고 보호막을 얻습니다.' },
        { key: 'E', name: '용광로 돌진', type: 'dash', range: 520, speed: 1400, stopOnHero: true, cd: [13, 12, 11, 10, 9], mana: [50, 50, 50, 50, 50], dmg: [60, 90, 120, 150, 180], ap: 0.5, magic: true, knockup: 0.6, desc: '돌진해 처음 부딪힌 적 영웅을 띄워 올립니다.' },
        { key: 'R', name: '용암 분출', type: 'zone', range: 650, radius: 450, dur: 3.5, cd: [110, 95, 80], mana: [100, 100, 100], dps: [80, 120, 160], ap: 0.3, magic: true, slow: [0.45, 0.55], enemy: true, desc: '땅에서 용암을 분출시켜 넓은 지역에 지속 피해를 주고 크게 둔화시킵니다.' },
      ],
    },
    zell: {
      name: '젤', title: '칼춤꾼', role: '전사', color: '#ef5350', glyph: '💃',
      ranged: false, range: 175, base: { hp: 640, mp: 280, ad: 68, armor: 34, mr: 32, as: 0.68, ms: 345, hpg: 102, mpg: 38, adg: 3.8, armorg: 4.3, mrg: 2, asg: 0.03 },
      passive: { name: '칼날 리듬', desc: '기본 공격 시 4초간 공격 속도가 6% 증가합니다(최대 5중첩).', type: 'asStack', pct: 0.06, max: 5 },
      abilities: [
        { key: 'Q', name: '회전 베기', type: 'cone', range: 350, angle: 2.4, cd: [6, 5.5, 5, 4.5, 4], mana: [30, 30, 30, 30, 30], dmg: [60, 95, 130, 165, 200], bad: 0.9, desc: '넓게 회전하며 전방의 적들을 벱니다.' },
        { key: 'W', name: '스텝', type: 'dash', range: 380, speed: 1600, passHit: true, resetAA: true, cd: [10, 9, 8, 7, 6], mana: [40, 40, 40, 40, 40], dmg: [40, 65, 90, 115, 140], bad: 0.5, desc: '경쾌하게 미끄러지며 경로의 적을 베고 기본 공격을 초기화합니다.' },
        { key: 'E', name: '광란의 춤', type: 'buff_self', cd: [16, 15, 14, 13, 12], mana: [50, 50, 50, 50, 50], dur: 4, as: [0.3, 0.38, 0.46, 0.54, 0.62], lifesteal: [0.1, 0.12, 0.14, 0.16, 0.18], desc: '춤을 추듯 공격 속도와 생명력 흡수가 증가합니다.' },
        { key: 'R', name: '천 개의 칼날', type: 'volley', range: 650, speed: 1600, width: 60, count: 16, spread: 1.6, dur: 1.2, cd: [100, 85, 70], mana: [100, 100, 100], dmg: [40, 60, 80], bad: 0.3, desc: '1.2초 동안 전방 넓은 부채꼴로 칼날 16개를 흩뿌립니다.' },
      ],
    },
    osa: {
      name: '오사', title: '별자리 술사', role: '메이지', color: '#7986cb', glyph: '🌌',
      ranged: true, range: 550, projSpeed: 1600, base: { hp: 540, mp: 430, ad: 51, armor: 21, mr: 30, as: 0.63, ms: 330, hpg: 88, mpg: 54, adg: 2.9, armorg: 4, mrg: 1.3, asg: 0.015 },
      passive: { name: '별의 인도', desc: '스킬로 적을 처치하면 최대 마나의 5%를 회복합니다. 스킬 가속 +10.', type: 'manaOnKill', haste: 10 },
      abilities: [
        { key: 'Q', name: '별자리 연결', type: 'chain', target: 'enemy', range: 650, bounces: 4, bounceRange: 500, falloff: 0.9, cd: [7, 6.5, 6, 5.5, 5], mana: [55, 60, 65, 70, 75], dmg: [65, 100, 135, 170, 205], ap: 0.6, magic: true, desc: '별빛이 대상과 주변 적 최대 4명을 잇듯 튕기며 피해를 줍니다.' },
        { key: 'W', name: '중력장', type: 'aoe_ground', range: 850, radius: 280, delay: 0.75, cd: [12, 11.5, 11, 10.5, 10], mana: [70, 75, 80, 85, 90], dmg: [80, 125, 170, 215, 260], ap: 0.7, magic: true, pullCenter: true, slow: [0.4, 1.5], desc: '잠시 후 중력장이 적을 중심으로 끌어당기고 둔화시킵니다.' },
        { key: 'E', name: '별 바꾸기', type: 'swap', range: 650, cd: [20, 18, 16, 14, 12], mana: [70, 70, 70, 70, 70], dmg: [50, 80, 110, 140, 170], ap: 0.4, magic: true, slow: [0.4, 1.5], desc: '대상 영웅과 위치를 맞바꿉니다. 적이면 피해를 주고 둔화시킵니다.' },
        { key: 'R', name: '유성우', type: 'barrage', range: 2500, radius: 550, shells: 12, shellR: 160, dur: 3, cd: [110, 95, 80], mana: [100, 100, 100], dmg: [80, 120, 160], ap: 0.3, magic: true, desc: '3초 동안 넓은 지역에 유성 12개를 떨어뜨립니다.' },
      ],
    },
    ur: {
      name: '우르', title: '서리늑대', role: '정글러', color: '#90a4ae', glyph: '🐺',
      ranged: false, range: 160, base: { hp: 630, mp: 290, ad: 66, armor: 34, mr: 32, as: 0.66, ms: 350, hpg: 102, mpg: 38, adg: 3.6, armorg: 4.3, mrg: 1.9, asg: 0.028 },
      passive: { name: '무리의 사냥꾼', desc: '몬스터에게 30% 추가 피해를 주고, 몬스터 처치 시 체력 40을 회복합니다.', type: 'monsterBonus' },
      abilities: [
        { key: 'Q', name: '서리 이빨', type: 'targeted', target: 'enemy', range: 600, dashTo: true, cd: [9, 8.5, 8, 7.5, 7], mana: [40, 45, 50, 55, 60], dmg: [70, 105, 140, 175, 210], bad: 0.8, slow: [0.4, 1.5], desc: '대상에게 달려들어 물고 둔화시킵니다.' },
        { key: 'W', name: '울부짖음', type: 'aoe_self', radius: 400, cd: [13, 12, 11, 10, 9], mana: [50, 50, 50, 50, 50], dmg: [50, 80, 110, 140, 170], bad: 0.5, slow: [0.35, 1.5], desc: '울부짖어 주변 적에게 피해를 주고 둔화시킵니다.' },
        { key: 'E', name: '눈보라 질주', type: 'buff_self', cd: [16, 15, 14, 13, 12], mana: [50, 50, 50, 50, 50], dur: 3, stealth: true, ms: [0.3, 0.35, 0.4, 0.45, 0.5], desc: '눈보라에 몸을 숨겨 은신하고 이동 속도가 증가합니다.' },
        { key: 'R', name: '혹한의 사냥', type: 'targeted', target: 'enemy', heroOnly: true, range: 700, dashTo: true, land: 300, cd: [100, 85, 70], mana: [100, 100, 100], dmg: [150, 250, 350], bad: 0.9, stun: 1.0, desc: '적 영웅에게 도약해 주변 적을 기절시킵니다.' },
      ],
    },
  };
  // balance pass from bulk bot sims: [hp mult, ad mult]
  const TUNE = { teo: [1.1, 1.08], vesh: [1.08, 1.08], grim: [1.06, 1.05], hael: [1.09, 1.08], thorne: [1.05, 1.05], miro: [1.06, 1.07], zell: [1.07, 1.05], osa: [1.05, 1.04], lumen: [1.1, 1.07], dor: [0.95, 0.96], mira: [0.96, 0.97], tork: [0.96, 0.97], baku: [0.97, 0.97] };
  for (const id in TUNE) { const b = D.HEROES[id].base, [hm, am] = TUNE[id]; b.hp = Math.round(b.hp * hm); b.hpg = +(b.hpg * hm).toFixed(1); b.ad = Math.round(b.ad * am); b.adg = +(b.adg * am).toFixed(2); }
  D.HERO_IDS = Object.keys(D.HEROES);

  // ---------------- SUMMONER SPELLS ----------------
  D.SPELLS = {
    blink: { name: '점멸', cd: 300, desc: '짧은 거리를 순간이동합니다.', range: 420 },
    heal: { name: '회복', cd: 240, desc: '자신과 가장 가까운 아군을 회복시키고 이동 속도를 높입니다.' },
    burn: { name: '점화', cd: 180, desc: '적 영웅을 불태워 지속 고정 피해를 주고 치유를 감소시킵니다.', range: 600 },
    haste: { name: '질주', cd: 210, desc: '10초간 이동 속도가 크게 증가합니다.' },
    barrier: { name: '방벽', cd: 180, desc: '2초간 큰 보호막을 얻습니다.' },
    smite: { name: '강타', cd: 15, charges: 2, rechargeTime: 45, desc: '몬스터나 미니언에게 큰 고정 피해를 줍니다(정글용).', range: 500 },
    teleport: { name: '순간이동', cd: 300, desc: '4초 정신 집중 후 아군 포탑/미니언 위치로 이동합니다.' },
    cleanse: { name: '정화', cd: 210, desc: '모든 이동 불가 효과를 제거합니다.' },
  };

  // ---------------- ITEMS ----------------
  // stats: ad, ap, hp, mp, armor, mr, as (fraction), ms (flat), crit, lifesteal, haste, mpen (flat magic pen), apen (lethality-ish flat armor pen), hp5, mp5
  D.ITEMS = {
    potion: { name: '체력 물약', cost: 50, consumable: true, stack: 5, desc: '15초에 걸쳐 체력 150 회복', icon: '🧪', cat: '소모품' },
    ward: { name: '감시 와드', cost: 75, consumable: true, stack: 3, desc: '사용 시 2분간 시야를 밝히는 와드 설치(키: 4)', icon: '👁', cat: '소모품' },
    starter_blade: { name: '견습생의 검', cost: 450, stats: { ad: 8, hp: 80 }, lifesteal: 0.03, icon: '🔪', cat: '시작' },
    starter_ring: { name: '견습생의 반지', cost: 400, stats: { ap: 15, hp: 70, mp5: 1.2 }, icon: '💍', cat: '시작' },
    starter_shield: { name: '견습생의 방패', cost: 450, stats: { hp: 100, hp5: 1.5 }, icon: '🛡', cat: '시작' },
    hunter_charm: { name: '사냥꾼의 부적', cost: 450, stats: { hp5: 1 }, smiteBonus: true, icon: '🐾', cat: '시작', desc: '몬스터에게 25% 추가 피해, 몬스터 처치 시 골드 +20%' },
    long_blade: { name: '장검', cost: 350, stats: { ad: 10 }, icon: '🗡', cat: '기본' },
    pickaxe: { name: '곡괭이', cost: 875, stats: { ad: 25 }, icon: '⛏', cat: '기본' },
    amp_gem: { name: '증폭 보석', cost: 435, stats: { ap: 20 }, icon: '🔷', cat: '기본' },
    big_rod: { name: '거대한 지팡이', cost: 1250, stats: { ap: 60 }, icon: '🪄', cat: '기본' },
    cloth: { name: '천 갑옷', cost: 300, stats: { armor: 15 }, icon: '🥋', cat: '기본' },
    chain: { name: '사슬 갑옷', cost: 800, stats: { armor: 40 }, icon: '⛓', cat: '기본' },
    cloak: { name: '마법 망토', cost: 450, stats: { mr: 25 }, icon: '🧣', cat: '기본' },
    ruby: { name: '루비 수정', cost: 400, stats: { hp: 150 }, icon: '❤', cat: '기본' },
    belt: { name: '거인의 허리띠', cost: 900, stats: { hp: 350 }, icon: '🎗', cat: '기본' },
    sapphire: { name: '사파이어 결정', cost: 350, stats: { mp: 250 }, icon: '💎', cat: '기본' },
    dagger: { name: '단검', cost: 300, stats: { as: 0.12 }, icon: '🔪', cat: '기본' },
    cloak_agi: { name: '민첩의 망토', cost: 600, stats: { crit: 0.15 }, icon: '🪶', cat: '기본' },
    boots: { name: '장화', cost: 300, stats: { ms: 25 }, boots: 1, icon: '👢', cat: '신발' },
    // boots T2
    boots_swift: { name: '신속의 장화', cost: 900, from: ['boots'], stats: { ms: 60 }, boots: 2, icon: '👟', cat: '신발' },
    boots_steel: { name: '강철 장화', cost: 1100, from: ['boots', 'cloth'], stats: { ms: 45, armor: 20 }, boots: 2, icon: '🥾', cat: '신발' },
    boots_mage: { name: '마법사의 장화', cost: 1100, from: ['boots'], stats: { ms: 45, mpen: 18 }, boots: 2, icon: '🪄', cat: '신발' },
    boots_berserk: { name: '광전사의 장화', cost: 1100, from: ['boots', 'dagger'], stats: { ms: 45, as: 0.35 }, boots: 2, icon: '⚡', cat: '신발' },
    boots_wise: { name: '지혜의 장화', cost: 950, from: ['boots', 'cloak'], stats: { ms: 45, mr: 25, haste: 10 }, boots: 2, icon: '📘', cat: '신발' },
    // completed
    blood_blade: { name: '혈검', cost: 3400, from: ['pickaxe', 'long_blade', 'long_blade'], stats: { ad: 70 }, lifesteal: 0.15, icon: '🩸', cat: '공격' },
    storm_bow: { name: '폭풍의 활', cost: 3000, from: ['dagger', 'cloak_agi', 'pickaxe'], stats: { ad: 40, as: 0.3, crit: 0.25 }, icon: '🌩', cat: '공격' },
    reaper: { name: '사신의 대검', cost: 3300, from: ['pickaxe', 'cloak_agi', 'long_blade'], stats: { ad: 65, crit: 0.25 }, critBonus: 0.35, icon: '⚔', cat: '공격' },
    rapid_bow: { name: '쾌속 연궁', cost: 2700, from: ['dagger', 'dagger', 'cloak_agi'], stats: { as: 0.45, crit: 0.25, ms: 20 }, icon: '🎯', cat: '공격' },
    shadow_edge: { name: '그림자 비수', cost: 2900, from: ['pickaxe', 'long_blade'], stats: { ad: 55, haste: 15, apen: 18 }, icon: '🌑', cat: '공격' },
    war_axe: { name: '전쟁 도끼', cost: 3300, from: ['pickaxe', 'ruby', 'dagger'], stats: { ad: 40, hp: 400, as: 0.25, haste: 20 }, icon: '🪓', cat: '공격' },
    arch_crown: { name: '대마법사의 관', cost: 3600, from: ['big_rod', 'big_rod'], stats: { ap: 130 }, apMult: 0.3, icon: '👑', cat: '마법' },
    void_staff: { name: '공허의 지팡이', cost: 3000, from: ['big_rod', 'amp_gem'], stats: { ap: 80, mpen: 30 }, icon: '🔮', cat: '마법' },
    mana_tome: { name: '무한의 마도서', cost: 2900, from: ['sapphire', 'big_rod'], stats: { ap: 70, mp: 500, haste: 20 }, icon: '📖', cat: '마법' },
    hourglass: { name: '시간의 모래시계', cost: 3000, from: ['amp_gem', 'chain', 'amp_gem'], stats: { ap: 80, armor: 45, haste: 10 }, icon: '⏳', cat: '마법' },
    frost_orb: { name: '서리 보주', cost: 2800, from: ['ruby', 'amp_gem', 'amp_gem'], stats: { ap: 70, hp: 300 }, spellSlow: true, icon: '❄', cat: '마법', desc: '스킬 피해 시 적을 1초간 20% 둔화' },
    titan_heart: { name: '거인의 심장', cost: 3000, from: ['belt', 'belt', 'ruby'], stats: { hp: 850, hp5: 3 }, icon: '💗', cat: '방어' },
    thorn_mail: { name: '가시 갑옷', cost: 2700, from: ['chain', 'ruby', 'cloth'], stats: { armor: 70, hp: 350 }, thorns: 0.25, icon: '🌵', cat: '방어', desc: '기본 공격을 받으면 피해의 25%를 반사' },
    warden_cloak: { name: '수호자의 망토', cost: 2800, from: ['cloak', 'belt', 'cloak'], stats: { mr: 65, hp: 400 }, icon: '🧥', cat: '방어' },
    spirit_plate: { name: '정령의 갑주', cost: 2900, from: ['chain', 'cloak', 'ruby'], stats: { armor: 40, mr: 40, hp: 350, haste: 10 }, icon: '🛡', cat: '방어' },
    guardian_relic: { name: '수호의 성물', cost: 2400, from: ['ruby', 'sapphire', 'cloth'], stats: { hp: 250, mp: 250, armor: 25, haste: 20 }, healShieldPower: 0.15, icon: '🔔', cat: '지원', desc: '치유/보호막 효과 +15%' },
  };
  Object.assign(D.ITEMS, {
    rot_blade: { name: '부패의 칼날', cost: 2900, from: ['long_blade', 'dagger', 'long_blade'], stats: { ad: 40, as: 0.25 }, grievous: true, icon: '🦠', cat: '공격', desc: '피해를 준 적 영웅의 회복 효과 -40% (3초)' },
    rot_orb: { name: '저주의 수정', cost: 2700, from: ['amp_gem', 'ruby', 'amp_gem'], stats: { ap: 60, hp: 200, haste: 10 }, grievous: true, icon: '🧿', cat: '마법', desc: '피해를 준 적 영웅의 회복 효과 -40% (3초)' },
    swift_blade: { name: '질풍검', cost: 2800, from: ['dagger', 'cloak_agi'], stats: { as: 0.35, crit: 0.25, ms: 25 }, icon: '🌪', cat: '공격' },
    storm_staff: { name: '폭풍의 지팡이', cost: 2900, from: ['big_rod', 'amp_gem'], stats: { ap: 85, ms: 20, haste: 10 }, icon: '🌩', cat: '마법' },
    life_bloom: { name: '생명의 꽃', cost: 2800, from: ['ruby', 'cloak', 'ruby'], stats: { hp: 400, mr: 50, haste: 10 }, healAmp: 0.25, icon: '🌸', cat: '방어', desc: '받는 회복/보호막 효과 +25%' },
    ember_plate: { name: '잿불 갑주', cost: 2700, from: ['chain', 'ruby', 'ruby'], stats: { hp: 450, armor: 40 }, burnAura: true, icon: '🔥', cat: '방어', desc: '주변 적에게 매초 15 + 최대 체력 1% 마법 피해' },
    stasis_watch: { name: '정지의 시계', cost: 3000, from: ['big_rod', 'chain'], stats: { ap: 75, armor: 40 }, active: 'stasis', cd: 120, icon: '⌛', cat: '마법', desc: '사용(1~6 키): 2.5초 동안 무적 상태가 되지만 행동할 수 없음. 재사용 120초' },
    free_scarf: { name: '해방의 스카프', cost: 3000, from: ['long_blade', 'cloak', 'long_blade'], stats: { ad: 45, mr: 35 }, active: 'cleanse', cd: 90, icon: '🧣', cat: '공격', desc: '사용(1~6 키): 모든 군중 제어 해제. 재사용 90초' },
  });
  D.SHOP_ORDER = Object.keys(D.ITEMS);

  // ---------------- XP / gold ----------------
  D.XP_TABLE = [0]; { let t = 0; for (let l = 1; l < 18; l++) { t += 180 + l * 100; D.XP_TABLE.push(t); } }
  D.levelFromXp = (xp) => { let l = 1; while (l < 18 && xp >= D.XP_TABLE[l]) l++; return l; };

  D.MINIONS = {
    melee: { hp: 480, ad: 12, armor: 0, mr: 0, as: 1.25, range: 110, ms: 325, r: 30, gold: 21, xp: 60, hpg: 22, adg: 1 },
    caster: { hp: 300, ad: 24, armor: 0, mr: 0, as: 0.67, range: 550, ms: 325, r: 26, gold: 14, xp: 30, ranged: true, hpg: 10, adg: 1.5 },
    siege: { hp: 920, ad: 41, armor: 30, mr: 0, as: 1, range: 300, ms: 325, r: 40, gold: 60, xp: 93, ranged: true, hpg: 50, adg: 3, towerMult: 2 },
    super: { hp: 1600, ad: 190, armor: 30, mr: -30, as: 0.85, range: 170, ms: 325, r: 46, gold: 60, xp: 97, hpg: 100, adg: 5 },
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = D; else root.GD = D;
})(this);
