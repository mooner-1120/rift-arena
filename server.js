// HTTP + Socket.IO server: lobby & rooms
const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const D = require('./shared/data');
const Game = require('./server/game');

const app = express();
app.use(express.static(path.join(__dirname, 'public')));
app.use('/shared', express.static(path.join(__dirname, 'shared')));
app.get('/terrain.json', (req, res) => res.json(Game.TERRAIN));
app.get('/health', (req, res) => res.send('ok'));
const server = http.createServer(app);
const io = new Server(server, { perMessageDeflate: false, pingInterval: 10000, pingTimeout: 20000 });

const ROLES = ['top', 'jungle', 'mid', 'bot', 'support'];
const BOT_NAMES = ['봇 알파', '봇 베타', '봇 감마', '봇 델타', '봇 엡실론', '봇 제타', '봇 에타', '봇 세타', '봇 이오타', '봇 카파'];
const rooms = new Map();

function getRoom(code) {
  if (!rooms.has(code)) rooms.set(code, { code, players: [], game: null, loop: null, chat: [], fill: true, diff: 'normal' });
  return rooms.get(code);
}
function lobbyState(room) {
  return { code: room.code, inGame: !!room.game, fill: room.fill, diff: room.diff, players: room.players.map(p => ({ id: p.id, name: p.name, team: p.team, hero: p.hero, spells: p.spells, lane: p.lane, rune: p.rune || 'march', ban: p.ban || null, host: p.id === room.players[0]?.id, online: p.online })) };
}
function sendLobby(room) { io.to(room.code).emit('lobby', lobbyState(room)); }

function startGame(room) {
  const ps = room.players.map(p => ({ id: p.id, name: p.name, team: p.team, hero: p.hero || null, spells: p.spells, lane: p.lane, rune: p.rune, bot: false }));
  // assign heroes and lanes
  for (const team of [0, 1]) {
    const mine = ps.filter(p => p.team === team);
    const used = new Set(mine.map(p => p.hero).filter(Boolean)); for (const p of room.players) if (p.ban) used.add(p.ban);
    const lanesUsed = new Set();
    for (const p of mine) { if (p.lane && !lanesUsed.has(p.lane)) lanesUsed.add(p.lane); else p.lane = null; }
    for (const p of mine) if (!p.lane) { p.lane = ROLES.find(r => !lanesUsed.has(r)) || 'mid'; lanesUsed.add(p.lane); }
    for (const p of mine) if (!p.hero) { p.hero = D.HERO_IDS.filter(h => !used.has(h))[Math.floor(Math.random() * (D.HERO_IDS.length - used.size))] || 'brakka'; used.add(p.hero); }
    if (room.fill) {
      let n = mine.length; let bi = team * 5;
      while (n < 5) {
        const lane = ROLES.find(r => !lanesUsed.has(r)) || 'mid'; lanesUsed.add(lane);
        const pref = { top: ['brakka', 'korr', 'tork', 'grim', 'hael', 'borun', 'zell', 'dor'], jungle: ['thorne', 'korr', 'vesh', 'tork', 'baku', 'sira', 'ur'], mid: ['orin', 'nyx', 'vesh', 'rook', 'seren', 'pell', 'elo', 'sira', 'osa'], bot: ['lyra', 'yana', 'rook', 'hana', 'miro'], support: ['sela', 'mira', 'grim', 'teo', 'borun', 'lumen', 'dor'] }[lane].slice().sort(() => Math.random() - 0.5);
        const avail = D.HERO_IDS.filter(h => !used.has(h));
        const hero = pref.find(h => !used.has(h)) || avail[Math.floor(Math.random() * avail.length)];
        used.add(hero);
        const spells = lane === 'jungle' ? ['blink', 'smite'] : lane === 'support' ? ['blink', 'heal'] : lane === 'top' ? ['blink', 'teleport'] : lane === 'bot' ? ['blink', 'heal'] : ['blink', 'burn'];
        const rune = { '탱커': 'bulwark', '서포터': 'bulwark', '암살자': 'burst', '메이지': 'burst', '정글러': 'gale' }[D.HEROES[hero].role] || 'march';
        ps.push({ id: 'bot' + team + n, name: BOT_NAMES[bi++ % 10], team, hero, spells, lane, rune, bot: true });
        n++;
      }
    }
  }
  if (room.tutorial) ps.push({ id: 'tutbot', name: '훈련 상대', team: 1, hero: 'sela', spells: ['heal', 'barrier'], lane: 'mid', bot: true, passive: true });
  const game = new Game(ps, { tutorial: !!room.tutorial, diff: room.diff, onEnd: (w) => endGame(room, w), fastStart: process.env.FAST === '1' });
  room.game = game;
  const byPid = new Map(game.heroes.map(h => [h.pid, h]));
  room.byPid = byPid;
  io.to(room.code).emit('start', { heroes: game.heroes.map(h => ({ id: h.id, pid: h.pid, name: h.name, hero: h.heroId, team: h.team, lane: h.lane, bot: h.bot })), tutorial: !!room.tutorial });
  let n = 0; const dt = 1 / D.TICK;
  room.loop = setInterval(() => {
    try {
      game.tick(dt); n++;
      if (n % 2 === 0) broadcast(room);
      if (n % 30 === 0) io.to(room.code).emit('score', game.scoreboard());
    } catch (e) { console.error('tick error', e); }
  }, 1000 / D.TICK);
}

function broadcast(room) {
  const game = room.game; if (!game) return;
  const snaps = { 0: game.snapshot(0), 1: game.snapshot(1) };
  const evs = game.events; game.events = [];
  const evFor = { 0: [], 1: [] };
  for (const e of evs) for (const t of [0, 1]) {
    if (e.id !== undefined && e.e !== 'lvl' && e.e !== 'respawn' && e.e !== 'recalled') { const u = game.units.get(e.id); if (u && u.team !== t && !game.vis[t].has(u.id) && e.e !== 'kill') continue; }
    if (e.e === 'fx' && e.x !== undefined && e.k !== 'warn' && !game.pointVisible(t, e.x, e.y)) continue;
    if (e.e === 'fx' && e.k === 'warn' && e.team !== t && !game.pointVisible(t, e.x, e.y)) continue;
    if (e.e === 'gold' || e.e === 'buy') { const h = game.units.get(e.pid); if (!h || h.team !== t) continue; }
    evFor[t].push(e);
  }
  for (const p of room.players) {
    if (!p.online) continue;
    const h = room.byPid.get(p.id); if (!h) continue;
    const sock = io.sockets.sockets.get(p.sid); if (!sock) continue;
    sock.emit('s', { ...snaps[h.team], me: game.privateState(h), ev: evFor[h.team].filter(e => e.e !== 'gold' || e.pid === h.id) });
  }
  // spectators
  for (const sid of room.spectators || []) { const sock = io.sockets.sockets.get(sid); if (sock) sock.emit('s', { ...snaps[0], ev: evFor[0] }); }
}

function endGame(room, winner) {
  io.to(room.code).emit('end', { winner, score: room.game.scoreboard() });
  setTimeout(() => {
    clearInterval(room.loop); room.loop = null; room.game = null; room.byPid = null; room.ff = null;
    room.players = room.players.filter(p => p.online);
    sendLobby(room);
  }, 12000);
}

io.on('connection', (sock) => {
  let room = null; let me = null;
  sock.on('join', ({ name, code }) => {
    name = String(name || '소환사').slice(0, 14) || '소환사'; code = String(code || 'main').slice(0, 20).toLowerCase() || 'main';
    room = getRoom(code); sock.join(code);
    // reconnect by name
    let p = room.players.find(x => x.name === name && !x.online);
    if (p) { p.sid = sock.id; p.online = true; const oldId = p.id; me = p; if (room.game) { const h = room.byPid.get(oldId); if (h) { h.bot = false; } } }
    else {
      if (room.game) {
        // take over a bot hero (team with fewer humans first)
        const humans = (t) => room.players.filter(x => x.online && x.team === t).length;
        const bots = room.game.heroes.filter(h => h.bot && !room.players.some(x => x.id === h.pid && x.online)).sort((a, b) => humans(a.team) - humans(b.team));
        const hb = bots[0];
        if (!hb) { room.spectators = room.spectators || []; room.spectators.push(sock.id); sock.emit('spectate', { msg: '게임 진행 중 — 관전 모드' }); sendLobby(room); return; }
        room.players = room.players.filter(x => x.id !== hb.pid);
        me = { id: hb.pid, sid: sock.id, name, team: hb.team, hero: hb.heroId, spells: hb.spells, lane: hb.lane, online: true };
        room.players.push(me); hb.bot = false; hb.name = name;
        sock.emit('me', { id: me.id }); sendLobby(room);
        const g = room.game; sock.emit('start', { heroes: g.heroes.map(h => ({ id: h.id, pid: h.pid, name: h.name, hero: h.heroId, team: h.team, lane: h.lane, bot: h.bot })) });
        io.to(room.code).emit('chat', { name: '시스템', team: hb.team, text: `${name} 님이 ${D.HEROES[hb.heroId].name}(봇)을 이어받았습니다.`, all: true });
        return;
      }
      if (room.players.length >= 10) { sock.emit('err', '방이 가득 찼습니다.'); return; }
      const t0 = room.players.filter(x => x.team === 0).length, t1 = room.players.filter(x => x.team === 1).length;
      me = { id: sock.id, sid: sock.id, name, team: t0 <= t1 ? 0 : 1, hero: null, spells: ['blink', 'heal'], lane: null, online: true };
      room.players.push(me);
    }
    sock.emit('me', { id: me.id });
    sendLobby(room);
    if (room.game) {
      const g = room.game;
      sock.emit('start', { heroes: g.heroes.map(h => ({ id: h.id, pid: h.pid, name: h.name, hero: h.heroId, team: h.team, lane: h.lane, bot: h.bot })) });
    }
  });
  sock.on('tutorial', ({ name, hero }) => {
    name = String(name || '소환사').slice(0, 14) || '소환사';
    const code = 'tut-' + Math.random().toString(36).slice(2, 8);
    room = getRoom(code); sock.join(code); room.fill = false; room.tutorial = true;
    me = { id: sock.id, sid: sock.id, name, team: 0, hero: D.HEROES[hero] ? hero : 'lyra', spells: ['blink', 'heal'], lane: 'mid', online: true };
    room.players.push(me); sock.emit('me', { id: me.id });
    startGame(room);
  });
  sock.on('pick', (d) => {
    if (!room || !me || room.game) return;
    if (d.team === 0 || d.team === 1) { if (room.players.filter(x => x.team === d.team && x !== me).length < 5) me.team = d.team; }
    const banned = new Set(room.players.map(x => x.ban).filter(Boolean));
    if (d.ban === null || (D.HEROES[d.ban] && !room.players.some(x => x.hero === d.ban && x !== me))) { me.ban = d.ban; if (me.ban && me.hero === me.ban) me.hero = null; }
    if (d.hero === null || D.HEROES[d.hero]) { if (d.hero && banned.has(d.hero)) {} else if (!d.hero || !room.players.some(x => x !== me && x.team === me.team && x.hero === d.hero)) me.hero = d.hero; }
    if (Array.isArray(d.spells) && d.spells.length === 2 && d.spells.every(s => D.SPELLS[s]) && d.spells[0] !== d.spells[1]) me.spells = d.spells;
    if (d.lane === null || ROLES.includes(d.lane)) me.lane = d.lane;
    if (D.RUNES[d.rune]) me.rune = d.rune;
    // team change may conflict hero
    if (me.hero && room.players.some(x => x !== me && x.team === me.team && x.hero === me.hero)) me.hero = null;
    sendLobby(room);
  });
  sock.on('diff', (v) => { if (room && me && room.players[0] === me && ['easy', 'normal', 'hard'].includes(v)) { room.diff = v; sendLobby(room); } });
  sock.on('fill', (v) => { if (room && me && room.players[0] === me) { room.fill = !!v; sendLobby(room); } });
  sock.on('start', () => { if (room && me && !room.game && room.players[0] === me) startGame(room); });
  sock.on('o', (o) => {
    if (!room || !room.game || !me) return; const h = room.byPid.get(me.id); if (!h || !o || typeof o !== 'object') return;
    try { room.game.order(h, o); } catch (e) { console.error(e); }
  });
  sock.on('chat', (msg) => {
    if (!room || !me) return; msg = String(msg).slice(0, 120); if (!msg.trim()) return;
    if (room.game && (msg === '/ff' || msg === '/항복')) {
      const g = room.game; if (g.time < (process.env.FF_MIN !== undefined ? +process.env.FF_MIN : 600)) { io.to(me.sid).emit('chat', { name: '시스템', team: me.team, text: '항복은 10분 이후 가능합니다.', all: true }); return; }
      room.ff = room.ff || { 0: new Set(), 1: new Set() }; room.ff[me.team].add(me.id);
      const voters = room.players.filter(p => p.online && p.team === me.team);
      const botsOnTeam = g.heroes.filter(h => h.team === me.team && h.bot).length;
      const lostT = (t) => [...g.units.values()].filter(u => u.kind === 'tower' && u.team === t && u.dead).length;
      const botsYes = lostT(me.team) > lostT(1 - me.team) || process.env.FF_MIN === '0' ? botsOnTeam : 0;
      const yesHumans = voters.filter(p => room.ff[me.team].has(p.id)).length;
      const total = voters.length + botsOnTeam; const yes = yesHumans + botsYes;
      for (const p of voters) io.to(p.sid).emit('chat', { name: '시스템', team: me.team, text: `항복 투표: ${yes}/${total} 찬성${botsOnTeam ? ` (봇 ${botsOnTeam}명은 포탑 열세일 때만 찬성)` : ''} (/ff 로 투표)`, all: false });
      if (yes >= Math.ceil(total * 0.7)) { const nx = [...g.units.values()].find(u => u.kind === 'nexus' && u.team === me.team); if (nx) g.kill(nx, null, {}); }
      return;
    }
    const all = msg.startsWith('/all ');
    const text = all ? msg.slice(5) : msg;
    const payload = { name: me.name, team: me.team, text, all: all || !room.game };
    for (const p of room.players) { if (!p.online) continue; if (!payload.all && p.team !== me.team) continue; io.to(p.sid).emit('chat', payload); }
  });
  sock.on('ping2', (t, cb) => { if (typeof cb === 'function') cb(t); });
  sock.on('leave', () => { sock.data.leaving = true; sock.disconnect(true); });
  sock.on('disconnect', () => {
    if (!room) return;
    if (room.spectators) room.spectators = room.spectators.filter(s => s !== sock.id);
    if (!me) return;
    me.online = false;
    if (room.game) { const h = room.byPid.get(me.id); if (h) h.bot = true; }
    else room.players = room.players.filter(p => p !== me);
    if (!room.players.some(p => p.online)) {
      // no human players left: end the game (short grace so a page refresh can rejoin)
      const r = room;
      setTimeout(() => { if (r.players.some(p => p.online)) return; if (r.loop) clearInterval(r.loop); r.loop = null; r.game = null; for (const sid of (r.spectators || [])) io.to(sid).emit('err', '플레이어가 모두 나가 게임이 종료되었습니다.'); rooms.delete(r.code); }, sock.data.leaving || r.tutorial ? 0 : 10000);
    }
    sendLobby(room);
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log('MOBA server on :' + PORT));
