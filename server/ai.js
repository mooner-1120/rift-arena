// Bot AI for heroes
const D = require('../shared/data');
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

const BUILDS = D.REC_BUILDS;
const JUNGLE_ROUTE = { 0: ['b_red', 'b_mites', 'b_ravens', 'b_wolves', 'b_blue', 'b_gromp'], 1: ['r_red', 'r_mites', 'r_ravens', 'r_wolves', 'r_blue', 'r_gromp'] };

function ownedIds(h) { return h.items.filter(Boolean).map(i => i.id); }
function isBuiltInto(comp, item) { const it = D.ITEMS[item]; if (!it.from) return false; return it.from.includes(comp) || it.from.some(c => isBuiltInto(comp, c)); }
// leaf/mid components still missing for target (respecting owned counts)
function missing(owned, id) {
  const pool = owned.slice(); const out = [];
  const walk = (c, top) => {
    const i = pool.indexOf(c); if (i >= 0 && !top) { pool.splice(i, 1); return; }
    const it = D.ITEMS[c]; if (!top) out.push(c);
    if (it.from) for (const x of it.from) walk(x, false);
  };
  walk(id, true); return out;
}
function shopping(g, h) {
  if (!g.inShop(h)) return;
  const role = D.HEROES[h.heroId].role; let list = h.aiState.build;
  if (!list) {
    list = (h.lane === 'jungle' ? BUILDS['정글러'] : (BUILDS[role] || BUILDS['전사'])).slice();
    // vary core order / swap a late item per hero so builds differ
    const ALT = { '메이지': ['frost_orb', 'hourglass', 'void_staff', 'mana_tome', 'storm_staff', 'rot_orb', 'stasis_watch'], '원거리 딜러': ['reaper', 'blood_blade', 'rapid_bow', 'warden_cloak', 'swift_blade', 'rot_blade'], '탱커': ['spirit_plate', 'warden_cloak', 'thorn_mail', 'guardian_relic', 'ember_plate', 'life_bloom'], '서포터': ['hourglass', 'spirit_plate', 'titan_heart', 'warden_cloak', 'life_bloom'], '전사': ['titan_heart', 'thorn_mail', 'blood_blade', 'warden_cloak', 'ember_plate', 'rot_blade', 'free_scarf'], '암살자': ['reaper', 'war_axe', 'warden_cloak', 'blood_blade', 'rot_blade', 'free_scarf'] }[role];
    if (ALT) { const core = list.slice(0, 4), late = list.slice(4); late.sort(() => Math.random() - 0.5); const alts = ALT.filter(x => D.ITEMS[x] && !list.includes(x)).sort(() => Math.random() - 0.5); for (let i = 0; i < 2 && alts.length; i++) late[late.length - 1 - i] = alts.shift(); list = core.concat(late); }
    h.aiState.build = list;
  }
  const starter = list[0];
  // starter only as first purchase
  if (!ownedIds(h).length && h.gold >= D.ITEMS[starter].cost && g.time < 120) g.buy(h, starter);
  list = list.slice(1);
  const freeSlot = (next) => {
    if (h.items.some(x => !x)) return true;
    // sell junk: anything not in build list and not a component of next
    const order = ['consumable', 'starter', 'comp'];
    for (const kind of order) {
      const idx = h.items.findIndex(x => x && !list.includes(x.id) && !(next && isBuiltInto(x.id, next)) &&
        (kind === 'consumable' ? D.ITEMS[x.id].consumable : kind === 'starter' ? D.ITEMS[x.id].cat === '시작' : true));
      if (idx >= 0) { g.sell(h, idx); return true; }
    }
    return false;
  };
  for (let guard = 0; guard < 10; guard++) {
    const owned = ownedIds(h);
    const next = list.find(id => !owned.includes(id) && !owned.some(o => isBuiltInto(id, o)));
    h.aiState.buildDone = !next;
    if (!next) break;
    const before = h.gold; const beforeItems = JSON.stringify(h.items);
    const { cost, used } = g.buyCost(h, next);
    if (cost <= h.gold) { if (used.length || freeSlot(next)) g.buy(h, next); }
    else {
      const miss = missing(owned, next).filter(c => D.ITEMS[c].cost <= h.gold).sort((a, b) => g.buyCost(h, b).cost - g.buyCost(h, a).cost);
      const c = miss.find(c => g.buyCost(h, c).cost <= h.gold);
      if (c) { if (g.buyCost(h, c).used.length || freeSlot(next)) g.buy(h, c); } else break;
    }
    if (h.gold === before && JSON.stringify(h.items) === beforeItems) break;
  }
  // potions early
  if (h.level < 9 && h.gold >= 50 && h.items.some(x => !x)) { const p = h.items.find(i => i && i.id === 'potion'); if (!p || p.n < 2) g.buy(h, 'potion'); }
}

function levelUp(g, h) {
  const order = D.HEROES[h.heroId].role === '서포터' ? [0, 2, 1] : [0, 1, 2];
  for (let guard = 0; guard < 4 && h.points > 0; guard++) {
    const before = h.points;
    g.levelUp(h, 3);
    if (h.points === before) {
      // first level each basic once, then by order
      const zero = [0, 1, 2].find(s => h.ranks[s] === 0 && h.level >= 1);
      if (zero !== undefined && h.level <= 3) g.levelUp(h, zero);
      else for (const s of order) { g.levelUp(h, s); if (h.points < before) break; }
    }
    if (h.points === before) break;
  }
}

function enemyTowerNear(g, h, x, y, pad = 0) {
  for (const u of g.units.values()) if (u.kind === 'tower' && !u.dead && u.team !== h.team && Math.hypot(u.x - x, u.y - y) < u.range + pad + h.r) return u;
  return null;
}
function towerSafe(g, h, tower) {
  // safe if tower currently targeting a minion and >=2 allied minions in range
  if (!tower) return true;
  const grouped = g.heroes.filter(a => a.team === h.team && !a.dead && dist(a, tower) < tower.range + 400).length;
  const defenders = g.heroes.filter(e => e.team !== h.team && !e.dead && dist(e, tower) < tower.range + 600).length;
  if (grouped >= 3 && defenders < grouped && h.hp > h.maxHp * 0.5) { const t = g.units.get(tower.target); if (!t || t.id !== h.id || h.hp > h.maxHp * 0.7) return true; }
  const mins = [...g.units.values()].filter(u => u.kind === 'minion' && u.team === h.team && !u.dead && dist(u, tower) < tower.range);
  const t = g.units.get(tower.target);
  return mins.length >= 2 && (!t || t.kind === 'minion');
}

function laneFront(g, h, lane) {
  const path = h.team === 0 ? D.LANES[lane] : D.LANES[lane].slice().reverse();
  // farthest progressed allied minion in this lane
  let best = null, bp = -1;
  for (const u of g.units.values()) if (u.kind === 'minion' && u.team === h.team && u.lane === lane && !u.dead) { const p = progress(path, u); if (p > bp) { bp = p; best = u; } }
  // first alive own tower
  const towers = [...g.units.values()].filter(u => u.kind === 'tower' && u.team === h.team && u.lane === lane && !u.dead).sort((a, b) => a.tier - b.tier);
  const tw = towers[0];
  if (best) return { x: best.x, y: best.y, p: bp, path };
  if (tw) { const p = progress(path, tw); return { ...D.pointAt(path, Math.max(0, p - 300)), p: p - 300, path }; }
  return { x: D.BASE[h.team].x, y: D.BASE[h.team].y, p: 0, path };
}
function progress(path, u) {
  // approximate distance along path of nearest point
  let acc = 0, best = 0, bd = 1e9;
  for (let i = 1; i < path.length; i++) {
    const ax = path[i - 1][0], ay = path[i - 1][1], bx = path[i][0], by = path[i][1]; const dx = bx - ax, dy = by - ay; const L = Math.hypot(dx, dy);
    let t = ((u.x - ax) * dx + (u.y - ay) * dy) / (L * L); t = Math.max(0, Math.min(1, t));
    const d = Math.hypot(u.x - (ax + dx * t), u.y - (ay + dy * t)); if (d < bd) { bd = d; best = acc + t * L; }
    acc += L;
  }
  return best;
}

function moveTo(g, h, x, y) {
  const s = h.aiState;
  if (s.mx !== undefined && Math.hypot(s.mx - x, s.my - y) < 80 && h.path.length && g.time - s.mt < 1.5) return;
  s.mx = x; s.my = y; s.mt = g.time;
  g.order(h, { t: 'move', x, y });
}

function predict(t, s, delay) {
  const v = s.vel && s.vel[t.id];
  if (!v) return { x: t.x, y: t.y };
  return { x: t.x + v.vx * delay * 0.8, y: t.y + v.vy * delay * 0.8 };
}

function tryCombo(g, h, t, s) {
  const H = D.HEROES[h.heroId];
  const d = dist(h, t);
  // summoners
  h.spells.forEach((sp, i) => {
    if (h.spellCd[i] > 0) return;
    if (sp === 'burn' && t.kind === 'hero' && d < 550 && t.hp < t.maxHp * 0.35) g.castSpell(h, i, t.x, t.y, t.id);
    if (sp === 'barrier' && h.hp < h.maxHp * 0.25) g.castSpell(h, i, h.x, h.y);
    if (sp === 'heal' && h.hp < h.maxHp * 0.25) g.castSpell(h, i, h.x, h.y);
    if (sp === 'haste' && t.kind === 'hero' && d > 400 && d < 900 && t.hp < t.maxHp * 0.3) g.castSpell(h, i, h.x, h.y);
    if (sp === 'cleanse' && (h.stunT > 0.5 || h.rootT > 0.5)) g.castSpell(h, i, h.x, h.y);
  });
  for (let slot = 3; slot >= 0; slot--) {
    const ab = H.abilities[slot]; if (!h.ranks[slot] || h.cds[slot] > 0) continue;
    if (H.base.mp && h.mp < ab.mana[h.ranks[slot] - 1]) continue;
    if (slot === 3 && t.kind !== 'hero') continue;
    if (slot === 3 && ab.type !== 'buff_self' && ab.type !== 'global_heal' && t.hp > t.maxHp * 0.7 && h.ranks[3] && Math.random() < 0.6) continue;
    let ok = false, x = t.x, y = t.y;
    switch (ab.type) {
      case 'skillshot': { const r = Math.min(ab.range, slot === 3 ? 2500 : ab.range); if (d < r * 0.92) { const p = predict(t, s, d / ab.speed); x = p.x; y = p.y; ok = true; } break; }
      case 'aoe_ground': case 'zone': case 'barrage': case 'trap': if (d < (ab.range || 600)) { const p = predict(t, s, ab.delay || 0.3); x = p.x; y = p.y; ok = true; } break;
      case 'aoe_self': ok = d < ab.radius * 0.9; break;
      case 'cone': ok = d < ab.range * 0.9; break;
      case 'dash': if (ab.backward) ok = d < 300 && h.hp < h.maxHp * 0.6; else ok = d < ab.range && d > 200; break;
      case 'blink': ok = false; break;
      case 'chain': case 'fling': ok = d < ab.range + 40; break;
      case 'swap': ok = t.kind === 'hero' && d < ab.range && t.hp < t.maxHp * 0.5 && h.hp > h.maxHp * 0.5; break;
      case 'volley': ok = d < ab.range * 0.8; if (ok) { const p = predict(t, s, 0.3); x = p.x; y = p.y; } break;
      case 'targeted': if (ab.target === 'ally') { const ally = g.heroes.filter(a => a.team === h.team && !a.dead && dist(a, h) < ab.range).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0]; if (ally && ally.hp < ally.maxHp * 0.7) { g.cast(h, slot, ally.x, ally.y, ally.id); } continue; } ok = d < ab.range + 50; break;
      case 'buff_self': ok = d < (ab.stealth ? 700 : 500) && !(ab.stealth && t.kind !== 'hero'); break;
      case 'global_heal': ok = g.heroes.some(a => a.team === h.team && !a.dead && a.hp < a.maxHp * 0.35); break;
    }
    if (ok) { g.cast(h, slot, x, y, t.id); }
  }
}

function supportHeal(g, h) {
  const H = D.HEROES[h.heroId];
  H.abilities.forEach((ab, slot) => {
    if (ab.type === 'targeted' && ab.target === 'ally' && h.ranks[slot] && h.cds[slot] <= 0 && h.mp >= ab.mana[h.ranks[slot] - 1]) {
      if (ab.dashTo) { const ally = g.heroes.find(a => a.team === h.team && a !== h && !a.dead && dist(a, h) < ab.range && a.hp < a.maxHp * 0.5 && a.lastHeroCombat > g.time - 2); if (ally) g.cast(h, slot, ally.x, ally.y, ally.id); return; }
      const ally = g.heroes.filter(a => a.team === h.team && !a.dead && dist(a, h) < ab.range).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
      if (ally && ally.hp < ally.maxHp * 0.6 && ally.lastCombat > g.time - 3) g.cast(h, slot, ally.x, ally.y, ally.id);
    }
    if (ab.type === 'global_heal' && h.ranks[slot] && h.cds[slot] <= 0 && g.heroes.some(a => a.team === h.team && !a.dead && a.hp < a.maxHp * 0.3 && a.lastHeroCombat > g.time - 2)) g.cast(h, slot, h.x, h.y);
  });
}

function power(u) { return u.hp * (1 + u.level * 0.08) + (u.ad || 0) * 6 + (u.ap || 0) * 4; }

function think(g, h) {
  const s = h.aiState;
  // velocity tracking for prediction
  s.vel = s.vel || {}; s.prev = s.prev || {};
  for (const e of g.heroes) { if (e.team === h.team) continue; const p = s.prev[e.id]; if (p) { const dt = g.time - p.t; if (dt > 0) s.vel[e.id] = { vx: (e.x - p.x) / dt, vy: (e.y - p.y) / dt }; } s.prev[e.id] = { x: e.x, y: e.y, t: g.time }; }
  levelUp(g, h);
  if (h.dead) { shopping(g, h); return; }
  if (!g.canAct(h)) return;
  if (h.recallT >= 0 || h.tpT >= 0) { // keep recalling unless threatened
    const threat = g.heroes.some(e => e.team !== h.team && !e.dead && dist(e, h) < 700 && g.visibleTo(e, h.team));
    if (!threat) return;
  }
  shopping(g, h);
  if (h.passive) { const ff = D.FOUNTAIN[h.team]; if (h.hp < h.maxHp * 0.3) { moveTo(g, h, ff.x, ff.y); return; } if (Math.hypot(h.x - ff.x, h.y - ff.y) < D.FOUNTAIN_R && h.hp < h.maxHp * 0.95) { h.order = null; h.path = []; return; } laning(g, h, h.aiState, 'mid'); return; }
  // dodge incoming enemy skillshots
  if (!h.passive && g.canMove(h) && !(h.aiState.dodgeT > g.time - 1.5)) {
    for (const p of g.projectiles) {
      if (p.kind !== 'skill' || p.team === h.team) continue;
      const sp = Math.hypot(p.vx, p.vy) || 1, dx = h.x - p.x, dy = h.y - p.y, along = (dx * p.vx + dy * p.vy) / sp;
      if (along < 0 || along / sp > 0.7 || along > p.range - p.trav + 60) continue;
      const perp = (dx * p.vy - dy * p.vx) / sp;
      if (Math.abs(perp) > (p.w || 60) + h.r + 10) continue;
      if (p.dodgeRoll === undefined) p.dodgeRoll = {}; if (p.dodgeRoll[h.id] === undefined) p.dodgeRoll[h.id] = Math.random() < ({ easy: 0.15, normal: 0.4, hard: 0.7 }[g.diff] || 0.4);
      if (!p.dodgeRoll[h.id]) continue;
      const side = perp >= 0 ? 1 : -1, nx = p.vy / sp * side, ny = -p.vx / sp * side;
      h.aiState.dodgeT = g.time; h.path = []; g.order(h, { t: 'move', x: h.x + nx * 220, y: h.y + ny * 220 }); return;
    }
  }
  const f = D.FOUNTAIN[h.team];
  const inBase = Math.hypot(h.x - f.x, h.y - f.y) < D.FOUNTAIN_R;
  if (inBase && (h.hp < h.maxHp * 0.92 || (h.maxMp && h.mp < h.maxMp * 0.7))) { h.order = null; h.path = []; return; }
  if (h.trinket > 0 && Math.random() < 0.01) { // ward near river when laning
    const r = D.RIVER; const mid = { x: (r[0][0] + r[1][0]) / 2, y: (r[0][1] + r[1][1]) / 2 };
    if (dist(h, mid) < 2500) g.placeWard(h, h.x + (mid.x - h.x) * 0.3, h.y + (mid.y - h.y) * 0.3);
  }
  // potion
  { const ai = h.items.findIndex(i => i && D.ITEMS[i.id].active && !(i.cdT > g.time)); if (ai >= 0) { const act = D.ITEMS[h.items[ai].id].active; if (act === 'stasis' && h.hp < h.maxHp * 0.25 && g.time - h.lastHeroCombat < 1.5) g.useItem(h, ai); if (act === 'cleanse' && (h.stunT > 0.6 || h.rootT > 0.6) && g.time - h.lastHeroCombat < 2) g.useItem(h, ai); } }
  if (h.hp < h.maxHp * 0.55 && !h.potions.length) { const idx = h.items.findIndex(i => i && i.id === 'potion'); if (idx >= 0) g.useItem(h, idx); }

  s.seen = s.seen || {};
  for (const e of g.heroes) if (e.team !== h.team && !e.dead && g.visibleTo(e, h.team)) s.seen[e.id] = { x: e.x, y: e.y, t: g.time };
  const enemies = g.heroes.filter(e => e.team !== h.team && !e.dead && g.visibleTo(e, h.team) && dist(e, h) < 1300);
  const nearbyThreats = g.heroes.filter(e => e.team !== h.team && !e.dead && s.seen[e.id] && g.time - s.seen[e.id].t < 4 && Math.hypot(s.seen[e.id].x - h.x, s.seen[e.id].y - h.y) < 1700).length;
  const allies = g.heroes.filter(a => a.team === h.team && !a.dead && dist(a, h) < 1200);
  const hpPct = h.hp / h.maxHp;

  // retreat
  const danger = enemies.reduce((s, e) => s + power(e), 0); const ours = allies.reduce((s, a) => s + power(a), 0);
  const noDef = g.time > 25 * 60 && g.heroes.filter(e => e.team !== h.team && !e.dead).length === 0;
  const lowHp = noDef ? hpPct < 0.15 : (hpPct < 0.28 || (hpPct < 0.45 && enemies.length && danger > ours * 1.3));
  if (lowHp) {
    // panic tools
    if (enemies.length && hpPct < 0.2) {
      h.spells.forEach((sp, i) => { if (h.spellCd[i] <= 0 && (sp === 'heal' || sp === 'barrier')) g.castSpell(h, i, h.x, h.y); });
      const close = enemies.find(e => dist(e, h) < 350);
      if (close) h.spells.forEach((sp, i) => { if (sp === 'blink' && h.spellCd[i] <= 0) g.castSpell(h, i, h.x + (f.x - h.x) * 0.2, h.y + (f.y - h.y) * 0.2); });
      // escape dash
      D.HEROES[h.heroId].abilities.forEach((ab, slot) => { if ((ab.type === 'blink' || (ab.type === 'dash' && !ab.stopOnHero)) && h.ranks[slot] && h.cds[slot] <= 0) { if (ab.backward) { const e = enemies[0]; g.cast(h, slot, e.x, e.y); } else g.cast(h, slot, h.x + (f.x - h.x) * 0.1, h.y + (f.y - h.y) * 0.1); } });
    }
    if (!enemies.length && g.time - h.lastCombat > 2.5 && !g.heroes.some(e => e.team !== h.team && !e.dead && g.visibleTo(e, h.team) && dist(e, h) < 1800)) { if (h.recallT < 0) g.order(h, { t: 'recall' }); return; }
    s.br = 'retreat'; moveTo(g, h, f.x, f.y); return;
  }
  // recall if rich & no enemies
  if (!enemies.length && g.time - h.lastCombat > 2.5 && h.gold > 850 + h.level * 20 && !s.buildDone && h.gold < 50000 && !inBase && h.recallT < 0 && dist(h, f) > 3000) { g.order(h, { t: 'recall' }); return; }
  if (!enemies.length && hpPct < 0.45 && h.recallT < 0 && dist(h, f) > 2500 && g.time - h.lastCombat > 2.5) { g.order(h, { t: 'recall' }); return; }

  if (D.HEROES[h.heroId].role === '서포터' || h.ranks.some((r, i) => r && D.HEROES[h.heroId].abilities[i].target === 'ally')) supportHeal(g, h);

  // tower aggro: get out
  for (const u of g.units.values()) if (u.kind === 'tower' && !u.dead && u.team !== h.team && u.target === h.id && dist(u, h) < u.range + 60) {
    const lowT = enemies.find(e => e.hp < e.maxHp * 0.15 && dist(e, h) < 400);
    if (!(lowT && hpPct > 0.5)) { const a = Math.atan2(h.y - u.y, h.x - u.x); moveTo(g, h, u.x + Math.cos(a) * (u.range + 300), u.y + Math.sin(a) * (u.range + 300)); return; }
  }
  // fight decision (no early rushes before the first waves meet unless already engaged)
  if (enemies.length && (g.time > 85 || g.time - h.lastCombat < 2)) {
    let tgt = null, bs = 1e9;
    for (const e of enemies) { const sc = e.hp * (e.kind === 'hero' ? 1 : 2) + dist(e, h) * 0.8; if (sc < bs) { bs = sc; tgt = e; } }
    const tower = enemyTowerNear(g, h, tgt.x, tgt.y, 100);
    const myTowerProt = [...g.units.values()].some(u => u.kind === 'tower' && !u.dead && u.team === h.team && dist(u, h) < u.range);
    const outnum = Math.max(enemies.length, nearbyThreats - 1) > allies.length + (myTowerProt ? 1 : 0) || (h.d - h.k >= 6 && enemies.length >= allies.length && !myTowerProt);
    const favorable = (!outnum && ours * (myTowerProt ? 1.4 : 1) > danger * 0.9) || (tgt.hp < tgt.maxHp * 0.25 && hpPct > 0.45 && enemies.length <= allies.length + 1);
    const diveOk = !tower || (tgt.hp < tgt.maxHp * 0.2 && hpPct > 0.6) || towerSafe(g, h, tower);
    if (favorable && diveOk && (dist(h, tgt) < 900 || g.time - (s.lastAggro || 0) < 3)) {
      s.lastAggro = g.time; s.br = 'fight';
      tryCombo(g, h, tgt, s);
      if (!h.order || h.order.t !== 'attack' || h.order.id !== tgt.id) g.order(h, { t: 'attack', id: tgt.id });
      return;
    }
    if (!favorable && dist(h, tgt) < 700) {
      // poke if safe then back off
      s.br = 'poke';
      tryCombo(g, h, tgt, s);
      const away = Math.atan2(h.y - tgt.y, h.x - tgt.x); moveTo(g, h, h.x + Math.cos(away) * 400 + (f.x - h.x) * 0.05, h.y + Math.sin(away) * 400 + (f.y - h.y) * 0.05); return;
    }
  }

  // ---- role behaviour
  if (h.lane === 'jungle') { s.br = 'jungle'; jungle(g, h, s); return; }
  // late game: group mid after 18 min
  let lane = h.lane === 'support' ? 'bot' : h.lane;
  const plan = teamPlan(g, h.team);
  if (plan.lane) lane = plan.lane;
  // epic objective: if ally team has numbers & drake up, go
  if (g.time > 600 && h.lane !== 'support') {
    const camp = g.camps.find(c => c.id === 'drake' || c.id === 'dragon');
  }
  // defend base when enemies push into it
  const myBase = D.BASE[h.team];
  const raiders = g.heroes.filter(e => e.team !== h.team && !e.dead && g.visibleTo(e, h.team) && dist(e, myBase) < 3200);
  const raidMinions = [...g.units.values()].filter(u => u.kind === 'minion' && u.team !== h.team && dist(u, myBase) < 2600).length;
  const homeCount = g.heroes.filter(a => a.team === h.team && !a.dead && a !== h && dist(a, myBase) < 3000).length;
  const minionDefend = raidMinions >= 4 && homeCount < 1 && !raiders.length && g.heroes.filter(a => a.team === h.team && !a.dead).sort((a, b) => dist(a, myBase) - dist(b, myBase))[0] === h;
  if (((raiders.length && raiders.some(e => dist(e, myBase) < 2800)) || minionDefend) && dist(h, myBase) < 6000) {
    const t = raiders.sort((a, b) => dist(a, h) - dist(b, h))[0];
    const alliesHome = g.heroes.filter(a => a.team === h.team && !a.dead && dist(a, myBase) < 3500).length;
    if (t && alliesHome + 1 >= raiders.length) { tryCombo(g, h, t, s); g.order(h, { t: 'attack', id: t.id }); return; }
    if (!t) { const m = [...g.units.values()].filter(u => u.kind === 'minion' && u.team !== h.team && dist(u, myBase) < 2600).sort((a, b) => dist(a, h) - dist(b, h))[0]; if (m) { tryWaveClear(g, h, m); g.order(h, { t: 'attack', id: m.id }); return; } }
    moveTo(g, h, myBase.x + (4000 - myBase.x) * 0.25, myBase.y + (4000 - myBase.y) * 0.25); return;
  }
  s.br = 'lane'; laning(g, h, s, lane);
}

function teamPlan(g, team) {
  g.aiPlan = g.aiPlan || {}; const P = g.aiPlan[team] = g.aiPlan[team] || { lane: null, t: -99 };
  if (g.time - P.t < 20) return P; P.t = g.time;
  const aliveUs = g.heroes.filter(x => x.team === team && !x.dead).length, aliveThem = g.heroes.filter(x => x.team !== team && !x.dead).length;
  const advantage = aliveUs - aliveThem >= 2 && aliveUs >= 3;
  if (g.time > 12 * 60 || advantage) {
    // lane whose next enemy structure is closest to falling
    const score = (l) => { const ts = [...g.units.values()].filter(u => (u.kind === 'tower' || u.kind === 'inhib') && u.team !== team && u.lane === l && !u.dead && !g.invulnerable(u)); if (!ts.length) return 1e9; return Math.min(...ts.map(t => t.hp + t.tier * 400)); };
    const ls = ['top', 'mid', 'bot'].map(l => ({ l, v: score(l) })).sort((a, b) => a.v - b.v);
    P.lane = ls[0].v < 1e9 ? ls[0].l : 'mid';
  } else P.lane = null;
  return P;
}
function laning(g, h, s, lane) {
  // base siege: lane inhibitor down -> push into base structures with the team
  const inhibDown = [...g.units.values()].some(u => u.kind === 'inhib' && u.team !== h.team && u.dead);
  const eAlive = g.heroes.filter(e => e.team !== h.team && !e.dead).length, aAlive = g.heroes.filter(a => a.team === h.team && !a.dead).length;
  const fewDef = g.time > 20 * 60 && aAlive >= 3 && (eAlive <= 1 || aAlive - eAlive >= 2 || (g.time > 32 * 60 && aAlive - eAlive >= 1));
  if ((inhibDown && g.time > 15 * 60) || fewDef) {
    const eb = D.BASE[1 - h.team];
    const grouped = g.heroes.filter(a => a.team === h.team && !a.dead && dist(a, eb) < 4200).length;
    const defenders = g.heroes.filter(e => e.team !== h.team && !e.dead).length;
    const targets = [...g.units.values()].filter(u => (u.kind === 'tower' || u.kind === 'nexus' || u.kind === 'inhib') && u.team !== h.team && !u.dead && !g.invulnerable(u) && dist(u, eb) < 2600).sort((a, b) => dist(a, h) - dist(b, h));
    const alliesAlive = g.heroes.filter(a => a.team === h.team && !a.dead).length;
    const nexusOpen = targets.some(t => t.kind === 'nexus');
    if (targets.length && alliesAlive >= defenders - (nexusOpen ? 1 : 0) && h.hp > h.maxHp * (nexusOpen ? 0.35 : 0.5)) {
      const t = targets[0];
      if (grouped >= Math.min(3, alliesAlive) || defenders <= 1 || dist(h, t) < 1500) { if (h.target !== t.id) g.order(h, { t: 'attack', id: t.id }); return; }
      { const k = Math.min(0.25, 3000 / Math.max(1, dist(eb, D.BASE[h.team]))); moveTo(g, h, eb.x + (D.BASE[h.team].x - eb.x) * k, eb.y + (D.BASE[h.team].y - eb.y) * k); } return;
    }
  }
  const front = laneFront(g, h, lane);
  // if far from lane, walk there
  const hold = D.pointAt(front.path, Math.max(0, front.p - (h.ranged ? 450 : 250) - (h.lane === 'support' ? 150 : 0)));
  // farm: enemy minions in range ~ 900
  const mins = [...g.units.values()].filter(u => u.kind === 'minion' && u.team !== h.team && !u.dead && dist(u, h) < 900 && g.visibleTo(u, h.team));
  const enemyHeroNear = g.heroes.some(e => e.team !== h.team && !e.dead && g.visibleTo(e, h.team) && dist(e, h) < 1100);
  if (mins.length && dist(h, hold) < 1200) {
    // last hit
    const dmgEst = h.ad * 100 / (100 + 0) * 0.95;
    const lhOk = (m) => { const tw = enemyTowerNear(g, h, m.x, m.y, h.ranged ? 60 - h.range * 0.85 : 50); if (!tw || towerSafe(g, h, tw)) return true; const tt = g.units.get(tw.target); return tt && tt.kind === 'minion' && h.hp > h.maxHp * 0.55 && !g.heroes.some(e => e.team !== h.team && !e.dead && dist(e, h) < 700); };
    // anticipate incoming minion damage during windup / travel / walking
    const allyM = [...g.units.values()].filter(u => (u.kind === 'minion' || u.kind === 'tower') && u.team === h.team && !u.dead && u.target && dist(u, h) < 1600);
    const wind = Math.min(0.35, 0.3 / h.as);
    const ttOf = (m) => { const d = Math.max(0, dist(h, m) - h.range - m.r); return Math.max(h.atkT || 0, d / (g.moveSpeed(h) || 330)) + wind + 0.12 + (h.ranged ? Math.max(0, dist(h, m) - 60) / (D.HEROES[h.heroId].projSpeed || 1500) : 0); };
    const dpsOn = (m) => { let dps = 0; for (const a of allyM) if (a.target === m.id) dps += a.ad * a.as; return dps; };
    const lead = (m) => dmgEst + dpsOn(m) * ttOf(m) * 0.9;
    const stillAlive = (m) => m.hp - dpsOn(m) * ttOf(m) * 1.1 > 0;
    const carryNear = h.lane === 'support' && g.heroes.some(a => a !== h && a.team === h.team && !a.dead && a.lane !== 'support' && dist(a, h) < 1000);
    let lh = carryNear ? null : mins.filter(m => m.hp <= lead(m) && stillAlive(m) && lhOk(m)).sort((a, b) => a.hp - b.hp)[0];
    if (g.dbgLH) { const st = g.dbgLH[h.id] = g.dbgLH[h.id] || { tick: 0, low: 0, blocked: 0, lh: 0 }; st.tick++; if (mins.some(m => m.hp < dmgEst * 1.2)) st.low++; if (mins.some(m => m.hp < dmgEst * 1.2 && !lhOk(m))) st.blocked++; if (lh) st.lh++; }
    if (lh) { if (h.target !== lh.id) g.order(h, { t: 'attack', id: lh.id }); return; }
    // trade with the enemy laner when healthy and the target is not under its tower
    const foe = g.heroes.filter(e => e.team !== h.team && !e.dead && g.visibleTo(e, h.team) && dist(e, h) < h.range + 220 && !enemyTowerNear(g, h, e.x, e.y, 0)).sort((a, b) => a.hp - b.hp)[0];
    if (foe && !h.passive && h.hp > h.maxHp * 0.6 && (foe.hp < foe.maxHp * 0.85 || h.hp / h.maxHp > foe.hp / foe.maxHp + 0.15 || ((g.time * 10 | 0) % 70) < 12)) {
      if ((g.time * 10 | 0) % 25 === 0 && (!D.HEROES[h.heroId].base.mp || h.mp > h.maxMp * 0.45)) tryCombo(g, h, foe, s);
      if (dist(h, foe) < h.range + 60 && h.lane !== 'jungle') { if (h.target !== foe.id) g.order(h, { t: 'attack', id: foe.id }); return; }
    }
    // get in position for an upcoming last hit
    const soon = mins.filter(m => m.hp < dmgEst * 2.6 && lhOk(m)).sort((a, b) => a.hp - b.hp)[0];
    if (soon && dist(h, soon) > h.range * 0.9) { const a = Math.atan2(h.y - soon.y, h.x - soon.x); moveTo(g, h, soon.x + Math.cos(a) * h.range * 0.8, soon.y + Math.sin(a) * h.range * 0.8); return; }
    const pushOk = h.lane === 'support' ? false : (!enemyHeroNear || g.time > 14 * 60);
    if (pushOk) {
      const tgt = mins.filter(m => { const tw = enemyTowerNear(g, h, m.x, m.y, 50); return !tw || towerSafe(g, h, tw); }).sort((a, b) => a.hp - b.hp)[0];
      if (tgt) { if (h.target !== tgt.id) g.order(h, { t: 'attack', id: tgt.id }); if (g.time > 300 && mins.length >= 3) tryWaveClear(g, h, tgt); return; }
    }
    // wait near (avoid pushing)
    if (h.order && h.order.t === 'attack') { const t = g.units.get(h.order.id); if (t && t.kind === 'minion' && t.hp > dmgEst * 1.6) g.order(h, { t: 'stop' }); }
    if (dist(h, hold) > 250) moveTo(g, h, hold.x, hold.y);
    return;
  }
  // structures: attack if safe
  const st = [...g.units.values()].filter(u => (u.kind === 'tower' || u.kind === 'inhib' || u.kind === 'nexus') && u.team !== h.team && !u.dead && !g.invulnerable(u) && dist(u, h) < 1100)[0];
  if (st) {
    const safe = st.kind !== 'tower' && !enemyTowerNear(g, h, h.x, h.y, 0) || towerSafe(g, h, st.kind === 'tower' ? st : enemyTowerNear(g, h, h.x, h.y, 0));
    if (safe) { if (h.target !== st.id) g.order(h, { t: 'attack', id: st.id }); return; }
  }
  const tw = enemyTowerNear(g, h, hold.x, hold.y, 80);
  if (tw && !towerSafe(g, h, tw)) { const p = D.pointAt(front.path, Math.max(0, progress(front.path, tw) - tw.range - 250)); moveTo(g, h, p.x, p.y); return; }
  if (dist(h, hold) > 200) moveTo(g, h, hold.x, hold.y);
  else if (h.order && h.order.t === 'attack') { /* keep */ }
}
function tryWaveClear(g, h, t) {
  const H = D.HEROES[h.heroId];
  H.abilities.forEach((ab, slot) => {
    if (slot === 3 || !h.ranks[slot] || h.cds[slot] > 0) return;
    if (H.base.mp && h.mp < h.maxMp * 0.5) return;
    if (['skillshot', 'aoe_ground', 'aoe_self', 'cone'].includes(ab.type) && dist(h, t) < (ab.range || ab.radius || 300) * 0.9 && !ab.pull && !ab.root && !ab.heroOnly) g.cast(h, slot, t.x, t.y, t.id);
  });
}

function jungle(g, h, s) {
  const route = JUNGLE_ROUTE[h.team];
  // gank: visible low enemy near own side lanes
  if (h.level >= 3) {
    const prey = g.heroes.find(e => e.team !== h.team && !e.dead && g.visibleTo(e, h.team) && dist(e, h) < 2600 && e.hp < e.maxHp * 0.55 && !enemyTowerNear(g, h, e.x, e.y, 0));
    if (prey) { s.gank = prey.id; s.gankT = g.time; }
    if (s.gank && g.time - s.gankT < 10) { const e = g.units.get(s.gank); if (e && !e.dead && g.visibleTo(e, h.team)) { if (dist(e, h) < 900) { tryCombo(g, h, e, s); g.order(h, { t: 'attack', id: e.id }); } else moveTo(g, h, e.x, e.y); return; } }
  }
  // epic objectives late
  const tryCamp = (c) => {
    const alive = c.alive.map(id => g.units.get(id)).filter(Boolean);
    if (!alive.length) return false;
    const tgt = alive.sort((a, b) => (b.big ? 1 : 0) - (a.big ? 1 : 0))[0];
    const smallFirst = alive.filter(a => !a.big).sort((a, b) => a.hp - b.hp)[0] || tgt;
    const target = h.hp < h.maxHp * 0.5 ? smallFirst : tgt;
    // smite
    const si = h.spells.indexOf('smite');
    if (si >= 0 && h.smiteCharges > 0) { const big = alive.find(a => a.big && a.hp < 600 + h.level * 20 && dist(a, h) < 600); if (big && (big.buff || big.epic || h.smiteCharges === 2)) g.castSpell(h, si, big.x, big.y, big.id); }
    if (dist(h, target) < 600) tryWaveClear(g, h, target);
    if (h.target !== target.id) g.order(h, { t: 'attack', id: target.id });
    return true;
  };
  // drake when strong
  if (h.level >= 7) { const dr = g.camps.find(c => c.id === 'dragon'); if (dr && dr.alive.length && h.hp > h.maxHp * 0.8 && g.heroes.filter(a => a.team === h.team && !a.dead && dist(a, dr) < 2200).length >= 2) { if (tryCamp(dr)) return; } }
  if (h.level >= 12) { const ti = g.camps.find(c => c.id === 'titan'); if (ti && ti.alive.length && g.heroes.filter(a => a.team === h.team && !a.dead && dist(a, ti) < 2500).length >= 3) { if (tryCamp(ti)) return; } }
  // current camp in progress
  if (s.camp) { const c = g.camps.find(c => c.id === s.camp); if (c && c.alive.length) { const any = c.alive.map(id => g.units.get(id)).find(Boolean); if (any && dist(any, h) < 700) { tryCamp(c); return; } moveTo(g, h, c.x, c.y); return; } s.camp = null; }
  // pick next alive camp in route (nearest)
  const alive = route.map(id => g.camps.find(c => c.id === id)).filter(c => c && c.alive.length);
  if (alive.length) { alive.sort((a, b) => dist(a, h) - dist(b, h)); s.camp = alive[0].id; moveTo(g, h, alive[0].x, alive[0].y); return; }
  // nothing up: hang around mid lane / gank
  laning(g, h, s, ['top', 'mid', 'bot'][Math.floor(g.time / 60) % 3]);
}

module.exports = { think };
