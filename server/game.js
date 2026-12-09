// Authoritative MOBA simulation
const D = require('../shared/data');
const Nav = require('./nav');
const AI = require('./ai');

const TERRAIN = D.buildTerrain();
const NAV = new Nav(TERRAIN);
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

class Game {
  constructor(players, opts = {}) {
    this.units = new Map(); this.nextId = 1; this.time = 0; this.tickN = 0; this.tutorial = !!opts.tutorial; this.diff = opts.diff || 'normal'; this.botMul = { easy: [0.75, 0.85], normal: [1, 1], hard: [1.15, 1.15] }[opts.diff] || [1, 1];
    this.projectiles = []; this.zones = []; this.delayed = []; this.traps = [];
    this.events = []; // broadcast events {team?:t, ...}
    this.over = false; this.winner = -1;
    this.nav = NAV; this.terrain = TERRAIN;
    this.waveN = 0; this.nextWave = 25;
    this.teamBuffs = { 0: { drake: 0, titanT: 0, dk: [] }, 1: { drake: 0, titanT: 0, dk: [] } };
    this.nextDrake = D.DRAKES[Math.floor(Math.random() * D.DRAKES.length)];
    this.kills = { 0: 0, 1: 0 };
    this.onEnd = opts.onEnd || (() => {});
    this.fastStart = !!opts.fastStart;
    // structures
    for (const s of D.structures()) {
      const u = this.add({ kind: s.type, team: s.team, x: s.x, y: s.y, lane: s.lane, tier: s.tier || 0 });
      if (s.type === 'tower') Object.assign(u, { r: 60, maxHp: s.tier === 4 ? 2700 : 2300 + (s.tier - 1) * 350, ad: 170, armor: 40, mr: 40, as: 0.83, range: 800 });
      if (s.type === 'inhib') Object.assign(u, { r: 70, maxHp: 2500, armor: 20, mr: 20 });
      if (s.type === 'nexus') Object.assign(u, { r: 110, maxHp: 3600, armor: 0, mr: 0 });
      u.hp = u.maxHp;
    }
    // camps
    this.camps = D.CAMPS.map(c => ({ ...c, spawnAt: D.MONSTERS[c.kind].first, alive: [] }));
    // heroes
    this.heroes = [];
    for (const p of players) this.addHero(p);
  }

  add(o) {
    const u = Object.assign({ id: this.nextId++, x: 0, y: 0, r: 30, hp: 1, maxHp: 1, mp: 0, maxMp: 0, ad: 0, ap: 0, armor: 0, mr: 0, as: 0.6, range: 150, ms: 0, dead: false,
      atkT: 0, windT: -1, target: null, stunT: 0, rootT: 0, silT: 0, airT: 0, slows: [], shields: [], buffs: [], disp: null, revealT: 0, lastHitBy: null, dmgBy: {}, lastCombat: -99 }, o);
    this.units.set(u.id, u);
    return u;
  }

  addHero(p) {
    const H = D.HEROES[p.hero];
    const team = p.team; const f = D.FOUNTAIN[team];
    const u = this.add({ kind: 'hero', team, x: f.x + (Math.random() - 0.5) * 200, y: f.y + (Math.random() - 0.5) * 200, r: 38, heroId: p.hero, name: p.name, pid: p.id, bot: !!p.bot, passive: !!p.passive, rune: D.RUNES[p.rune] ? p.rune : 'march', rn: { hits: [], cd: 0, n: 0, nt: 0, galeCd: 0 },
      level: 1, xp: 0, gold: 500, items: [null, null, null, null, null, null], ranks: [0, 0, 0, 0], cds: [0, 0, 0, 0], points: 1,
      spells: p.spells || ['blink', 'heal'], spellCd: [0, 0], smiteCharges: 2, smiteRecharge: 0, trinket: 2, trinketT: 0,
      k: 0, d: 0, a: 0, cs: 0, respawnT: 0, path: [], order: null, recallT: -1, nthCount: 0, asStacks: 0, asStackT: 0, streak: 0, ignite: null,
      tpT: -1, tpTarget: null, lane: p.lane || 'mid', role: p.role, ranged: H.ranged, totalGold: 500, potions: [], aiState: {} });
    if (this.fastStart) { u.gold = 99999; }
    this.recalc(u); u.hp = u.maxHp; u.mp = u.maxMp;
    this.heroes.push(u);
    return u;
  }

  // ------------------------------------------------- stats
  itemStat(u, k) { let s = 0; for (const it of u.items) if (it && D.ITEMS[it.id].stats && D.ITEMS[it.id].stats[k]) s += D.ITEMS[it.id].stats[k]; return s; }
  hasItemFlag(u, f) { return u.items.some(it => it && D.ITEMS[it.id][f]); }
  recalc(u) {
    if (u.kind !== 'hero') return;
    const H = D.HEROES[u.heroId]; const b = H.base; const L = u.level - 1;
    const hpFrac = u.maxHp > 1 ? u.hp / u.maxHp : 1; const mpFrac = u.maxMp > 0 ? u.mp / u.maxMp : 1;
    let maxHp = b.hp + b.hpg * L + this.itemStat(u, 'hp');
    let maxMp = b.mp + b.mpg * L + (b.mp ? this.itemStat(u, 'mp') : 0);
    let baseAd = b.ad + b.adg * L; let ad = baseAd + this.itemStat(u, 'ad');
    let ap = this.itemStat(u, 'ap');
    let armor = b.armor + b.armorg * L + this.itemStat(u, 'armor');
    let mr = b.mr + b.mrg * L + this.itemStat(u, 'mr');
    let asBonus = b.asg * L + this.itemStat(u, 'as');
    let msFlat = this.itemStat(u, 'ms'); let msPct = 0;
    let crit = Math.min(1, this.itemStat(u, 'crit'));
    let lifesteal = u.items.reduce((s, it) => s + (it && D.ITEMS[it.id].lifesteal || 0), 0);
    let haste = this.itemStat(u, 'haste') + (H.passive.haste || 0);
    let mpen = this.itemStat(u, 'mpen'), apen = this.itemStat(u, 'apen');
    if (H.passive.type === 'oocShield') { armor += 10; }
    if (u.rune === 'gale') { msPct += 0.04; haste += 8; }
    if (H.passive.type === 'asStack') asBonus += u.asStacks * H.passive.pct;
    if (this.hasItemFlag(u, 'apMult')) ap *= 1.3;
    const tb = this.teamBuffs[u.team];
    const dc = k => tb.dk.filter(x => x === k).length; const soul = tb.dk.length >= 4 ? tb.dk[3] : null;
    ad *= 1 + dc('fire') * 0.05 + (soul === 'fire' ? 0.15 : 0); ap *= 1 + dc('fire') * 0.05 + (soul === 'fire' ? 0.15 : 0);
    maxHp *= 1 + dc('ocean') * 0.05; armor += dc('earth') * 6 + (soul === 'earth' ? 25 : 0); mr += dc('earth') * 6 + (soul === 'earth' ? 25 : 0);
    msPct += dc('wind') * 0.03 + (soul === 'wind' ? 0.08 : 0); if (soul === 'wind') haste += 15; if (soul === 'ocean') lifesteal += 0.1;
    if (tb.titanT > this.time) { ad += 40; ap += 60; }
    for (const bf of u.buffs) {
      if (bf.armor) armor += bf.armor; if (bf.mr) mr += bf.mr; if (bf.as) asBonus += bf.as; if (bf.ms) msPct += bf.ms;
      if (bf.adFlat) ad += bf.adFlat; if (bf.lifesteal) lifesteal += bf.lifesteal; if (bf.haste) haste += bf.haste; if (bf.msFlat) msFlat += bf.msFlat;
    }
    u.maxHp = maxHp; u.maxMp = maxMp; u.baseAd = baseAd; u.ad = ad; u.ap = ap; u.armor = armor; u.mr = mr;
    u.as = Math.min(2.5, b.as * (1 + asBonus)); u.baseMs = b.ms + msFlat; u.msPct = msPct; u.crit = crit; u.lifesteal = lifesteal;
    u.haste = haste; u.mpen = mpen; u.apen = apen; u.range = H.range;
    u.hp = Math.min(maxHp, hpFrac * maxHp); u.mp = maxMp ? Math.min(maxMp, mpFrac * maxMp) : 0;
  }
  moveSpeed(u) {
    if (u.kind !== 'hero') { let ms = u.ms; let sl = 0; for (const s of u.slows) sl = Math.max(sl, s.pct); return ms * (1 - sl); }
    let ms = u.baseMs * (1 + u.msPct); let sl = 0; for (const s of u.slows) sl = Math.max(sl, s.pct);
    ms *= (1 - sl);
    if (u.recallT >= 0) return 0;
    if (ms > 490) ms = 490 + (ms - 490) * 0.5;
    return Math.max(110, ms);
  }
  canAct(u) { return !u.dead && !(u.stasisT > this.time) && u.stunT <= 0 && u.airT <= 0 && !u.disp; }
  canMove(u) { return this.canAct(u) && u.rootT <= 0; }
  isEnemy(a, b) { return a.team !== b.team; }
  invulnerable(u) {
    if (u.stasisT > this.time) return true;
    if (u.kind === 'tower') {
      if (u.tier === 1) return false;
      if (u.tier === 4) return ![...this.units.values()].some(x => x.kind === 'inhib' && x.team === u.team && x.dead);
      return [...this.units.values()].some(x => x.kind === 'tower' && x.team === u.team && x.lane === u.lane && x.tier === u.tier - 1 && !x.dead);
    }
    if (u.kind === 'inhib') return [...this.units.values()].some(x => x.kind === 'tower' && x.team === u.team && x.lane === u.lane && !x.dead);
    if (u.kind === 'nexus') return [...this.units.values()].some(x => x.kind === 'tower' && x.team === u.team && x.tier === 4 && !x.dead);
    return false;
  }
  targetable(u, by) {
    if (!u || u.dead) return false;
    if (u.kind === 'trap') return false;
    if (by && by.team !== 2 && u.team !== 2 && by.team !== u.team && !this.visibleTo(u, by.team)) return false;
    return true;
  }

  // ------------------------------------------------- damage
  damage(src, tgt, amt, type, opt = {}) {
    if (!tgt || tgt.dead || amt <= 0) return 0;
    if (this.invulnerable(tgt)) return 0;
    if (tgt.kind === 'inhib' && tgt.dead) return 0;
    let a = amt;
    if (src && src.kind === 'hero') {
      const P = D.HEROES[src.heroId].passive;
      if (P.type === 'towerBonus' && tgt.kind === 'tower') a *= 1.25;
      if (tgt.kind === 'monster') { if (P.type === 'monsterBonus') a *= 1.3; if (this.hasItemFlag(src, 'smiteBonus')) a *= 1.25; }
    }
    if (src && src.kind === 'minion' && (tgt.kind === 'tower' || tgt.kind === 'inhib' || tgt.kind === 'nexus') && src.towerMult) a *= src.towerMult;
    if (src && src.kind === 'minion' && src.titan) a *= 1.5;
    if (src && src.kind === 'minion' && this.isStructure(tgt)) a *= 1 + Math.max(0, this.time / 60 - 15) * 0.07;
    if (src && src.kind === 'hero' && this.isStructure(tgt) && this.time > 20 * 60) a *= 1 + Math.min(0.6, (this.time / 60 - 20) * 0.04);
    if (tgt.kind === 'minion' && tgt.titan) a *= 0.7;
    if (src && src.passive) a *= 0.35;
    if (src && src.bot && src.kind === 'hero' && tgt.kind === 'hero' && !tgt.bot) a *= this.botMul[0];
    if (this.tutorial && tgt.kind === 'hero' && !tgt.bot && src && (src.kind === 'tower' || src.kind === 'minion')) a *= 0.4;
    if (this.isStructure(tgt) && this.time > 1350) a *= 1 + (this.time - 1350) / 100 + (tgt.kind === 'nexus' && this.time > 1800 ? (this.time - 1800) / 60 : 0);
    if (type === 'phys') { let ar = tgt.armor; if (src && src.apen) ar = Math.max(0, ar - src.apen); a *= ar >= 0 ? 100 / (100 + ar) : 2 - 100 / (100 - ar); }
    else if (type === 'magic') { let mr = tgt.mr; if (src && src.mpen) mr = Math.max(0, mr - src.mpen); a *= mr >= 0 ? 100 / (100 + mr) : 2 - 100 / (100 - mr); }
    // damage reduction buffs
    for (const bf of tgt.buffs) if (bf.dr) a *= (1 - bf.dr);
    if (tgt.markT > this.time && src && src.team === tgt.markTeam) a *= 1 + tgt.markPct;
    if (tgt.kind === 'hero' && D.HEROES[tgt.heroId].passive.type === 'dmgReduce') a *= 1 - D.HEROES[tgt.heroId].passive.pct;
    const heroFight = src && src.kind === 'hero' && tgt.kind === 'hero' && !opt.rune;
    if (heroFight && src.rune === 'march') { const r = src.rn; if (this.time > r.nt) r.n = 0; r.n = Math.min(6, r.n + 1); r.nt = this.time + 5; a *= 1 + r.n * 0.02; }
    let dealt = a;
    // shields
    for (const s of tgt.shields) { if (a <= 0) break; const take = Math.min(s.amt, a); s.amt -= take; a -= take; }
    tgt.shields = tgt.shields.filter(s => s.amt > 0.5);
    tgt.hp -= a;
    if (tgt.undyingT > this.time && tgt.hp < 1) tgt.hp = 1;
    if (tgt.kind === 'hero' && src && a > 0) { if (!tgt.recv) tgt.recv = []; tgt.recv.push({ t: this.time, s: src.kind === 'hero' ? src.id : -1, n: src.kind === 'hero' ? src.name : this.unitLabel(src), h: src.heroId || null, ty: type, a, ab: opt.attack ? 0 : 1 }); if (tgt.recv.length > 60) tgt.recv.shift(); }
    tgt.lastCombat = this.time;
    if (src) {
      src.lastCombat = this.time;
      tgt.lastHitBy = src.id;
      if (src.kind === 'hero') { tgt.dmgBy[src.id] = this.time; if (tgt.kind === 'hero') { src.lastHeroCombat = this.time; } }
      if (tgt.kind === 'hero' && src.kind === 'hero') tgt.lastHeroCombat = this.time;
      if (heroFight) this.runeHit(src, tgt, dealt);
      if (src.kind === 'hero' && tgt.kind === 'hero' && this.hasItemFlag(src, 'grievous')) tgt.grievT = this.time + 3;
      // break stealth / recall
      if (src.kind === 'hero') { src.buffs = src.buffs.filter(b => !b.stealth); }
      if (tgt.recallT >= 0) { tgt.recallT = -1; }
      if (tgt.tpT >= 0 && src.kind === 'hero') tgt.tpT = -1;
      // hero aggro: hero hitting enemy hero draws towers / minions
      if (src.kind === 'hero' && tgt.kind === 'hero') src.aggroT = this.time + 2.5;
      // vamp
      if (src.kind === 'hero' && !src.dead) {
        let heal = 0;
        if (opt.attack) heal += dealt * (src.lifesteal || 0);
        const P = D.HEROES[src.heroId].passive;
        if (P.type === 'omnivamp') heal += dealt * P.pct * (tgt.kind === 'minion' ? 0.4 : 1);
        if (heal > 0) this.heal(src, heal, false);
      }
      // thorns
      if (opt.attack && tgt.kind === 'hero' && src.kind === 'hero') { const th = tgt.items.find(it => it && D.ITEMS[it.id].thorns); if (th) this.damage(tgt, src, dealt * D.ITEMS[th.id].thorns + 10, 'magic'); }
    }
    if (dealt >= 1) this.events.push({ e: 'dmg', id: tgt.id, v: Math.round(dealt), t: type, c: opt.crit ? 1 : 0, src: src ? src.id : 0 });
    if (tgt.hp <= 0) this.kill(tgt, src, opt);
    return dealt;
  }
  heal(u, amt, show = true, src) {
    if (u.dead) return;
    if ((u.ignite && u.ignite.t > this.time) || u.grievT > this.time) amt *= 0.6;
    if (u.kind === 'hero' && this.hasItemFlag(u, 'healAmp')) amt *= 1.25;
    if (src && src.kind === 'hero' && this.hasItemFlag(src, 'healShieldPower')) amt *= 1.15;
    const before = u.hp; u.hp = Math.min(u.maxHp, u.hp + amt);
    if (show && u.hp - before > 5) this.events.push({ e: 'heal', id: u.id, v: Math.round(u.hp - before) });
  }
  runeHit(src, tgt, dealt) {
    const r = src.rn, t = this.time;
    if (src.rune === 'burst' && t >= r.cd && tgt.hp > 0) { r.hits = r.hits.filter(x => x.id === tgt.id && t - x.t < 3); r.hits.push({ id: tgt.id, t }); if (r.hits.length >= 3) { r.hits = []; r.cd = t + 20; const bonusAd = src.ad - src.baseAd; const dmg = 40 + src.level * 12 + bonusAd * 0.3 + src.ap * 0.2; this.damage(src, tgt, dmg, bonusAd > src.ap ? 'phys' : 'magic', { rune: true }); this.events.push({ e: 'fx', k: 'blast', x: tgt.x, y: tgt.y, r: 90, c: '#ff4060' }); } }
    if (src.rune === 'march' && r.n >= 6 && !src.dead) this.heal(src, dealt * 0.08, false);
    if (src.rune === 'gale' && t >= r.galeCd) { r.galeCd = t + 8; this.addBuff(src, { id: 'gale', t: t + 2, ms: 0.2 }); }
    if (tgt.rune === 'bulwark' && !tgt.dead && tgt.hp > 0 && tgt.hp < tgt.maxHp * 0.4 && t >= tgt.rn.cd) { tgt.rn.cd = t + 45; this.shield(tgt, 60 + tgt.level * 20 + tgt.maxHp * 0.08, 3); this.events.push({ e: 'fx', k: 'ring', x: tgt.x, y: tgt.y, r: 80, c: '#ffd060' }); }
  }
  shield(u, amt, dur, src) { if (src && src.kind === 'hero' && this.hasItemFlag(src, 'healShieldPower')) amt *= 1.15; if (u.kind === 'hero' && this.hasItemFlag(u, 'healAmp')) amt *= 1.25; u.shields.push({ amt, t: this.time + dur }); }

  giveGold(h, g, show, at) { if (h.bot) g *= this.botMul[1]; h.gold += g; h.totalGold += g; if (show) this.events.push({ e: 'gold', pid: h.id, v: Math.round(g), x: at ? at.x : h.x, y: at ? at.y : h.y }); }
  giveXp(h, xp) {
    if (h.level >= 18) return; h.xp += xp; const nl = D.levelFromXp(h.xp);
    while (h.level < nl) { h.level++; h.points++; this.events.push({ e: 'lvl', id: h.id }); const hpB = h.hp; this.recalc(h); h.hp = Math.min(h.maxHp, hpB + D.HEROES[h.heroId].base.hpg); }
  }
  nearbyHeroes(team, x, y, r) { return this.heroes.filter(h => h.team === team && !h.dead && Math.hypot(h.x - x, h.y - y) <= r); }

  kill(u, src, opt) {
    if (u.dead) return; u.dead = true; u.hp = 0;
    const killer = src && src.kind === 'hero' ? src : null;
    const enemyTeam = u.team === 0 ? 1 : 0;
    if (u.kind === 'hero') {
      { const by = {}; let tot = 0; for (const r of (u.recv || [])) if (this.time - r.t < 12) { const k = r.s >= 0 ? 'h' + r.s : r.n; const o = by[k] || (by[k] = { n: r.n, h: r.h, phys: 0, magic: 0, true: 0 }); o[r.ty] = (o[r.ty] || 0) + r.a; tot += r.a; } u.recap = { tot: Math.round(tot), src: Object.values(by).map(o => ({ ...o, phys: Math.round(o.phys), magic: Math.round(o.magic), true: Math.round(o.true) })).sort((a, b) => (b.phys + b.magic + b.true) - (a.phys + a.magic + a.true)).slice(0, 5) }; u.recv = []; }
      u.d++; u.streak = 0; u.recallT = -1; u.tpT = -1; u.path = []; u.order = null; u.disp = null; u.buffs = []; u.shields = []; u.slows = [];
      const mins = this.time / 60;
      u.respawnT = this.time + Math.min(60, 6 + u.level * 2.4 + Math.max(0, mins - 15) * 0.8);
      // credit
      let kHero = killer;
      if (!kHero) { // last hero damager within 10s
        let best = null, bt = -1; for (const id in u.dmgBy) { const h = this.units.get(+id); if (h && h.team !== u.team && this.time - u.dmgBy[id] < 10 && u.dmgBy[id] > bt) { bt = u.dmgBy[id]; best = h; } } kHero = best;
      }
      const assists = [];
      for (const id in u.dmgBy) { const h = this.units.get(+id); if (h && h.kind === 'hero' && h.team !== u.team && h !== kHero && this.time - u.dmgBy[id] < 10) assists.push(h); }
      // assists from allies who buffed? skip
      const first = this.kills[0] + this.kills[1] === 0;
      const gd = this.teamGold(u.team) - this.teamGold(enemyTeam); // victim team lead
      const comeback = gd > 1200 ? Math.min(600, (gd - 1200) * 0.08) : 0;
      const bounty = Math.round(Math.min(700, 300 + Math.max(0, u.killStreakBounty || 0)) + comeback);
      if (comeback > 0 || (u.killStreakBounty || 0) >= 200) this.events.push({ e: 'shutdown', team: enemyTeam, v: bounty, vn: u.name });
      if (kHero) {
        kHero.k++; kHero.streak++; kHero.killStreakBounty = Math.max(0, (kHero.streak - 1) * 100);
        this.giveGold(kHero, bounty + (first ? 100 : 0), true, u);
        const P = D.HEROES[kHero.heroId].passive;
        if (opt && opt.spell && P.type === 'manaOnKill') kHero.mp = Math.min(kHero.maxMp, kHero.mp + kHero.maxMp * 0.05);
        if (opt && opt.resetSlot !== undefined) kHero.cds[opt.resetSlot] = 0;
      }
      u.killStreakBounty = 0;
      for (const a of assists) { a.a++; this.giveGold(a, Math.round(bounty * 0.5 / Math.max(1, assists.length)), true, u); }
      this.kills[enemyTeam]++;
      // xp
      const xpTotal = 100 + u.level * 40; const near = this.nearbyHeroes(enemyTeam, u.x, u.y, 1600);
      for (const h of near) this.giveXp(h, xpTotal * (h === kHero ? 1 : 0.6) / Math.max(1, near.length * 0.8));
      if (kHero && !near.includes(kHero)) this.giveXp(kHero, xpTotal * 0.5);
      this.events.push({ e: 'kill', k: kHero ? kHero.id : (src ? src.id : 0), kn: kHero ? kHero.name : (src ? this.unitLabel(src) : '처형'), kh: kHero ? kHero.heroId : null, v: u.id, vn: u.name, vh: u.heroId, team: enemyTeam, first, a: assists.map(a => a.heroId), streak: kHero ? kHero.streak : 0 });
      // ace?
      if (this.heroes.filter(h => h.team === u.team).every(h => h.dead)) this.events.push({ e: 'ace', team: enemyTeam });
      u.dmgBy = {};
    } else if (u.kind === 'minion') {
      this.units.delete(u.id);
      const g = u.gold;
      if (killer) { this.giveGold(killer, g, true, u); killer.cs++; }
      const near = this.nearbyHeroes(enemyTeam, u.x, u.y, 1400);
      const shareMult = near.length <= 1 ? 1 : 1 / (near.length * 0.65);
      for (const h of near) this.giveXp(h, u.xp * shareMult);
    } else if (u.kind === 'monster') {
      this.units.delete(u.id);
      const camp = this.camps.find(c => c.id === u.camp);
      if (camp) { camp.alive = camp.alive.filter(i => i !== u.id); if (!camp.alive.length) camp.spawnAt = this.time + D.MONSTERS[camp.kind].respawn; }
      if (killer) {
        let g = u.gold; if (this.hasItemFlag(killer, 'smiteBonus')) g *= 1.2;
        this.giveGold(killer, g, true, u); killer.cs += u.big ? 4 : 1;
        this.giveXp(killer, u.xp * 0.75); for (const h of this.nearbyHeroes(killer.team, u.x, u.y, 1400)) if (h !== killer) this.giveXp(h, u.xp * 0.35);
        if (D.HEROES[killer.heroId].passive.type === 'monsterBonus') this.heal(killer, 40);
        if (u.buff) { this.addBuff(killer, { id: u.buff, t: this.time + 120, ...(u.buff === 'azure' ? { haste: 20, mpRegen: 0.01 } : { burnAtk: true }) }); this.events.push({ e: 'buff', id: killer.id, b: u.buff }); }
        if (u.epic === 'drake') { const tbk = this.teamBuffs[killer.team]; const dkind = this.nextDrake; tbk.drake++; if (tbk.dk.length < 4) tbk.dk.push(dkind); const others = D.DRAKES.filter(x => x !== dkind); this.nextDrake = others[Math.floor(Math.random() * others.length)]; for (const h of this.heroes) this.recalc(h); for (const h of this.heroes.filter(h => h.team === killer.team)) this.giveGold(h, 100, true, h); this.events.push({ e: 'epic', k: 'drake', team: killer.team, n: this.teamBuffs[killer.team].drake, dk: dkind, soul: tbk.dk.length >= 4 && tbk.drake === 4 ? tbk.dk[3] : null }); }
        if (u.epic === 'titan') { this.teamBuffs[killer.team].titanT = this.time + 180; for (const h of this.heroes) this.recalc(h); for (const h of this.heroes.filter(h => h.team === killer.team)) this.giveGold(h, 250, true, h); this.events.push({ e: 'epic', k: 'titan', team: killer.team }); }
      }
    } else if (u.kind === 'tower') {
      const near = this.nearbyHeroes(enemyTeam, u.x, u.y, 1500);
      const lead = this.teamGold(u.team) - this.teamGold(enemyTeam); const tb = lead > 2000 ? 1.5 : 1;
      for (const h of near) this.giveGold(h, Math.round(250 * tb / near.length), true, u);
      for (const h of this.heroes.filter(h => h.team === enemyTeam)) { this.giveGold(h, 100, false); this.giveXp(h, 60); }
      this.events.push({ e: 'tower', team: enemyTeam, lane: u.lane, x: u.x, y: u.y });
    } else if (u.kind === 'inhib') {
      u.respawnAt = this.time + 240;
      for (const h of this.heroes.filter(h => h.team === enemyTeam)) this.giveGold(h, 50, false);
      this.events.push({ e: 'inhib', team: enemyTeam, lane: u.lane });
    } else if (u.kind === 'nexus') {
      this.over = true; this.winner = enemyTeam;
      this.events.push({ e: 'end', winner: enemyTeam });
      this.onEnd(enemyTeam);
    } else if (u.kind === 'ward') {
      this.units.delete(u.id);
      if (killer) this.giveGold(killer, 30, true, u);
    }
  }
  teamGold(t) { return this.heroes.filter(h => h.team === t).reduce((s, h) => s + h.totalGold, 0); }
  unitLabel(u) { return { tower: '포탑', minion: '미니언', monster: '몬스터', nexus: '넥서스', inhib: '억제기' }[u.kind] || '?'; }

  addBuff(u, b) {
    u.buffs = u.buffs.filter(x => x.id !== b.id || !b.id); u.buffs.push(b);
    if (u.kind === 'hero') this.recalc(u);
  }
  addSlow(u, pct, dur) { if (u.kind === 'tower' || u.kind === 'nexus' || u.kind === 'inhib') return; u.slows.push({ pct, t: this.time + dur }); }
  ccTenacity(u) { return u.kind === 'monster' && u.epic ? 0 : 1; }
  stun(u, d) { if (this.isStructure(u)) return; d *= this.ccTenacity(u); if (d <= 0) return; u.stunT = Math.max(u.stunT, d); this.interrupt(u); }
  root(u, d) { if (this.isStructure(u)) return; d *= this.ccTenacity(u); u.rootT = Math.max(u.rootT, d); if (u.recallT >= 0) u.recallT = -1; }
  knockup(u, d) { if (this.isStructure(u)) return; d *= this.ccTenacity(u); if (d <= 0) return; u.airT = Math.max(u.airT, d); this.interrupt(u); }
  interrupt(u) { u.windT = -1; if (u.recallT >= 0) u.recallT = -1; if (u.tpT >= 0) u.tpT = -1; if (u.disp && u.disp.self) u.disp = null; }
  isStructure(u) { return u.kind === 'tower' || u.kind === 'inhib' || u.kind === 'nexus'; }

  // ------------------------------------------------- spawning
  spawnWave() {
    this.waveN++;
    for (const team of [0, 1]) for (const lane of ['top', 'mid', 'bot']) {
      const inhibDown = [...this.units.values()].some(x => x.kind === 'inhib' && x.team !== team && x.lane === lane && x.dead);
      const list = ['melee', 'melee', 'melee'];
      if (this.waveN % 3 === 0) list.push('siege');
      list.push('caster', 'caster', 'caster');
      if (inhibDown) list.unshift('super');
      const mins = this.time / 60; if (mins >= 25) list.unshift('super'); if (mins >= 32) list.unshift('super'); if (mins >= 38) list.unshift('super');
      const path = team === 0 ? D.LANES[lane] : D.LANES[lane].slice().reverse();
      list.forEach((type, i) => {
        const M = D.MINIONS[type]; const lvl = Math.floor(this.time / 90);
        const start = path[0];
        const u = this.add({ kind: 'minion', team, type, lane, x: start[0] + (team ? -1 : 1) * i * 10, y: start[1] + (team ? 1 : -1) * i * 10, r: M.r,
          maxHp: M.hp + M.hpg * lvl, ad: M.ad + M.adg * lvl, armor: M.armor, mr: M.mr, as: M.as, range: M.range, ms: M.ms, gold: M.gold + (type === 'siege' ? Math.min(30, lvl * 3) : lvl * 0.5), xp: M.xp,
          ranged: !!M.ranged, towerMult: M.towerMult || 1, path, wp: 1, delay: i * 0.45, titan: this.teamBuffs[team].titanT > this.time });
        u.hp = u.maxHp;
      });
    }
  }
  spawnCamps() {
    for (const c of this.camps) {
      if (c.alive.length || this.time < c.spawnAt) continue;
      const M = D.MONSTERS[c.kind]; const lvl = Math.floor(this.time / 120);
      c.alive = M.units.map((m, i) => {
        const u = this.add({ kind: 'monster', team: 2, x: c.x + (m.ox || 0), y: c.y + (m.oy || 0), r: m.r, maxHp: m.hp * (m.epic ? 1 : 0.6) * (1 + lvl * 0.12), ad: m.ad * (m.epic ? 1 : 0.55) * (1 + lvl * 0.1), armor: m.armor || 20, mr: 20, as: 0.7, range: (m.ranged || 0) > 0 ? m.ranged : 150,
          gold: m.gold, xp: m.xp * (1 + lvl * 0.05), camp: c.id, home: { x: c.x + (m.ox || 0), y: c.y + (m.oy || 0) }, mtype: c.kind, big: i === 0, buff: m.buff, epic: m.epic, ms: 330, name: M.name, ranged: (m.ranged || 0) > 0 });
        u.hp = u.maxHp; return u.id;
      });
      if (c.kind === 'drake' || c.kind === 'titan') this.events.push({ e: 'spawn', k: c.kind, dk: c.kind === 'drake' ? this.nextDrake : undefined });
    }
  }

  // ------------------------------------------------- orders from players
  order(h, o) {
    if (!h || this.over) return;
    if (h.tauntT > 0 && ['move', 'attack', 'amove', 'cast', 'recall', 'stop'].includes(o.t)) return;
    if (o.t === 'undo') { this.undoBuy(h); return; }
    if (h.dead) { if (o.t === 'buy') this.buy(h, o.item); if (o.t === 'sell') this.sell(h, o.slot); if (o.t === 'level') this.levelUp(h, o.slot); return; }
    switch (o.t) {
      case 'move': if (h.recallT >= 0) h.recallT = -1; if (h.tpT >= 0) h.tpT = -1; h.order = { t: 'move', x: +o.x, y: +o.y }; h.path = this.nav.path(h.x, h.y, +o.x, +o.y); h.target = null; h.windT = -1; break;
      case 'attack': { const t = this.units.get(o.id); if (t && t.team !== h.team && this.targetable(t, h)) { if (h.recallT >= 0) h.recallT = -1; h.order = { t: 'attack', id: t.id }; h.target = t.id; } break; }
      case 'amove': if (h.recallT >= 0) h.recallT = -1; h.order = { t: 'amove', x: +o.x, y: +o.y }; h.path = this.nav.path(h.x, h.y, +o.x, +o.y); h.target = null; break;
      case 'stop': h.order = null; h.path = []; h.target = null; break;
      case 'cast': this.cast(h, o.slot | 0, +o.x, +o.y, o.id); break;
      case 'level': this.levelUp(h, o.slot | 0); break;
      case 'spell': this.castSpell(h, o.slot | 0, +o.x, +o.y, o.id); break;
      case 'recall': if (this.canAct(h) && h.recallT < 0) { h.recallT = 0; h.path = []; h.order = null; h.target = null; } break;
      case 'buy': this.buy(h, o.item); break;
      case 'sell': this.sell(h, o.slot | 0); break;
      case 'ward': this.placeWard(h, +o.x, +o.y); break;
      case 'use': this.useItem(h, o.slot | 0, +o.x, +o.y); break;
    }
  }
  levelUp(h, slot) {
    if (h.points <= 0 || slot < 0 || slot > 3) return;
    const r = h.ranks[slot];
    if (slot === 3) { const need = [6, 11, 16][r]; if (!need || h.level < need) return; }
    else { if (r >= 5 || r >= Math.ceil(h.level / 2)) return; }
    h.ranks[slot]++; h.points--;
  }
  inShop(h) { const f = D.FOUNTAIN[h.team]; return h.dead || Math.hypot(h.x - f.x, h.y - f.y) < D.FOUNTAIN_R + 250; }
  // recursive component discount
  buyCost(h, id) {
    const it = D.ITEMS[id]; const have = h.items.map(x => x ? x.id : null); const used = [];
    let cost = it.cost;
    const consume = (comp) => {
      const idx = have.findIndex((x, i) => x === comp && !used.includes(i));
      if (idx >= 0) { used.push(idx); cost -= D.ITEMS[comp].cost; return; }
      const sub = D.ITEMS[comp]; if (sub.from) for (const c of sub.from) consume(c);
    };
    if (it.from) for (const c of it.from) consume(c);
    return { cost: Math.max(0, cost), used };
  }
  snapUndo(h) { if (!h.undo) h.undo = []; h.undo.push({ items: h.items.map(x => x && { ...x }), gold: h.gold }); if (h.undo.length > 12) h.undo.shift(); }
  undoBuy(h) { if (!h.undo || !h.undo.length || !this.inShop(h)) return; const u = h.undo.pop(); h.items = u.items; h.gold = u.gold; this.recalc(h); this.events.push({ e: 'buy', pid: h.id }); }
  buy(h, id) {
    const it = D.ITEMS[id]; if (!it || !this.inShop(h)) return; this.snapUndo(h);
    if (it.boots && h.items.some(x => x && D.ITEMS[x.id].boots && !(it.from || []).includes(x.id))) return;
    if (it.cat === '시작' && !it.consumable && h.items.some(x => x && D.ITEMS[x.id].cat === '시작' && !D.ITEMS[x.id].consumable)) return;
    if (it.consumable) {
      const ex = h.items.find(x => x && x.id === id);
      if (ex) { if (ex.n >= it.stack || h.gold < it.cost) return; ex.n++; h.gold -= it.cost; this.events.push({ e: 'buy', pid: h.id }); return; }
    }
    const { cost, used } = this.buyCost(h, id);
    if (h.gold < cost) return;
    const slots = h.items.slice(); used.forEach(i => slots[i] = null);
    const free = slots.findIndex(x => !x); if (free < 0) return;
    slots[free] = { id, n: 1 }; h.items = slots; h.gold -= cost; this.recalc(h);
    this.events.push({ e: 'buy', pid: h.id });
  }
  sell(h, slot) {
    const it = h.items[slot]; if (!it || !this.inShop(h)) return; this.snapUndo(h);
    h.gold += Math.floor(D.ITEMS[it.id].cost * 0.6) * (it.n || 1); h.items[slot] = null; this.recalc(h);
  }
  useItem(h, slot, x, y) {
    const it = h.items[slot]; if (!it || h.dead) return;
    const ID = D.ITEMS[it.id];
    if (ID.active) {
      if ((it.cdT || 0) > this.time) return;
      if (ID.active === 'stasis') { if (h.dead) return; h.stasisT = this.time + 2.5; h.path = []; h.order = null; h.target = null; h.recallT = -1; this.events.push({ e: 'fx', k: 'ring', x: h.x, y: h.y, r: 70, c: '#ffd860' }); }
      if (ID.active === 'cleanse') { h.stunT = 0; h.rootT = 0; h.slows = []; h.tauntT = 0; if (h.airT > 0) h.airT = 0; this.events.push({ e: 'fx', k: 'ring', x: h.x, y: h.y, r: 60, c: '#ffffff' }); }
      it.cdT = this.time + ID.cd; it.cd = ID.cd; return;
    }
    if (it.id === 'potion') { h.potions.push({ t: this.time + 15, rate: 10 }); it.n--; }
    else if (it.id === 'ward') { if (this.placeWard(h, x, y, true)) it.n--; }
    if (it.n <= 0) h.items[slot] = null;
  }
  placeWard(h, x, y, fromItem) {
    if (!this.canAct(h)) return false;
    if (!fromItem && h.trinket <= 0) return false;
    const d = Math.hypot(x - h.x, y - h.y); if (d > 600) { x = h.x + (x - h.x) / d * 600; y = h.y + (y - h.y) / d * 600; }
    const p = this.nav.nearestFree(x, y);
    const wards = [...this.units.values()].filter(u => u.kind === 'ward' && u.owner === h.id);
    if (wards.length >= 3) this.units.delete(wards[0].id);
    this.add({ kind: 'ward', team: h.team, x: p.x, y: p.y, r: 20, hp: 3, maxHp: 3, owner: h.id, expire: this.time + (fromItem ? 120 : 90) });
    if (!fromItem) { h.trinket--; if (h.trinketT <= this.time) h.trinketT = this.time + 100; }
    return true;
  }

  abilityCd(h, ab, rank) { return ab.cd[rank - 1] * 100 / (100 + (h.haste || 0)); }

  cast(h, slot, x, y, tid) {
    const H = D.HEROES[h.heroId]; const ab = H.abilities[slot]; if (!ab) return;
    const rank = h.ranks[slot]; if (!rank) return;
    if (h.cds[slot] > 0 || !this.canAct(h) || h.silT > 0) return;
    const cost = ab.mana[rank - 1]; if (h.mp < cost && H.base.mp > 0) return;
    if ((ab.type === 'dash' || ab.type === 'blink') && h.rootT > 0) return;
    if (!isFinite(x) || !isFinite(y)) { x = h.x; y = h.y; }
    // targeted abilities: require target, walk into range
    let tgt = null;
    if (ab.type === 'swap') {
      tgt = tid ? this.units.get(tid) : null;
      if (!tgt || tgt.kind !== 'hero' || tgt === h || tgt.dead || (tgt.team !== h.team && !this.targetable(tgt, h))) {
        let best = null, bd = 300; for (const a of this.heroes) if (a !== h && !a.dead && (a.team === h.team || this.targetable(a, h))) { const dd = Math.hypot(a.x - x, a.y - y); if (dd < bd) { bd = dd; best = a; } }
        tgt = best; if (!tgt) return;
      }
      if (dist(h, tgt) > ab.range + tgt.r + h.r) { h.order = { t: 'castTo', slot, id: tgt.id }; h.path = this.nav.path(h.x, h.y, tgt.x, tgt.y); return; }
    }
    if (ab.type === 'targeted' || ab.type === 'chain' || ab.type === 'fling') {
      tgt = tid ? this.units.get(tid) : null;
      if (ab.target === 'ally') {
        if (!tgt || tgt.team !== h.team || tgt.kind !== 'hero' || tgt.dead) {
          // nearest ally to cursor within range, else self
          let best = null, bd = 400; for (const a of this.heroes) if (a.team === h.team && !a.dead && a !== h) { const dd = Math.hypot(a.x - x, a.y - y); if (dd < bd) { bd = dd; best = a; } }
          tgt = best || h;
        }
      } else {
        if (!tgt || tgt.team === h.team || !this.targetable(tgt, h) || (ab.heroOnly && tgt.kind !== 'hero') || this.isStructure(tgt)) {
          let best = null, bd = 250; for (const u of this.units.values()) if (u.team !== h.team && !u.dead && this.targetable(u, h) && !this.isStructure(u) && u.kind !== 'ward' && (!ab.heroOnly || u.kind === 'hero')) { const dd = Math.hypot(u.x - x, u.y - y) - u.r; if (dd < bd) { bd = dd; best = u; } }
          tgt = best; if (!tgt) return;
        }
      }
      if (dist(h, tgt) > ab.range + tgt.r + h.r) { h.order = { t: 'castTo', slot, id: tgt.id }; h.path = this.nav.path(h.x, h.y, tgt.x, tgt.y); return; }
    }
    if (h.recallT >= 0) h.recallT = -1;
    h.windT = -1;
    h.mp -= cost; h.cds[slot] = this.abilityCd(h, ab, rank);
    if (h.order && h.order.t === 'castTo') h.order = null;
    // stealth breaks on cast (except stealth ability itself)
    if (!ab.stealth) h.buffs = h.buffs.filter(b => !b.stealth);
    this.doAbility(h, ab, rank, x, y, tgt, slot);
    if (H.passive.type === 'castHaste') for (const a of this.nearbyHeroes(h.team, h.x, h.y, 700)) this.addBuff(a, { id: 'castHaste', t: this.time + 2, ms: 0.15 });
    h.lastCast = this.time;
    if (H.passive.type === 'nthSpellStun') { h.spellCount = (h.spellCount || 0) + 1; if (h.spellCount % 3 === 0) { h.empowered = true; this.events.push({ e: 'fx', k: 'buff', id: h.id, c: '#4fc3f7' }); } }
    this.events.push({ e: 'cast', id: h.id, s: slot, hero: h.heroId, x: Math.round(x), y: Math.round(y), tx: tgt ? tgt.id : 0 });
  }

  doAbility(h, ab, rank, x, y, tgt, slot) {
    const R = rank - 1; const dx = x - h.x, dy = y - h.y; const dd = Math.hypot(dx, dy) || 1; const nx = dx / dd, ny = dy / dd;
    h.face = Math.atan2(ny, nx);
    switch (ab.type) {
      case 'skillshot': {
        this.projectiles.push({ id: this.nextId++, kind: 'skill', owner: h.id, team: h.team, x: h.x, y: h.y, vx: nx * ab.speed, vy: ny * ab.speed, range: ab.range, trav: 0, w: ab.width, ab, R, hit: new Set(), hero: h.heroId, slot });
        break;
      }
      case 'aoe_self': {
        for (const u of this.enemiesInRadius(h, h.x, h.y, ab.radius)) this.abilityHit(h, ab, R, u, slot);
        if (ab.selfShield) this.shield(h, ab.selfShield[R] + h.maxHp * 0.04, 3, h);
        this.events.push({ e: 'fx', k: 'ring', x: h.x, y: h.y, r: ab.radius, c: D.HEROES[h.heroId].color });
        break;
      }
      case 'aoe_ground': {
        let px = x, py = y; if (dd > ab.range) { px = h.x + nx * ab.range; py = h.y + ny * ab.range; }
        this.delayed.push({ at: this.time + ab.delay, x: px, y: py, r: ab.radius, src: h.id, ab, R, slot, team: h.team, hero: h.heroId });
        this.events.push({ e: 'fx', k: 'warn', x: px, y: py, r: ab.radius, d: ab.delay, c: D.HEROES[h.heroId].color, team: h.team });
        break;
      }
      case 'cone': {
        for (const u of this.enemiesInRadius(h, h.x, h.y, ab.range)) {
          const a = Math.atan2(u.y - h.y, u.x - h.x); let diff = Math.abs(a - h.face); if (diff > Math.PI) diff = 2 * Math.PI - diff;
          if (diff <= ab.angle / 2 || dist(u, h) < u.r + h.r) this.abilityHit(h, ab, R, u, slot);
        }
        this.events.push({ e: 'fx', k: 'cone', x: h.x, y: h.y, r: ab.range, a: h.face, w: ab.angle, c: D.HEROES[h.heroId].color });
        break;
      }
      case 'dash': {
        let ddx = nx, ddy = ny; if (ab.backward) { ddx = -nx; ddy = -ny; }
        const len = ab.backward ? ab.range : Math.min(dd, ab.range);
        if (ab.blastAtStart) { for (const u of this.enemiesInRadius(h, h.x + nx * 150, h.y + ny * 150, ab.blastAtStart)) this.abilityHit(h, ab, R, u, slot); this.events.push({ e: 'fx', k: 'ring', x: h.x + nx * 150, y: h.y + ny * 150, r: ab.blastAtStart, c: '#ffae42' }); }
        const end = this.dashEnd(h.x, h.y, ddx, ddy, ab.leap ? len : len);
        h.disp = { self: true, tx: end.x, ty: end.y, speed: ab.speed, ab, R, slot, leap: !!ab.leap, hitHeroStop: !!ab.stopOnHero, hitSet: new Set() };
        h.path = []; if (ab.resetAA) h.atkT = 0; if (ab.asBuff) this.addBuff(h, { id: 'dashAs', t: this.time + 2.5, as: ab.asBuff }); if (ab.passHit) h.disp.passHit = true;
        break;
      }
      case 'blink': {
        const len = Math.min(dd, ab.range); const p = this.nav.nearestFree(h.x + nx * len, h.y + ny * len);
        this.events.push({ e: 'fx', k: 'blink', x: h.x, y: h.y, x2: p.x, y2: p.y, c: D.HEROES[h.heroId].color });
        h.x = p.x; h.y = p.y; h.path = []; h.order = null;
        break;
      }
      case 'targeted': {
        if (ab.target === 'ally') {
          const hpow = 1;
          if (ab.dashTo && tgt !== h) { h.disp = { self: true, tid: tgt.id, speed: 1700, ab, R, slot, toTarget: true, ally: true, hitSet: new Set() }; h.path = []; break; }
          if (ab.dashTo) { this.shield(h, ab.shield[R] + (ab.shieldHp || 0) * h.maxHp, ab.dur || 3, h); break; }
          if (ab.heal) { this.heal(tgt, (ab.heal[R] + (ab.ap || 0) * h.ap) * hpow, true, h); if (ab.alsoSelf && tgt !== h) this.heal(h, (ab.heal[R] + (ab.ap || 0) * h.ap) * ab.alsoSelf, true, h); }
          if (ab.shield) this.shield(tgt, ab.shield[R] + (ab.ap || 0) * h.ap, ab.dur || 2.5, h);
          if (ab.msBuff) this.addBuff(tgt, { id: 'msBuff' + h.id, t: this.time + 2.5, ms: ab.msBuff });
          this.events.push({ e: 'fx', k: 'beam', id1: h.id, id2: tgt.id, c: D.HEROES[h.heroId].color });
        } else {
          if (ab.blinkTo) { const a = Math.atan2(h.y - tgt.y, h.x - tgt.x); const p = this.nav.nearestFree(tgt.x - Math.cos(a) * (tgt.r + 30), tgt.y - Math.sin(a) * (tgt.r + 30)); this.events.push({ e: 'fx', k: 'blink', x: h.x, y: h.y, x2: p.x, y2: p.y, c: D.HEROES[h.heroId].color }); h.x = p.x; h.y = p.y; h.path = []; }
          if (ab.dashTo) { h.disp = { self: true, tid: tgt.id, speed: 1600, ab, R, slot, toTarget: true, hitSet: new Set() }; h.path = []; break; }
          this.abilityHit(h, ab, R, tgt, slot);
          this.events.push({ e: 'fx', k: 'slash', x: tgt.x, y: tgt.y, c: D.HEROES[h.heroId].color });
          if (!ab.blinkTo && !ab.dashTo) this.events.push({ e: 'fx', k: 'beam', id1: h.id, id2: tgt.id, c: D.HEROES[h.heroId].color });
          if (h.order === null || (h.order && h.order.t !== 'attack')) { h.target = tgt.id; h.order = { t: 'attack', id: tgt.id }; }
        }
        break;
      }
      case 'chain': {
        let cur = tgt; const hit = new Set(); let prev = h; let mult = 1;
        for (let i = 0; i <= ab.bounces && cur; i++) {
          hit.add(cur.id); this.events.push({ e: 'fx', k: 'chain', id1: prev.id, id2: cur.id, c: '#9ee8ff' });
          this.abilityHit(h, ab, R, cur, slot, mult); mult *= ab.falloff; prev = cur;
          let nb = null, nd = ab.bounceRange; for (const u of this.enemiesInRadius(h, cur.x, cur.y, ab.bounceRange)) { if (hit.has(u.id) || u.kind === 'ward') continue; const d = dist(u, cur); if (d < nd && this.targetable(u, h)) { nd = d; nb = u; } }
          cur = nb;
        }
        break;
      }
      case 'swap': {
        const ox = h.x, oy = h.y;
        this.events.push({ e: 'fx', k: 'blink', x: ox, y: oy, x2: tgt.x, y2: tgt.y, c: '#9ee8ff' });
        h.x = tgt.x; h.y = tgt.y; tgt.x = ox; tgt.y = oy; h.path = []; tgt.path = []; tgt.windT = -1;
        if (tgt.team !== h.team) this.abilityHit(h, ab, R, tgt, slot);
        break;
      }
      case 'fling': {
        const a = Math.atan2(h.y - tgt.y, h.x - tgt.x);
        const p = this.dashEnd(h.x, h.y, Math.cos(a), Math.sin(a), 380);
        if (!this.isStructure(tgt) && !(tgt.kind === 'monster' && tgt.epic)) tgt.disp = { tx: p.x, ty: p.y, speed: 1400 };
        this.abilityHit(h, ab, R, tgt, slot);
        this.events.push({ e: 'fx', k: 'slash', x: tgt.x, y: tgt.y, c: D.HEROES[h.heroId].color });
        break;
      }
      case 'volley': {
        const base = Math.atan2(dy, dx);
        for (let i = 0; i < ab.count; i++) this.delayed.push({ at: this.time + i * ab.dur / ab.count, volley: true, src: h.id, ab, R, slot, ang: base + (Math.random() - 0.5) * ab.spread, team: h.team, hero: h.heroId });
        this.addBuff(h, { id: 'volley', t: this.time + ab.dur, ms: -0.3 });
        break;
      }
      case 'buff_self': {
        const b = { id: 'ab' + slot, t: this.time + ab.dur };
        if (ab.armor) b.armor = ab.armor[R]; if (ab.mr) b.mr = ab.mr[R]; if (ab.as) b.as = ab.as[R]; if (ab.ms) b.ms = ab.ms[R];
        if (ab.adFlat) b.adFlat = ab.adFlat[R]; if (ab.lifesteal) b.lifesteal = ab.lifesteal[R]; if (ab.stealth) b.stealth = true; if (ab.grow) b.grow = true;
        if (ab.auraDps) { b.auraDps = ab.auraDps[R] + (ab.auraBad || 0) * Math.max(0, h.ad - h.baseAd); b.auraSrc = h.id; }
        this.addBuff(h, b);
        if (ab.shield) this.shield(h, ab.shield[R] + (ab.shieldHp || 0) * h.maxHp + (ab.shieldAp || 0) * h.ap, ab.dur, h);
        if (ab.allyMs) for (const a of this.nearbyHeroes(h.team, h.x, h.y, 900)) if (a !== h) this.addBuff(a, { id: 'allyMs' + h.id, t: this.time + ab.dur, ms: ab.allyMs });
        this.events.push({ e: 'fx', k: 'buff', id: h.id, c: D.HEROES[h.heroId].color });
        break;
      }
      case 'zone': {
        let px = x, py = y; if (ab.range && dd > ab.range) { px = h.x + nx * ab.range; py = h.y + ny * ab.range; }
        if (!ab.enemy && ab.healPs) { /* centered on caster target point */ }
        this.zones.push({ id: this.nextId++, x: px, y: py, r: ab.radius, until: this.time + ab.dur, src: h.id, team: h.team, ab, R, tickT: 0, hero: h.heroId, slot });
        break;
      }
      case 'trap': {
        let px = x, py = y; if (dd > ab.range) { px = h.x + nx * ab.range; py = h.y + ny * ab.range; }
        const mine = this.traps.filter(t => t.src === h.id); if (mine.length >= ab.maxTraps) this.traps.splice(this.traps.indexOf(mine[0]), 1);
        this.traps.push({ id: this.nextId++, x: px, y: py, r: ab.radius, src: h.id, team: h.team, ab, R, armT: this.time + 0.8, until: this.time + 90, slot });
        break;
      }
      case 'barrage': {
        let px = x, py = y; if (dd > ab.range) { px = h.x + nx * ab.range; py = h.y + ny * ab.range; }
        for (let i = 0; i < ab.shells; i++) {
          const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * ab.radius;
          const sx = px + Math.cos(a) * r, sy = py + Math.sin(a) * r; const at = this.time + 0.4 + i * ab.dur / ab.shells;
          this.delayed.push({ at, x: sx, y: sy, r: ab.shellR, src: h.id, ab, R, slot, team: h.team, hero: h.heroId, shell: true });
          this.events.push({ e: 'fx', k: 'warn', x: sx, y: sy, r: ab.shellR, d: at - this.time, c: '#ffae42', team: h.team });
        }
        this.events.push({ e: 'fx', k: 'zoneMark', x: px, y: py, r: ab.radius, d: ab.dur + 0.4, c: '#ffae42' });
        break;
      }
      case 'undying': {
        for (const a of this.heroes) if (a.team === h.team && !a.dead && Math.hypot(a.x - h.x, a.y - h.y) < ab.radius) { this.heal(a, ab.heal[R] + ab.ap * h.ap, true, h); a.undyingT = this.time + ab.dur[R]; this.events.push({ e: 'fx', k: 'buff', id: a.id, c: '#ffe08a' }); }
        this.events.push({ e: 'fx', k: 'ring', x: h.x, y: h.y, r: ab.radius, c: '#ffe08a' });
        break;
      }
      case 'global_heal': {
        for (const a of this.heroes) if (a.team === h.team && !a.dead) { this.heal(a, ab.heal[R] + ab.ap * h.ap, true, h); this.events.push({ e: 'fx', k: 'buff', id: a.id, c: '#fff2b0' }); }
        for (const u of this.enemiesInRadius(h, h.x, h.y, ab.radius)) this.abilityHit(h, ab, R, u, slot);
        this.events.push({ e: 'fx', k: 'ring', x: h.x, y: h.y, r: ab.radius, c: '#fff2b0' });
        break;
      }
    }
  }
  dashEnd(x, y, nx, ny, len) {
    let ex = x, ey = y;
    for (let d = 0; d <= len; d += 25) { const px = x + nx * d, py = y + ny * d; if (this.nav.isBlockedPt(px, py, 25)) break; ex = px; ey = py; }
    return { x: ex, y: ey };
  }
  enemiesInRadius(src, x, y, r) {
    const out = [];
    for (const u of this.units.values()) {
      if (u.dead || u.team === src.team || u.kind === 'ward' || this.isStructure(u)) continue;
      if (Math.hypot(u.x - x, u.y - y) <= r + u.r) out.push(u);
    }
    return out;
  }
  abilityHit(h, ab, R, u, slot, mult = 1) {
    if (u.dead) return;
    let dmg = 0;
    if (ab.dmg) dmg = ab.dmg[R] + (ab.ad || 0) * h.ad + (ab.bad || 0) * Math.max(0, h.ad - (h.baseAd || h.ad)) + (ab.ap || 0) * h.ap;
    if (ab.missingHp) dmg += (u.maxHp - u.hp) * ab.missingHp;
    dmg *= mult;
    if (ab.pull) {
      const a = Math.atan2(u.y - h.y, u.x - h.x); const tx = h.x + Math.cos(a) * (h.r + u.r + 20), ty = h.y + Math.sin(a) * (h.r + u.r + 20);
      if (!(u.kind === 'monster' && u.epic) && !this.isStructure(u)) u.disp = { tx, ty, speed: 1600 };
      this.events.push({ e: 'fx', k: 'chain', id1: h.id, id2: u.id, c: '#9ad' });
    }
    if (ab.pullCenter && !this.isStructure(u)) { const d = this.delayed.find(q => q.ab === ab); }
    if (ab.knockback && !this.isStructure(u) && !(u.kind === 'monster' && u.epic)) { const a = Math.atan2(u.y - h.y, u.x - h.x); const p = this.dashEnd(u.x, u.y, Math.cos(a), Math.sin(a), ab.knockback); u.disp = { tx: p.x, ty: p.y, speed: 1500 }; this.interrupt(u); }
    if (ab.taunt) { u.tauntT = ab.taunt[R]; u.tauntBy = h.id; if (u.kind !== 'hero') u.target = h.id; this.interrupt(u); }
    if (ab.mark) { u.markT = this.time + ab.markDur; u.markPct = ab.mark[R]; u.markTeam = h.team; this.events.push({ e: 'fx', k: 'buff', id: u.id, c: '#e05a9a' }); }
    if (h.empowered && u.kind === 'hero') { h.empowered = false; this.stun(u, 0.75); this.events.push({ e: 'fx', k: 'ring', x: u.x, y: u.y, r: 120, c: '#4fc3f7' }); }
    if (ab.stun) this.stun(u, ab.stun);
    if (ab.knockup) this.knockup(u, ab.knockup);
    if (ab.root) this.root(u, ab.root[R] || ab.root[0]);
    if (ab.slow) this.addSlow(u, ab.slow[0], ab.slow[1]);
    if (dmg > 0) {
      const opt = { spell: true }; if (ab.resetOnKill) opt.resetSlot = slot;
      const dealt = this.damage(h, u, dmg, ab.magic ? 'magic' : 'phys', opt);
      if (ab.healPct && u.kind === 'hero') this.heal(h, dealt * ab.healPct);
      if (ab.healPct && u.kind !== 'hero') this.heal(h, dealt * ab.healPct * 0.25, false);
      const P = D.HEROES[h.heroId].passive;
      if (P.type === 'spellBurn' && !u.dead && !this.isStructure(u)) u.burn = { t: this.time + 3, dps: Math.min(u.kind === 'monster' ? 40 : 999, u.maxHp * P.pct / 3), src: h.id, tick: 0 };
      if (this.hasItemFlag(h, 'spellSlow') && !u.dead) this.addSlow(u, 0.2, 1);
    }
  }

  castSpell(h, slot, x, y, tid) {
    const id = h.spells[slot]; const S = D.SPELLS[id]; if (!S) return;
    if (id === 'cleanse') { if (h.dead || h.spellCd[slot] > 0) return; h.stunT = 0; h.rootT = 0; h.slows = []; h.silT = 0; h.spellCd[slot] = S.cd; this.events.push({ e: 'fx', k: 'buff', id: h.id, c: '#fff' }); return; }
    if (!this.canAct(h)) return;
    if (id === 'smite') {
      if (h.smiteCharges <= 0) return;
      let t = tid ? this.units.get(tid) : null;
      if (!t || (t.kind !== 'monster' && t.kind !== 'minion') || t.team === h.team) { let bd = 300; for (const u of this.units.values()) if ((u.kind === 'monster' || (u.kind === 'minion' && u.team !== h.team)) && !u.dead) { const d = Math.hypot(u.x - x, u.y - y); if (d < bd) { bd = d; t = u; } } }
      if (!t || dist(h, t) > S.range + t.r + h.r) return;
      h.smiteCharges--; if (h.smiteRecharge <= this.time) h.smiteRecharge = this.time + S.rechargeTime;
      this.events.push({ e: 'fx', k: 'smite', id1: h.id, id2: t.id });
      this.damage(h, t, 600 + h.level * 20, 'true', {});
      if (!h.dead) this.heal(h, 60 + h.maxHp * 0.05);
      return;
    }
    if (h.spellCd[slot] > 0) return;
    if (id === 'blink') {
      const dx = x - h.x, dy = y - h.y, d = Math.hypot(dx, dy) || 1; const len = Math.min(d, S.range);
      const p = this.nav.nearestFree(h.x + dx / d * len, h.y + dy / d * len);
      this.events.push({ e: 'fx', k: 'blink', x: h.x, y: h.y, x2: p.x, y2: p.y, c: '#ffe066' });
      h.x = p.x; h.y = p.y; h.path = []; h.windT = -1;
      if (h.order && h.order.t === 'move') h.order = null;
    } else if (id === 'heal') {
      let ally = null, bd = 850; for (const a of this.heroes) if (a.team === h.team && a !== h && !a.dead) { const d = dist(a, h); if (d < bd) { bd = d; ally = a; } }
      const amt = 80 + h.level * 15; this.heal(h, amt); this.addBuff(h, { id: 'healms', t: this.time + 1, ms: 0.3 });
      if (ally) { this.heal(ally, amt); this.addBuff(ally, { id: 'healms', t: this.time + 1, ms: 0.3 }); }
      this.events.push({ e: 'fx', k: 'buff', id: h.id, c: '#7f7' });
    } else if (id === 'burn') {
      let t = tid ? this.units.get(tid) : null;
      if (!t || t.kind !== 'hero' || t.team === h.team) { let bd = 300; for (const u of this.heroes) if (u.team !== h.team && !u.dead && this.targetable(u, h)) { const d = Math.hypot(u.x - x, u.y - y); if (d < bd) { bd = d; t = u; } } }
      if (!t || dist(h, t) > S.range + 80) return;
      t.ignite = { t: this.time + 5, dps: (70 + 20 * h.level) / 5, src: h.id, tick: 0 }; t.dmgBy[h.id] = this.time;
      this.events.push({ e: 'fx', k: 'beam', id1: h.id, id2: t.id, c: '#ff6a00' });
    } else if (id === 'haste') { this.addBuff(h, { id: 'ghost', t: this.time + 10, ms: 0.24 }); this.events.push({ e: 'fx', k: 'buff', id: h.id, c: '#9cf' }); }
    else if (id === 'barrier') { this.shield(h, 105 + 20 * h.level, 2.5); this.events.push({ e: 'fx', k: 'buff', id: h.id, c: '#ffd' }); }
    else if (id === 'teleport') {
      // nearest allied structure/minion to cursor
      let best = null, bd = 1e9; for (const u of this.units.values()) if (u.team === h.team && !u.dead && (u.kind === 'tower' || u.kind === 'minion' || u.kind === 'ward')) { const d = Math.hypot(u.x - x, u.y - y); if (d < bd) { bd = d; best = u; } }
      if (!best) return; h.tpT = 0; h.tpTarget = best.id; h.path = []; h.order = null;
    }
    h.spellCd[slot] = S.cd;
  }

  // ------------------------------------------------- vision
  computeVision() {
    this.vis = { 0: new Set(), 1: new Set() };
    const brushes = this.terrain.brush;
    const brushOf = (u) => { for (let i = 0; i < brushes.length; i++) if (Math.hypot(u.x - brushes[i].x, u.y - brushes[i].y) < brushes[i].r) return i; return -1; };
    const srcs = { 0: [], 1: [] };
    for (const u of this.units.values()) {
      u._brush = brushOf(u);
      if (u.dead || u.team > 1) continue;
      let r = 0;
      if (u.kind === 'hero') r = 1250; else if (u.kind === 'minion') r = 850; else if (u.kind === 'tower') r = 1100; else if (u.kind === 'ward') r = 900; else if (u.kind === 'nexus' || u.kind === 'inhib') r = 1000;
      if (r) srcs[u.team].push({ x: u.x, y: u.y, r, b: u._brush, hero: u.kind === 'hero' });
    }
    for (const team of [0, 1]) {
      const f = D.FOUNTAIN[team]; srcs[team].push({ x: f.x, y: f.y, r: 1300, b: -1 });
      for (const z of this.zones) if (z.team === team) srcs[team].push({ x: z.x, y: z.y, r: z.r, b: -1 });
    }
    this.visionSrcs = srcs;
    for (const u of this.units.values()) {
      for (const team of [0, 1]) {
        if (u.team === team || this.isStructure(u)) { this.vis[team].add(u.id); continue; }
        if (u.dead) continue;
        const stealth = u.buffs.some(b => b.stealth) || u.kind === 'ward';
        let seen = false;
        for (const s of srcs[team]) {
          const d = Math.hypot(u.x - s.x, u.y - s.y); if (d > s.r) continue;
          if (stealth && !(d < (u.kind === 'ward' ? 0 : 250) && s.hero)) continue;
          if (u._brush >= 0 && u.revealT <= this.time && s.b !== u._brush && d > 200) continue;
          seen = true; break;
        }
        if (!seen && u.markT > this.time && u.markTeam === team) seen = true;
        if (seen) this.vis[team].add(u.id);
      }
    }
    // titan revealed always visible when fought? keep normal
  }
  visibleTo(u, team) { return this.vis ? this.vis[team].has(u.id) : true; }

  // ------------------------------------------------- main tick
  tick(dt) {
    if (this.over) return;
    this.time += dt; this.tickN++;
    if (this.time >= this.nextWave) { if (this.time >= 1500 && !this.awakened) { this.awakened = true; this.events.push({ e: 'awaken' }); } this.spawnWave(); this.nextWave += 30; }
    this.spawnCamps();
    if (this.time >= 2400 && !this.warned50) { this.warned50 = true; this.events.push({ e: 'timewarn' }); }
    if (this.time >= 2700) { // time limit decision
      const tw = [0, 1].map(t => [...this.units.values()].filter(u => (u.kind === 'tower' || u.kind === 'inhib') && u.team !== t && u.dead).length);
      const w = tw[0] !== tw[1] ? (tw[0] > tw[1] ? 0 : 1) : (this.kills[0] >= this.kills[1] ? 0 : 1);
      const nx = [...this.units.values()].find(u => u.kind === 'nexus' && u.team !== w); if (nx) { this.events.push({ e: 'timeup' }); this.kill(nx, null, {}); } return;
    }
    if (this.tickN % 3 === 0) this.computeVision(); else if (!this.vis) this.computeVision();
    // passive gold
    if (this.time > 25) for (const h of this.heroes) { h.gold += 2.0 * dt; h.totalGold += 2.0 * dt; }
    // bots think
    for (const h of this.heroes) if (h.bot && (this.tickN + h.id) % 6 === 0) AI.think(this, h);
    for (const u of [...this.units.values()]) this.updateUnit(u, dt);
    this.updateProjectiles(dt);
    this.updateDelayed();
    this.updateZones(dt);
    this.updateTraps();
    // inhib respawn
    for (const u of this.units.values()) if (u.kind === 'inhib' && u.dead && this.time >= u.respawnAt) { u.dead = false; u.hp = u.maxHp; this.events.push({ e: 'inhibUp', team: u.team, lane: u.lane }); }
    // minion separation
    if (this.tickN % 2 === 0) this.separate();
  }

  separate() {
    const arr = [...this.units.values()].filter(u => !u.dead && (u.kind === 'minion' || u.kind === 'hero' || u.kind === 'monster') && !u.disp);
    const grid = new Map(); const C = 150;
    for (const u of arr) { const k = Math.floor(u.x / C) * 1000 + Math.floor(u.y / C); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(u); }
    for (const u of arr) {
      if (u.kind === 'hero') continue;
      const gx = Math.floor(u.x / C), gy = Math.floor(u.y / C);
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const o of grid.get((gx + a) * 1000 + gy + b) || []) {
        if (o === u) continue; const dx = u.x - o.x, dy = u.y - o.y; const d = Math.hypot(dx, dy); const min = (u.r + o.r) * 0.8;
        if (d < min && d > 0.01) { const push = (min - d) * 0.3; u.x += dx / d * push; u.y += dy / d * push; }
        else if (d <= 0.01) { u.x += Math.random() - 0.5; }
      }
      this.nav.resolve(u);
    }
  }

  updateUnit(u, dt) {
    // timers
    if (u.tauntT > 0) u.tauntT -= dt; if (u.stunT > 0) u.stunT -= dt; if (u.rootT > 0) u.rootT -= dt; if (u.silT > 0) u.silT -= dt; if (u.airT > 0) u.airT -= dt;
    if (u.slows.length) u.slows = u.slows.filter(s => s.t > this.time);
    if (u.shields.length) u.shields = u.shields.filter(s => s.t > this.time);
    if (u.buffs.length) { const n = u.buffs.length; u.buffs = u.buffs.filter(b => b.t > this.time); if (u.buffs.length !== n && u.kind === 'hero') this.recalc(u); }
    if (u.atkT > 0) u.atkT -= dt;
    if (u.kind === 'ward') { if (this.time > u.expire) this.units.delete(u.id); return; }
    if (u.dead) { if (u.kind === 'hero') this.updateDeadHero(u); return; }
    // DoTs
    if (u.burn && u.burn.t > this.time) { u.burn.tick += dt; if (u.burn.tick >= 0.5) { u.burn.tick -= 0.5; this.damage(this.units.get(u.burn.src), u, u.burn.dps * 0.5, 'magic'); if (u.dead) return; } }
    if (u.ignite && u.ignite.t > this.time) { u.ignite.tick += dt; if (u.ignite.tick >= 0.5) { u.ignite.tick -= 0.5; this.damage(this.units.get(u.ignite.src), u, u.ignite.dps * 0.5, 'true'); if (u.dead) return; } }
    if (u.crimsonBurn && u.crimsonBurn.t > this.time) { u.crimsonBurn.tick += dt; if (u.crimsonBurn.tick >= 0.5) { u.crimsonBurn.tick -= 0.5; this.damage(this.units.get(u.crimsonBurn.src), u, u.crimsonBurn.dps * 0.5, 'true'); if (u.dead) return; } }
    // aura dps (thorne W)
    for (const b of u.buffs) if (b.auraDps) { b.tick = (b.tick || 0) + dt; if (b.tick >= 0.5) { b.tick -= 0.5; for (const e of this.enemiesInRadius(u, u.x, u.y, 300)) this.damage(u, e, b.auraDps * 0.5 + u.maxHp * 0.002, 'magic', { spell: true }); } }
    // displacement
    if (u.disp) { this.updateDisp(u, dt); return; }
    if (u.kind === 'hero') this.updateHero(u, dt);
    else if (u.kind === 'minion') this.updateMinion(u, dt);
    else if (u.kind === 'tower') this.updateTower(u, dt);
    else if (u.kind === 'monster') this.updateMonster(u, dt);
  }

  updateDisp(u, dt) {
    const d = u.disp;
    let tx = d.tx, ty = d.ty;
    if (d.toTarget) { const t = this.units.get(d.tid); if (!t || t.dead) { u.disp = null; return; } tx = t.x; ty = t.y; if (dist(u, t) <= u.r + t.r + 20) { u.disp = null;
      if (d.ally) { const sh = d.ab.shield[d.R] + (d.ab.shieldHp || 0) * u.maxHp; this.shield(u, sh, d.ab.dur || 3, u); this.shield(t, sh, d.ab.dur || 3, u); this.events.push({ e: 'fx', k: 'buff', id: t.id, c: D.HEROES[u.heroId].color }); return; }
      if (d.ab.land) { for (const e of this.enemiesInRadius(u, t.x, t.y, d.ab.land)) if (e !== t) this.abilityHit(u, d.ab, d.R, e, d.slot, 0.6); this.events.push({ e: 'fx', k: 'blast', x: t.x, y: t.y, r: d.ab.land, c: D.HEROES[u.heroId].color }); }
      this.abilityHit(u, d.ab, d.R, t, d.slot); this.events.push({ e: 'fx', k: 'slash', x: t.x, y: t.y, c: D.HEROES[u.heroId].color }); u.target = t.id; u.order = { t: 'attack', id: t.id }; return; } }
    const dx = tx - u.x, dy = ty - u.y, dd = Math.hypot(dx, dy); const step = d.speed * dt;
    if (d.passHit) for (const e of this.enemiesInRadius(u, u.x, u.y, u.r + 40)) if (!d.hitSet.has(e.id)) { d.hitSet.add(e.id); this.abilityHit(u, d.ab, d.R, e, d.slot); }
    if (d.hitHeroStop) {
      for (const e of this.heroes) if (e.team !== u.team && !e.dead && dist(e, u) < e.r + u.r + 10) { u.disp = null; this.abilityHit(u, d.ab, d.R, e, d.slot); this.events.push({ e: 'fx', k: 'ring', x: e.x, y: e.y, r: 120, c: D.HEROES[u.heroId].color }); return; }
      for (const e of this.enemiesInRadius(u, u.x, u.y, u.r + 10)) if (!d.hitSet.has(e.id) && e.kind !== 'hero') { d.hitSet.add(e.id); this.abilityHit(u, d.ab, d.R, e, d.slot, 0.5); }
    }
    if (dd <= step || dd < 1) {
      u.x = tx; u.y = ty; const was = u.disp; u.disp = null; this.nav.resolve(u);
      if (was.self && was.ab && was.ab.land) { for (const e of this.enemiesInRadius(u, u.x, u.y, was.ab.land)) this.abilityHit(u, was.ab, was.R, e, was.slot); this.events.push({ e: 'fx', k: 'ring', x: u.x, y: u.y, r: was.ab.land, c: D.HEROES[u.heroId].color }); }
      if (was.self && was.ab && was.ab.stopOnHero === undefined && !was.ab.land && was.ab.dmg && !was.toTarget && !was.ab.blastAtStart && !was.passHit) { for (const e of this.enemiesInRadius(u, u.x, u.y, 150)) this.abilityHit(u, was.ab, was.R, e, was.slot); }
      if (u.kind === 'hero' && u.order && u.order.t === 'move') u.path = this.nav.path(u.x, u.y, u.order.x, u.order.y);
      return;
    }
    u.x += dx / dd * step; u.y += dy / dd * step;
    if (!d.leap && !d.self) this.nav.resolve(u);
  }

  updateDeadHero(h) {
    if (this.time >= h.respawnT) {
      const f = D.FOUNTAIN[h.team]; h.dead = false; h.x = f.x + (Math.random() - 0.5) * 150; h.y = f.y + (Math.random() - 0.5) * 150;
      this.recalc(h); h.hp = h.maxHp; h.mp = h.maxMp; h.path = []; h.order = null; h.target = null; h.stunT = h.rootT = h.airT = h.silT = 0; h.burn = null; h.ignite = null; h.crimsonBurn = null;
      this.events.push({ e: 'respawn', id: h.id });
    }
    this.cooldowns(h, 1 / D.TICK);
  }
  cooldowns(h, dt) {
    for (let i = 0; i < 4; i++) if (h.cds[i] > 0) h.cds[i] = Math.max(0, h.cds[i] - dt);
    for (let i = 0; i < 2; i++) if (h.spellCd[i] > 0) h.spellCd[i] = Math.max(0, h.spellCd[i] - dt);
    if (h.smiteCharges < 2 && this.time >= h.smiteRecharge) { h.smiteCharges++; if (h.smiteCharges < 2) h.smiteRecharge = this.time + D.SPELLS.smite.rechargeTime; }
    if (h.trinket < 2 && this.time >= h.trinketT) { h.trinket++; if (h.trinket < 2) h.trinketT = this.time + 100; }
  }

  updateHero(h, dt) {
    this.cooldowns(h, dt);
    const H = D.HEROES[h.heroId];
    // regen
    const f = D.FOUNTAIN[h.team]; const inFountain = Math.hypot(h.x - f.x, h.y - f.y) < D.FOUNTAIN_R;
    let hpR = (H.base.hp * 0.0015 + h.level * 0.15 + this.itemStat(h, 'hp5') / 5 * 5) * dt;
    let mpR = (H.base.mp * 0.002 + h.level * 0.12 + this.itemStat(h, 'mp5')) * dt;
    if (h.buffs.some(b => b.mpRegen)) mpR += h.maxMp * 0.01 * dt;
    if (inFountain) { hpR += h.maxHp * 0.12 * dt; mpR += h.maxMp * 0.12 * dt; }
    for (const p of h.potions) if (p.t > this.time) hpR += p.rate * dt;
    h.potions = h.potions.filter(p => p.t > this.time);
    if (H.passive.type === 'auraRegen') for (const a of this.nearbyHeroes(h.team, h.x, h.y, 700)) this.heal(a, (1 + h.level * 0.4) * dt, false);
    this.heal(h, hpR, false); if (h.maxMp) h.mp = Math.min(h.maxMp, h.mp + mpR);
    // enemy fountain laser
    const ef = D.FOUNTAIN[1 - h.team]; if (Math.hypot(h.x - ef.x, h.y - ef.y) < D.FOUNTAIN_R + 40) this.damage(null, h, 1500 * dt, 'true');
    if (h.dead) return;
    // passive: ooc shield
    if (this.hasItemFlag(h, 'burnAura') && (this.tickN % 15) === 0) for (const e of this.enemiesInRadius(h, h.x, h.y, 350)) this.damage(h, e, (15 + h.maxHp * 0.01) * (e.kind === 'minion' || e.kind === 'monster' ? 1.5 : 1) * 0.5, 'magic', { aura: true });
    if (H.passive.type === 'oocShield' && this.time - h.lastCombat > 6 && !h.shields.some(s => s.ooc)) h.shields.push({ amt: h.maxHp * H.passive.pct, t: 1e9, ooc: true });
    if (H.passive.type === 'asStack' && h.asStacks && this.time > h.asStackT) { h.asStacks = 0; this.recalc(h); }
    // recall
    if (h.recallT >= 0) {
      h.recallT += dt; const need = this.teamBuffs[h.team].titanT > this.time ? 4 : 8;
      if (h.recallT >= need) { h.recallT = -1; h.x = f.x; h.y = f.y; h.path = []; h.order = null; this.events.push({ e: 'recalled', id: h.id }); }
      return;
    }
    if (h.tpT >= 0) {
      h.tpT += dt; const t = this.units.get(h.tpTarget);
      if (!t || t.dead) { h.tpT = -1; return; }
      if (h.tpT >= 4) { h.tpT = -1; const p = this.nav.nearestFree(t.x + 80, t.y + 80); h.x = p.x; h.y = p.y; this.events.push({ e: 'fx', k: 'blink', x: p.x, y: p.y, x2: p.x, y2: p.y, c: '#c6f' }); }
      return;
    }
    if (!this.canAct(h)) return;
    if (h.tauntT > 0) { const t = this.units.get(h.tauntBy); if (t && !t.dead) { if (!this.tryAttack(h, t, dt) && h.rootT <= 0) { h.path = [{ x: t.x, y: t.y }]; this.followPath(h, dt); } return; } }
    // execute order
    const o = h.order;
    if (o && o.t === 'castTo') {
      const t = this.units.get(o.id); if (!t || t.dead || !this.targetable(t, h)) { h.order = null; return; }
      const ab = H.abilities[o.slot];
      if (dist(h, t) <= ab.range + t.r + h.r) { h.order = null; this.cast(h, o.slot, t.x, t.y, t.id); return; }
      if (this.tickN % 10 === 0) h.path = this.nav.path(h.x, h.y, t.x, t.y);
      this.followPath(h, dt); return;
    }
    if (o && o.t === 'amove') {
      // acquire nearest enemy within range+250
      const t = this.acquire(h, h.range + 300, true);
      if (t) { h.target = t.id; } else h.target = null;
    }
    if (o && o.t === 'attack') h.target = o.id;
    if (h.target) {
      const t = this.units.get(h.target);
      if (!t || t.dead || !this.targetable(t, h) || t.team === h.team) { h.target = null; if (o && o.t === 'attack') { h.order = null; } return; }
      if (this.tryAttack(h, t, dt)) return;
      // chase
      if (h.rootT > 0) return;
      if (!h.chaseT || this.time - h.chaseT > 0.25) { h.chaseT = this.time; h.path = this.nav.path(h.x, h.y, t.x, t.y); }
      this.followPath(h, dt); return;
    }
    if (h.windT >= 0) { this.tryAttack(h, null, dt); }
    if (o && (o.t === 'move' || o.t === 'amove')) { if (!this.followPath(h, dt)) { if (o.t === 'move' || o.t === 'amove') h.order = null; } }
  }

  acquire(u, range, heroPref) {
    let best = null, bs = 1e9;
    for (const e of this.units.values()) {
      if (e.dead || e.team === u.team || e.kind === 'trap') continue;
      if (e.team === 2 && u.kind !== 'hero') continue;
      if (this.invulnerable(e)) continue;
      if (u.team < 2 && !this.visibleTo(e, u.team)) continue;
      const d = dist(u, e) - e.r; if (d > range) continue;
      let s = d; if (heroPref && e.kind === 'hero') s -= 200; if (this.isStructure(e)) s += 300;
      if (s < bs) { bs = s; best = e; }
    }
    return best;
  }

  followPath(u, dt) {
    if (!this.canMove(u)) return true;
    if (!u.path || !u.path.length) return false;
    const ms = this.moveSpeed(u) * dt; let left = ms;
    while (left > 0 && u.path.length) {
      const p = u.path[0]; const dx = p.x - u.x, dy = p.y - u.y; const d = Math.hypot(dx, dy);
      if (d <= left) { u.x = p.x; u.y = p.y; left -= d; u.path.shift(); }
      else { u.x += dx / d * left; u.y += dy / d * left; u.face = Math.atan2(dy, dx); left = 0; }
    }
    const ox = u._px, oy = u._py; this.nav.resolve(u);
    // stuck detection: barely moved while having a path -> re-path from a free spot
    const moved = ox === undefined ? ms : Math.hypot(u.x - ox, u.y - oy);
    u._px = u.x; u._py = u.y;
    if (u.path.length && moved < ms * 0.25) {
      u.stuckT = (u.stuckT || 0) + dt;
      if (u.stuckT > 0.5) {
        const goal = u.path[u.path.length - 1]; const f = this.nav.nearestFree(u.x, u.y);
        if (Math.hypot(f.x - u.x, f.y - u.y) > 1) { u.x = f.x; u.y = f.y; }
        u.path = this.nav.path(u.x, u.y, goal.x, goal.y);
        if (u.stuckT > 3) { u.path = []; u.order = null; u.stuckT = 0; }
      }
    } else u.stuckT = 0;
    u.windT = -1;
    return u.path.length > 0;
  }

  // returns true if in range (attacking)
  tryAttack(u, t, dt) {
    if (u.windT >= 0) {
      // winding up
      const tt = this.units.get(u.windTarget);
      u.windT -= dt;
      if (!tt || tt.dead) { u.windT = -1; return false; }
      if (u.windT <= 0) { u.windT = -1; this.fireAttack(u, tt); }
      return true;
    }
    if (!t) return false;
    const inRange = dist(u, t) <= u.range + t.r + u.r * 0.5;
    if (!inRange) return false;
    u.face = Math.atan2(t.y - u.y, t.x - u.x); u.path = [];
    if (u.atkT <= 0 && this.canAct(u)) {
      const period = 1 / u.as; u.atkT = period; u.windT = Math.min(0.35, period * 0.3); u.windTarget = t.id;
      this.events.push({ e: 'atk', id: u.id, tx: t.id });
    }
    return true;
  }

  fireAttack(u, t) {
    if (u.kind === 'hero') u.buffs = u.buffs.filter(b => !b.stealth);
    u.revealT = this.time + 1.5;
    let dmg = u.ad; let crit = false;
    if (u.kind === 'hero') {
      const H = D.HEROES[u.heroId];
      if (Math.random() < (u.crit || 0)) { crit = true; dmg *= 1.75 + (u.items.some(i => i && D.ITEMS[i.id].critBonus) ? 0.35 : 0); }
      if (H.passive.type === 'nthHit') { u.nthCount++; if (u.nthCount >= H.passive.n) { u.nthCount = 0; dmg += H.passive.base + H.passive.perLvl * u.level; this.events.push({ e: 'fx', k: 'slash', x: t.x, y: t.y, c: H.color }); } }
      if (H.passive.type === 'execute' && !this.isStructure(t)) dmg += (t.maxHp - t.hp) * H.passive.pct * (t.kind === 'monster' ? 0.3 : 1);
      if (H.passive.type === 'rage') dmg *= 1 + (1 - u.hp / u.maxHp) * 0.4;
      if (H.passive.type === 'asStack') { u.asStacks = Math.min(H.passive.max, u.asStacks + 1); u.asStackT = this.time + 4; this.recalc(u); }
    }
    if (u.kind === 'tower') {
      if (t.kind === 'hero') { u.heat = (u.lastTgt === t.id ? Math.min(2.5, (u.heat || 1) + 0.4) : 1); dmg = (u.ad + this.time / 60 * 4) * u.heat * (u.tier >= 3 ? 1.1 : 1); }
      else if (t.kind === 'minion') dmg = t.type === 'siege' ? t.maxHp * 0.14 : t.type === 'super' ? t.maxHp * 0.07 : t.maxHp * (t.type === 'melee' ? 0.45 : 0.7);
      u.lastTgt = t.id;
    }
    const ranged = u.kind === 'tower' || u.ranged || (u.kind === 'monster' && u.ranged);
    if (ranged) {
      const spd = u.kind === 'tower' ? 1300 : u.kind === 'hero' ? D.HEROES[u.heroId].projSpeed : 1100;
      this.projectiles.push({ id: this.nextId++, kind: 'atk', owner: u.id, team: u.team, x: u.x, y: u.y, tid: t.id, speed: spd, dmg, crit, src: u.kind, hero: u.heroId });
    } else this.landAttack(u, t, dmg, crit);
  }
  landAttack(u, t, dmg, crit) {
    if (!t || t.dead) return;
    if (u.kind === 'hero' && u.buffs.some(b => b.burnAtk) && !this.isStructure(t)) { t.crimsonBurn = { t: this.time + 3, dps: 8 + u.level * 2, src: u.id, tick: 0 }; this.addSlow(t, 0.1, 1); }
    if (u.kind === 'hero' && t.kind === 'ward') { t.hp -= 1; if (t.hp <= 0) this.kill(t, u); return; }
    this.damage(u, t, dmg, u.kind === 'tower' && t.kind === 'hero' ? 'phys' : 'phys', { attack: true, crit });
  }

  updateProjectiles(dt) {
    const keep = [];
    for (const p of this.projectiles) {
      if (p.kind === 'atk') {
        const t = this.units.get(p.tid); const src = this.units.get(p.owner);
        if (!t || t.dead) continue;
        const dx = t.x - p.x, dy = t.y - p.y, d = Math.hypot(dx, dy); const step = p.speed * dt;
        if (d <= step + t.r * 0.5) { this.landAttack(src || { kind: p.src, team: p.team, buffs: [], ad: p.dmg, id: p.owner }, t, p.dmg, p.crit); continue; }
        p.x += dx / d * step; p.y += dy / d * step; keep.push(p);
      } else {
        const step = Math.hypot(p.vx, p.vy) * dt; const n = Math.ceil(step / 40); let done = false;
        const src = this.units.get(p.owner);
        for (let i = 0; i < n && !done; i++) {
          p.x += p.vx * dt / n; p.y += p.vy * dt / n; p.trav += step / n;
          for (const u of this.units.values()) {
            if (u.dead || u.team === p.team || p.hit.has(u.id) || this.isStructure(u) || u.kind === 'ward') continue;
            if (p.ab.heroOnly && u.kind !== 'hero') continue;
            if (Math.hypot(u.x - p.x, u.y - p.y) > u.r + p.w / 2) continue;
            p.hit.add(u.id);
            if (src) {
              if (p.ab.explode) { for (const e of this.enemiesInRadius(src, p.x, p.y, p.ab.explode)) this.abilityHit(src, p.ab, p.R, e, p.slot); this.events.push({ e: 'fx', k: 'ring', x: p.x, y: p.y, r: p.ab.explode, c: D.HEROES[p.hero].color }); }
              else this.abilityHit(src, p.ab, p.R, u, p.slot, p.ab.pierce ? Math.max(0.6, 1 - (p.hit.size - 1) * 0.1) : 1);
            }
            if (!p.ab.pierce) { done = true; break; }
          }
          if (p.trav >= p.range && p.ab.boomerang && !p.back) { p.back = true; p.hit = new Set(); p.trav = 0; p.range = 99999; }
          if (p.back && src) { const ddx = src.x - p.x, ddy = src.y - p.y, dd2 = Math.hypot(ddx, ddy); const sp = Math.hypot(p.vx, p.vy); p.vx = ddx / dd2 * sp; p.vy = ddy / dd2 * sp; if (dd2 < 60) { done = true; break; } }
          if (p.back && !src) { done = true; break; }
          if (p.trav >= p.range) { done = true; if (p.ab.explode && src) { for (const e of this.enemiesInRadius(src, p.x, p.y, p.ab.explode)) this.abilityHit(src, p.ab, p.R, e, p.slot); this.events.push({ e: 'fx', k: 'ring', x: p.x, y: p.y, r: p.ab.explode, c: D.HEROES[p.hero].color }); } }
          if (p.x < 0 || p.y < 0 || p.x > D.MAP_W || p.y > D.MAP_H) done = true;
        }
        if (!done) keep.push(p);
      }
    }
    this.projectiles = keep;
  }
  updateDelayed() {
    const keep = [];
    for (const q of this.delayed) {
      if (this.time < q.at) { keep.push(q); continue; }
      const src = this.units.get(q.src); if (!src) continue;
      if (q.volley) { if (src.dead) continue; this.projectiles.push({ id: this.nextId++, kind: 'skill', owner: src.id, team: src.team, x: src.x, y: src.y, vx: Math.cos(q.ang) * q.ab.speed, vy: Math.sin(q.ang) * q.ab.speed, range: q.ab.range, trav: 0, w: q.ab.width, ab: q.ab, R: q.R, hit: new Set(), hero: q.hero, slot: q.slot }); continue; }
      const targets = this.enemiesInRadius(src, q.x, q.y, q.r);
      for (const u of targets) {
        if (q.ab.pullCenter && !(u.kind === 'monster' && u.epic)) { u.x = q.x + (u.x - q.x) * 0.15; u.y = q.y + (u.y - q.y) * 0.15; this.nav.resolve(u); }
        this.abilityHit(src, q.ab, q.R, u, q.slot);
      }
      this.events.push({ e: 'fx', k: q.shell ? 'boom' : 'blast', x: q.x, y: q.y, r: q.r, c: D.HEROES[q.hero].color, hero: q.hero, slot: q.slot });
    }
    this.delayed = keep;
  }
  updateZones(dt) {
    this.zones = this.zones.filter(z => z.until > this.time);
    for (const z of this.zones) {
      z.tickT -= dt; if (z.tickT > 0) continue; z.tickT = 0.5;
      const src = this.units.get(z.src); if (!src) continue;
      const ab = z.ab;
      if (ab.healPs) for (const a of this.nearbyHeroes(z.team, z.x, z.y, z.r)) this.heal(a, (ab.healPs[z.R] + ab.ap * src.ap) * 0.5, true, src);
      for (const e of this.enemiesInRadius(src, z.x, z.y, z.r)) {
        if (ab.slow) this.addSlow(e, ab.slow[0], 0.6);
        if (ab.dps) this.damage(src, e, (ab.dps[z.R] + ab.ap * src.ap) * 0.5, 'magic', { spell: true });
      }
    }
  }
  updateTraps() {
    this.traps = this.traps.filter(t => t.until > this.time);
    const keep = [];
    for (const t of this.traps) {
      if (this.time < t.armT) { keep.push(t); continue; }
      const src = this.units.get(t.src);
      const victim = this.heroes.find(h => h.team !== t.team && !h.dead && Math.hypot(h.x - t.x, h.y - t.y) < t.r + h.r);
      if (victim && src) { this.abilityHit(src, t.ab, t.R, victim, t.slot); victim.revealT = this.time + 3; this.events.push({ e: 'fx', k: 'ring', x: t.x, y: t.y, r: 140, c: '#ffae42' }); continue; }
      keep.push(t);
    }
    this.traps = keep;
  }

  updateMinion(m, dt) {
    if (m.delay > 0) { m.delay -= dt; return; }
    if (!this.canAct(m)) return;
    // target selection
    let t = m.target ? this.units.get(m.target) : null;
    if (m.tauntT > 0 && t && !t.dead) { if (!this.tryAttack(m, t, dt) && m.rootT <= 0) { const dx = t.x - m.x, dy = t.y - m.y, d = Math.hypot(dx, dy) || 1; m.x += dx / d * m.ms * dt; m.y += dy / d * m.ms * dt; } return; }
    if (t && (t.dead || dist(m, t) > 900 || this.invulnerable(t))) t = null;
    if (!m.retargetT || this.time > m.retargetT) {
      m.retargetT = this.time + 0.5;
      // call for help: enemy hero attacking our hero nearby
      let help = null;
      for (const h of this.heroes) if (h.team !== m.team && !h.dead && h.aggroT > this.time && dist(h, m) < 700 && this.visibleTo(h, m.team)) { help = h; break; }
      if (help) t = help;
      else if (!t || t.kind === 'hero') {
        let best = null, bs = 1e9;
        for (const e of this.units.values()) {
          if (e.dead || e.team === m.team || e.team === 2 || e.kind === 'ward' || e.kind === 'trap') continue;
          if (this.invulnerable(e)) continue;
          if (!this.visibleTo(e, m.team)) continue;
          const d = dist(m, e); if (d > 700) continue;
          const pri = e.kind === 'minion' ? 0 : this.isStructure(e) ? 300 : 500;
          if (d + pri < bs) { bs = d + pri; best = e; }
        }
        t = best;
      }
      m.target = t ? t.id : null;
    }
    if (t) {
      if (this.tryAttack(m, t, dt)) return;
      // move toward target
      const dx = t.x - m.x, dy = t.y - m.y, d = Math.hypot(dx, dy);
      const step = this.moveSpeed(m) * dt; if (m.rootT <= 0) { m.x += dx / d * step; m.y += dy / d * step; this.nav.resolve(m); }
      return;
    }
    if (m.windT >= 0) { this.tryAttack(m, null, dt); return; }
    // follow lane
    const wp = m.path[m.wp]; if (!wp) return;
    const dx = wp[0] - m.x, dy = wp[1] - m.y, d = Math.hypot(dx, dy);
    if (d < 60) { if (m.wp < m.path.length - 1) m.wp++; else { m.target = null; } return; }
    // check if passed waypoint (closer to next)
    const step = this.moveSpeed(m) * dt; if (m.rootT <= 0) { m.x += dx / d * step; m.y += dy / d * step; }
  }

  updateTower(u, dt) {
    let t = u.target ? this.units.get(u.target) : null;
    const inR = (e) => e && !e.dead && dist(u, e) <= u.range + e.r && e.team !== u.team && e.team !== 2;
    // hero diving: hero hitting an allied hero in range takes priority
    for (const h of this.heroes) if (h.team !== u.team && !h.dead && h.aggroT > this.time && inR(h) && this.visibleTo(h, u.team)) {
      const victimNear = this.heroes.some(a => a.team === u.team && !a.dead && a.lastHeroCombat > this.time - 1 && dist(a, u) < u.range + 200);
      if (victimNear) { t = h; break; }
    }
    if (!inR(t) || (t.kind === 'hero' && !this.visibleTo(t, u.team))) {
      t = null; let bs = 1e9;
      for (const e of this.units.values()) {
        if (!inR(e) || e.kind === 'ward' || e.kind === 'trap' || this.isStructure(e)) continue;
        if (!this.visibleTo(e, u.team)) continue;
        const s = dist(u, e) + (e.kind === 'hero' ? 2000 : 0);
        if (s < bs) { bs = s; t = e; }
      }
    }
    u.target = t ? t.id : null;
    if (t) this.tryAttack(u, t, dt); else if (u.windT >= 0) this.tryAttack(u, null, dt); else u.heat = 1;
  }

  updateMonster(m, dt) {
    const dHome = Math.hypot(m.x - m.home.x, m.y - m.home.y);
    if (m.returning) {
      const dx = m.home.x - m.x, dy = m.home.y - m.y; const d = Math.hypot(dx, dy); const step = 500 * dt;
      m.hp = Math.min(m.maxHp, m.hp + m.maxHp * 0.3 * dt);
      if (d <= step) { m.x = m.home.x; m.y = m.home.y; m.returning = false; m.hp = m.maxHp; m.target = null; } else { m.x += dx / d * step; m.y += dy / d * step; }
      return;
    }
    // aggro: whoever damaged it
    if (!m.target && m.lastHitBy && this.time - m.lastCombat < 0.5) { const a = this.units.get(m.lastHitBy); if (a && a.kind === 'hero') { m.target = a.id; const camp = this.camps.find(c => c.id === m.camp); if (camp) for (const id of camp.alive) { const o = this.units.get(id); if (o && !o.target) o.target = a.id; } } }
    let t = m.target ? this.units.get(m.target) : null;
    if (t && (t.dead || dHome > (m.epic ? 1100 : 850))) {
      // switch to other nearby attacker
      const alt = this.heroes.find(h => !h.dead && m.dmgBy[h.id] && this.time - m.dmgBy[h.id] < 3 && Math.hypot(h.x - m.home.x, h.y - m.home.y) < 700);
      if (alt && !t.dead === false) { m.target = alt.id; t = alt; }
      else { m.target = null; m.returning = true; return; }
    }
    if (!t) { if (m.hp < m.maxHp && this.time - m.lastCombat > 4) m.hp = Math.min(m.maxHp, m.hp + m.maxHp * 0.05 * dt); return; }
    if (m.epic === 'drake' || m.epic === 'titan') {
      // epic: area slam every few attacks
      m.slamT = (m.slamT || 0) - dt;
      if (m.slamT <= 0) { m.slamT = 6; for (const h of this.heroes) if (!h.dead && dist(h, m) < 450) { this.damage(m, h, m.ad * 0.8, 'magic'); if (m.epic === 'titan') this.knockup(h, 0.5); } this.events.push({ e: 'fx', k: 'ring', x: m.x, y: m.y, r: 450, c: m.epic === 'titan' ? '#a040ff' : '#ff8030' }); }
    }
    if (this.tryAttack(m, t, dt)) return;
    if (!this.canMove(m)) return;
    const dx = t.x - m.x, dy = t.y - m.y, d = Math.hypot(dx, dy); const step = m.ms * dt;
    m.x += dx / d * step; m.y += dy / d * step; this.nav.resolve(m);
  }

  // ------------------------------------------------- snapshots
  snapshot(team, pid) {
    const ents = [];
    for (const u of this.units.values()) {
      if (u.kind === 'tower' || u.kind === 'inhib' || u.kind === 'nexus') { ents.push([u.id, u.kind[0] === 'n' ? 'N' : u.kind === 'tower' ? 'T' : 'I', u.team, Math.round(u.x), Math.round(u.y), Math.round(u.hp), u.maxHp, u.dead ? 1 : 0, this.invulnerable(u) ? 1 : 0, u.target || 0, u.tier || 0]); continue; }
      if (!this.vis[team].has(u.id)) continue;
      if (u.kind === 'hero') {
        if (u.dead) continue;
        let fl = 0; if (u.stunT > 0) fl |= 1; if (u.airT > 0) fl |= 2; if (u.rootT > 0) fl |= 4; if (u.slows.length) fl |= 8; if (u.buffs.some(b => b.stealth)) fl |= 16; if (u.recallT >= 0) fl |= 32; if (u.buffs.some(b => b.grow)) fl |= 64; if (u.tpT >= 0) fl |= 128; if (u.shields.length) fl |= 256; if (u.windT >= 0) fl |= 512; if (u.buffs.some(b => b.auraDps)) fl |= 1024; if (u.disp) fl |= 2048; if (u.tauntT > 0) fl |= 4096; if (u.markT > this.time) fl |= 8192; if (u.empowered) fl |= 16384; if (u.undyingT > this.time) fl |= 32768; if (u.stasisT > this.time) fl |= 65536;
        const sh = u.shields.reduce((s, x) => s + x.amt, 0);
        ents.push([u.id, 'h', u.team, Math.round(u.x), Math.round(u.y), Math.round(u.hp), Math.round(u.maxHp), Math.round(u.mp), Math.round(u.maxMp), u.level, u.heroId, u.name, fl, Math.round(sh), +(u.face || 0).toFixed(2), u.recallT >= 0 ? +(u.recallT).toFixed(1) : -1, u.target || 0]);
      } else if (u.kind === 'minion') ents.push([u.id, 'm', u.team, Math.round(u.x), Math.round(u.y), Math.round(u.hp), Math.round(u.maxHp), u.type, u.windT >= 0 ? 1 : 0, u.target || 0]);
      else if (u.kind === 'monster') ents.push([u.id, 'j', 2, Math.round(u.x), Math.round(u.y), Math.round(u.hp), Math.round(u.maxHp), u.mtype, u.big ? 1 : 0, u.r]);
      else if (u.kind === 'ward') ents.push([u.id, 'w', u.team, Math.round(u.x), Math.round(u.y), Math.round(u.expire - this.time)]);
    }
    const proj = [];
    for (const p of this.projectiles) {
      const own = p.team === team; if (!own && !this.pointVisible(team, p.x, p.y)) continue;
      if (p.kind === 'atk') proj.push([p.id, 0, Math.round(p.x), Math.round(p.y), p.src === 'tower' ? 'tower' : p.hero || p.src, p.team]);
      else proj.push([p.id, 1, Math.round(p.x), Math.round(p.y), p.hero, p.team, +Math.atan2(p.vy, p.vx).toFixed(2), p.w, p.slot]);
    }
    const zones = this.zones.map(z => [z.id, Math.round(z.x), Math.round(z.y), z.r, z.hero, z.team, z.slot]);
    const traps = this.traps.filter(t => t.team === team).map(t => [t.id, Math.round(t.x), Math.round(t.y), t.r]);
    return { t: +this.time.toFixed(2), e: ents, p: proj, z: zones, tr: traps };
  }
  pointVisible(team, x, y) { for (const s of this.visionSrcs[team]) if (Math.hypot(x - s.x, y - s.y) < s.r) return true; return false; }
  privateState(h) {
    if (h.undo && h.undo.length && !this.inShop(h)) h.undo = [];
    if (h.undo && h.undo.length) { const u = h.undo[h.undo.length - 1]; if (u.gold === h.gold && u.items.every((x, i) => (x && x.id + x.n) === (h.items[i] && h.items[i].id + h.items[i].n))) h.undo.pop(); }
    const st = (n) => Math.round(n);
    return {
      id: h.id, hero: h.heroId, team: h.team, gold: Math.floor(h.gold), lvl: h.level, xp: Math.round(h.xp), xpNext: D.XP_TABLE[h.level] || 0, xpPrev: D.XP_TABLE[h.level - 1] || 0, pts: h.points,
      ranks: h.ranks, cds: h.cds.map(c => +c.toFixed(1)), cdMax: D.HEROES[h.heroId].abilities.map((ab, i) => h.ranks[i] ? +this.abilityCd(h, ab, h.ranks[i]).toFixed(1) : 0),
      spells: h.spells, scd: h.spellCd.map(c => Math.ceil(c)), smite: h.smiteCharges, trinket: h.trinket, trinketT: Math.max(0, Math.ceil(h.trinketT - this.time)),
      items: h.items.map(x => x && x.cdT > this.time ? { ...x, cdl: Math.ceil(x.cdT - this.time) } : x), undo: (h.undo || []).length, stats: { ad: st(h.ad), ap: st(h.ap), armor: st(h.armor), mr: st(h.mr), as: +h.as.toFixed(2), ms: st(this.moveSpeed(h)), crit: Math.round(h.crit * 100), haste: st(h.haste), ls: Math.round(h.lifesteal * 100) },
      cs: h.cs, dead: h.dead, respawn: h.dead ? Math.ceil(h.respawnT - this.time) : 0, recap: h.dead ? h.recap : null, recall: h.recallT, tp: h.tpT, inShop: this.inShop(h),
      buffs: h.buffs.filter(b => b.id === 'azure' || b.id === 'crimson').map(b => [b.id, Math.ceil(b.t - this.time)]),
      x: Math.round(h.x), y: Math.round(h.y), hp: st(h.hp), maxHp: st(h.maxHp), mp: st(h.mp), maxMp: st(h.maxMp), shield: st(h.shields.reduce((s, x) => s + x.amt, 0)),
      cc: h.stunT > 0 || h.airT > 0 ? '기절' : h.rootT > 0 ? '속박' : h.slows.length ? '둔화' : '',
    };
  }
  scoreboard() {
    return {
      heroes: this.heroes.map(h => ({ id: h.id, name: h.name, hero: h.heroId, team: h.team, k: h.k, d: h.d, a: h.a, cs: h.cs, lvl: h.level, items: h.items.map(i => i ? i.id : null), dead: h.dead, respawn: h.dead ? Math.ceil(h.respawnT - this.time) : 0, bot: h.bot, gold: Math.round(h.totalGold), spells: h.spells })),
      kills: this.kills, drake: [this.teamBuffs[0].drake, this.teamBuffs[1].drake], dk: [this.teamBuffs[0].dk, this.teamBuffs[1].dk], nextDrake: this.nextDrake, titan: [Math.max(0, Math.ceil(this.teamBuffs[0].titanT - this.time)), Math.max(0, Math.ceil(this.teamBuffs[1].titanT - this.time))],
      towers: [0, 1].map(t => [...this.units.values()].filter(u => u.kind === 'tower' && u.team !== t && u.dead).length),
      camps: this.camps.map(c => [c.id, c.alive.length ? 0 : Math.max(0, Math.ceil(c.spawnAt - this.time))]),
    };
  }
}
Game.TERRAIN = TERRAIN;
module.exports = Game;
