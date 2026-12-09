/* global io, GD */
(() => {
  const D = GD;
  const $ = (id) => document.getElementById(id);
  const TEAMC = ['#3d8bff', '#ff4b4b', '#e0a040'];
  const sock = io({ transports: ['websocket', 'polling'] });
  const AB_ICON = { chain: '⚡', swap: '🔁', fling: '🤾', volley: '🌸', skillshot: '➶', aoe_self: '◎', aoe_ground: '✸', cone: '◭', dash: '➤', blink: '⇝', targeted: '✦', buff_self: '▲', zone: '◌', trap: '⊗', barrage: '☄', global_heal: '✚' };
  const ABICON_OVR = { miro: ['🏹', '🪤', '↩', '🌧'], lumen: ['🔗', '✨', '🌼', '🏮'], dor: ['🔨', '🔔', '🔥', '🌋'], zell: ['🌀', '👣', '💃', '🗡'], osa: ['🔗', '🧲', '🔄', '☄'], ur: ['🦷', '🐺', '🌨', '❄'], hael: ['🔱', '🧊', '⛸', '❄'], pell: ['🧪', '☁', '💨', '☣'], hana: ['🍃', '🌬', '💫', '🌪'], borun: ['🌋', '🧱', '🤼', '🦶'], sira: ['🌘', '🌀', '🌑', '🌕'], teo: ['🎵', '🔔', '🤫', '⛪'], baku: ['🦷', '🦎', '🌊', '🐊'], elo: ['⌛', '💥', '⏩', '⏸'], brakka: ['🪨', '🛡', '🐂', '🌋'], vesh: ['🗡', '🌫', '👤', '💀'], lyra: ['➶', '💨', '🌀', '⭐'], orin: ['🔥', '🌋', '❄', '☄'], sela: ['⛓', '💧', '🛡', '🌊'], korr: ['🪓', '📣', '🦘', '😡'], nyx: ['🔮', '🌑', '✴', '🕳'], thorne: ['🌿', '🌵', '🍃', '🐺'], rook: ['💣', '⊗', '💥', '☄'], mira: ['✨', '💫', '🌟', '🌅'], seren: ['⚡', '🌀', '🔁', '⛈'], grim: ['🛡', '😤', '🏃', '💢'], yana: ['🪃', '🎯', '💨', '🌸'], tork: ['🌪', '🤾', '💥', '🔨'] };
  const SPELL_ICON = { blink: '⚡', heal: '💚', burn: '🔥', haste: '👟', barrier: '🛡', smite: '🔱', teleport: '🌀', cleanse: '💠' };
  const LANE_NAMES = { top: '탑', jungle: '정글', mid: '미드', bot: '바텀', support: '서포터' };

  let myPid = null, lobby = null, myLobby = null;
  let terrain = null;
  fetch('/terrain.json').then(r => r.json()).then(t => { terrain = t; buildWalls(); buildMinimapBg(); });

  // ================= JOIN / LOBBY =================
  $('nameIn').value = localStorage.getItem('moba_name') || '';
  $('roomIn').value = new URLSearchParams(location.search).get('room') || localStorage.getItem('moba_room') || '';
  const doJoin = () => {
    const name = $('nameIn').value.trim() || ('소환사' + Math.floor(Math.random() * 1000));
    const code = $('roomIn').value.trim() || 'main';
    localStorage.setItem('moba_name', name); localStorage.setItem('moba_room', code);
    sock.emit('join', { name, code });
  };
  $('joinBtn').onclick = doJoin;
  $('tutBtn').onclick = () => { const name = $('nameIn').value.trim() || '수련생'; localStorage.setItem('moba_name', name); sock.emit('tutorial', { name, hero: 'lyra' }); };
  $('nameIn').onkeydown = $('roomIn').onkeydown = (e) => { if (e.key === 'Enter') doJoin(); };
  sock.on('me', (d) => { myPid = d.id; });
  sock.on('connect', () => { const w = $('wakeMsg'); if (w) { w.textContent = '✔ 서버 연결됨'; w.style.color = '#7fe07f'; } });
  sock.on('err', (m) => alert(m));
  sock.on('spectate', () => { $('lobbyMsg').textContent = '게임 진행 중입니다. 끝나면 다음 게임에 참가할 수 있습니다.'; });
  sock.on('lobby', (l) => {
    lobby = l; myLobby = l.players.find(p => p.id === myPid);
    if (!inGame) { show('lobby'); renderLobby(); }
  });
  sock.on('connect', () => { if (localStorage.getItem('moba_name') && (lobby || inGame)) doJoin(); });

  function show(id) { for (const s of ['join', 'lobby', 'game']) $(s).classList.toggle('hidden', s !== id); }

  let selHero = null;
  function renderLobby() {
    $('roomCode').textContent = lobby.code;
    for (const t of [0, 1]) {
      const el = $('team' + t); el.innerHTML = '';
      const ps = lobby.players.filter(p => p.team === t);
      for (let i = 0; i < 5; i++) {
        const p = ps[i]; const d = document.createElement('div'); d.className = 'pslot' + (p && p.id === myPid ? ' me' : '') + (p ? '' : ' empty');
        if (p) { const H = p.hero ? D.HEROES[p.hero] : null; d.innerHTML = `<div class="g" style="background:${H ? H.color + '55' : '#111'};border-color:${TEAMC[t]}">${H ? H.glyph : '?'}</div><div><div class="nm">${esc(p.name)}${p.host ? ' 👑' : ''}${p.online === false ? ' (연결 끊김)' : ''}</div><div class="sm">${H ? H.name + ' · ' + H.role : '선택 중...'}${p.lane ? ' · ' + LANE_NAMES[p.lane] : ''} ${p.spells.map(s => SPELL_ICON[s]).join('')}</div></div>`; }
        else d.textContent = lobby.fill ? '봇' : '비어 있음';
        el.appendChild(d);
      }
    }
    const grid = $('heroGrid'); grid.innerHTML = '';
    for (const id of D.HERO_IDS) {
      const H = D.HEROES[id]; const banned = lobby.players.some(p => p.ban === id); const taken = banned || lobby.players.some(p => p.id !== myPid && p.team === myLobby?.team && p.hero === id);
      const c = document.createElement('div'); c.className = 'hcard' + (myLobby && myLobby.hero === id ? ' sel' : '') + (taken ? ' taken' : '') + (banned ? ' banned' : '') + (myLobby && myLobby.ban === id ? ' myban' : '');
      c.innerHTML = `<div class="g" style="background:radial-gradient(${H.color}aa, ${H.color}22)">${H.glyph}</div><div class="n">${H.name}</div><div class="r">${H.role}</div>`;
      c.oncontextmenu = (e) => { e.preventDefault(); sock.emit('pick', { ban: myLobby && myLobby.ban === id ? null : id }); }; c.onmouseenter = () => heroInfo(id); c.onclick = () => { if (!taken) { sock.emit('pick', { hero: id }); heroInfo(id); } };
      grid.appendChild(c);
    }
    if (myLobby && myLobby.hero && !selHero) heroInfo(myLobby.hero);
    const lg = $('laneGrid'); lg.innerHTML = '';
    for (const l of ['top', 'jungle', 'mid', 'bot', 'support']) { const c = document.createElement('div'); c.className = 'chip' + (myLobby && myLobby.lane === l ? ' sel' : ''); c.textContent = LANE_NAMES[l]; c.onclick = () => sock.emit('pick', { lane: l }); lg.appendChild(c); }
    const sg = $('spellGrid'); sg.innerHTML = '';
    for (const s in D.SPELLS) {
      const c = document.createElement('div'); const on = myLobby && myLobby.spells.includes(s); c.className = 'chip' + (on ? ' sel' : ''); c.textContent = SPELL_ICON[s] + ' ' + D.SPELLS[s].name; c.title = D.SPELLS[s].desc;
      c.onclick = () => { if (!myLobby || on) return; sock.emit('pick', { spells: [myLobby.spells[1], s] }); }; sg.appendChild(c);
    }
    const rg = $('runeGrid'); rg.innerHTML = '';
    for (const k in D.RUNES) { const R = D.RUNES[k]; const c = document.createElement('div'); c.className = 'chip' + (myLobby && myLobby.rune === k ? ' sel' : ''); c.textContent = R.icon + ' ' + R.name; c.title = R.desc; c.onclick = () => sock.emit('pick', { rune: k }); rg.appendChild(c); }
    const host = lobby.players[0] && lobby.players[0].id === myPid;
    $('startBtn').disabled = !host || lobby.inGame; $('startBtn').textContent = host ? '게임 시작' : '방장이 시작을 기다리는 중';
    $('fillChk').checked = lobby.fill; $('fillChk').disabled = !host; $('diffSel').value = lobby.diff || 'normal'; $('diffSel').disabled = !host;
    const link = `${location.origin}/?room=${encodeURIComponent(lobby.code)}`;
    $('lobbyMsg').innerHTML = `${lobby.players.length}/10 명 접속 · <span style="color:#c8aa6e">${esc(link)}</span> <button class="btn small" id="copyLink">초대 링크 복사</button>`;
    $('copyLink').onclick = () => { (navigator.clipboard ? navigator.clipboard.writeText(link) : Promise.reject()).then(() => { $('copyLink').textContent = '복사됨!'; }).catch(() => prompt('초대 링크', link)); };
  }
  function heroInfo(id) {
    selHero = id; const H = D.HEROES[id];
    $('heroInfo').innerHTML = `<b style="color:${H.color};font-size:16px">${H.glyph} ${H.name}</b> <span class="dim">— ${H.title} (${H.role}, ${H.ranged ? '원거리' : '근거리'})</span>
      <div class="hab"><b>패시브 · ${H.passive.name}</b>: ${H.passive.desc}</div>` + H.abilities.map(a => `<div class="hab"><b>${a.key} · ${a.name}</b>: ${a.desc}</div>`).join('');
  }
  document.querySelectorAll('[data-team]').forEach(b => b.onclick = () => sock.emit('pick', { team: +b.dataset.team }));
  $('startBtn').onclick = () => sock.emit('start');
  $('fillChk').onchange = (e) => sock.emit('fill', e.target.checked);
  $('diffSel').onchange = (e) => sock.emit('diff', e.target.value);
  $('lobbyChatIn').onkeydown = (e) => { if (e.key === 'Enter' && e.target.value.trim()) { sock.emit('chat', e.target.value); e.target.value = ''; } };
  sock.on('chat', (c) => {
    const line = `<div><span style="color:${TEAMC[c.team]}">${c.all && inGame ? '[전체] ' : ''}${esc(c.name)}</span>: ${esc(c.text)}</div>`;
    $('lobbyChatLog').insertAdjacentHTML('beforeend', line); $('lobbyChatLog').scrollTop = 1e9;
    addChat(line);
  });
  function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

  // ================= GAME STATE =================
  let endShown = false;
  let inGame = false, heroesInfo = [], me = null, myTeam = 0, score = null;
  const snaps = []; let serverOffset = null; // server time - local time
  const units = new Map(); // id -> latest render state
  let structures = new Map();
  const fx = []; const floaters = []; let projs = [], zones = [], traps = [];
  let lastSnap = null;

  sock.on('start', (d) => {
    heroesInfo = d.heroes; inGame = true; show('game');
    const mine = d.heroes.find(h => h.pid === myPid); myTeam = mine ? mine.team : 0;
    snaps.length = 0; units.clear(); structures.clear(); fx.length = 0; floaters.length = 0;
    $('endScreen').classList.add('hidden'); endShown = false; document.body.classList.remove('ended');
    const f = D.FOUNTAIN[myTeam]; cam.x = f.x; cam.y = f.y; camLock = true;
    resize(); audio.init();
    if (!localStorage.getItem('moba_help_seen')) { localStorage.setItem('moba_help_seen', '1'); toast('F1 키로 조작법을 볼 수 있습니다'); }
    buildAbilityBar(mine ? mine.hero : 'brakka');
    tutStart(!!d.tutorial);
  });
  sock.on('s', (s) => {
    const now = performance.now();
    if (serverOffset === null) serverOffset = s.t * 1000 - now; else serverOffset = serverOffset * 0.95 + (s.t * 1000 - now) * 0.05;
    s.recv = now; if (lastRecv) { snapIv = snapIv * 0.9 + Math.min(400, now - lastRecv) * 0.1; INTERP = Math.max(90, Math.min(260, snapIv * 2.2)); } lastRecv = now;
    snaps.push(s); while (snaps.length > 30) snaps.shift();
    if (s.me) { me = s.me; myTeam = me.team; }
    projs = s.p; zones = s.z; traps = s.tr;
    lastSnap = s;
    for (const e of s.e) if (e[1] === 'T' || e[1] === 'I' || e[1] === 'N') structures.set(e[0], { id: e[0], k: e[1], team: e[2], x: e[3], y: e[4], hp: e[5], mh: e[6], dead: e[7], inv: e[8], tgt: e[9], tier: e[10] });
    for (const ev of s.ev || []) handleEvent(ev);
    updateHud();
  });
  sock.on('score', (sc) => { score = sc; updateTop(); if (!$('scoreboard').classList.contains('hidden')) renderScoreboard(); });
  sock.on('end', (d) => {
    const win = d.winner === myTeam;
    $('endScreen').innerHTML = `<h1 class="${win ? 'win' : 'lose'}">${win ? '승리' : '패배'}</h1><p>12초 후 로비로 돌아갑니다</p><div id="endSb"></div>`;
    document.body.classList.add('ended'); $('endScreen').classList.remove('hidden'); $('deathOverlay').classList.add('hidden'); $('announce').style.opacity = 0; $('game').classList.remove('dead'); endShown = true; score = d.score; renderScoreboard($('endSb'));
    audio.play(win ? 'win' : 'lose');
    setTimeout(() => { inGame = false; show('lobby'); if (lobby) renderLobby(); }, 12000);
  });
  setInterval(() => { const t = performance.now(); sock.emit('ping2', t, (r) => { const v = Math.round(performance.now() - r); $('ping').textContent = v; $('ping').style.color = v > 250 ? '#ff5050' : v > 120 ? '#ffc040' : '#7fe07f'; $('ping').title = v > 250 ? '네트워크 지연이 큽니다' : ''; }); }, 2000);

  // interpolation: render 110ms behind
  let INTERP = 110, snapIv = 66, lastRecv = 0;
  function interpState() {
    if (!snaps.length) return null;
    const rt = performance.now() + serverOffset - INTERP;
    let a = snaps[0], b = snaps[snaps.length - 1];
    for (let i = snaps.length - 1; i > 0; i--) { if (snaps[i - 1].t * 1000 <= rt) { a = snaps[i - 1]; b = snaps[i]; break; } }
    const span = (b.t - a.t) * 1000; const k = span > 0 ? Math.max(0, Math.min(1.2, (rt - a.t * 1000) / span)) : 1;
    const amap = new Map(a.e.map(e => [e[0], e]));
    const out = [];
    for (const e of b.e) {
      if (e[1] === 'T' || e[1] === 'I' || e[1] === 'N') continue;
      const pa = amap.get(e[0]); let x = e[3], y = e[4];
      if (pa && Math.hypot(pa[3] - e[3], pa[4] - e[4]) < 500) { x = pa[3] + (e[3] - pa[3]) * k; y = pa[4] + (e[4] - pa[4]) * k; }
      out.push({ e, x, y });
    }
    return out;
  }

  // ================= EVENTS / FX =================
  function heroOf(id) { return heroesInfo.find(h => h.id === id); }
  function unitPos(id) { const u = units.get(id); if (u) return u; const s = structures.get(id); return s; }
  function handleEvent(ev) {
    const t = performance.now();
    switch (ev.e) {
      case 'dmg': { const u = unitPos(ev.id); if (!u) break; hitFlash.set(ev.id, performance.now()); const mine = me && (ev.src === me.id || ev.id === me.id); if (!mine && !(units.get(ev.id) && units.get(ev.id).k === 'h')) break; floaters.push({ x: u.x + (Math.random() - 0.5) * 30, y: u.y - 60, text: ev.v + (ev.c ? '!' : ''), color: ev.id === me?.id ? '#ff5050' : ev.t === 'magic' ? '#b48cff' : ev.t === 'true' ? '#ffffff' : ev.c ? '#ff9b30' : '#ffd890', t, size: ev.c ? 26 : 18 }); if (tut && ev.src === me?.id && units.get(ev.id) && units.get(ev.id).k === 'h') tut.f.hitHero = (tut.f.hitHero || 0) + ev.v; if (ev.src === me?.id) { audio.play('hit'); burst(u.x, u.y - 20, ev.c ? '#ff9b30' : '#fff2c0', ev.c ? 9 : 4, ev.c ? 320 : 180); } break; }
      case 'heal': { const u = unitPos(ev.id); if (u) floaters.push({ x: u.x, y: u.y - 70, text: '+' + ev.v, color: '#6fe36f', t, size: 16 }); break; }
      case 'gold': floaters.push({ x: ev.x, y: ev.y - 40, text: '+' + ev.v + 'G', color: '#f0c850', t, size: 15 }); audio.play('gold'); break;
      case 'lvl': { const u = unitPos(ev.id); if (u) fx.push({ k: 'lvl', x: u.x, y: u.y, t, d: 900, id: ev.id }); if (me && ev.id === me.id) audio.play('lvl'); break; }
      case 'kill': { { const vu = units.get(ev.v); if (vu) { burst(vu.x, vu.y, '#ffffff', 30, 420); burst(vu.x, vu.y, D.HEROES[ev.vh] ? D.HEROES[ev.vh].color : '#f44', 24, 260); fx.push({ k: 'blast', x: vu.x, y: vu.y, r: 140, c: '#ff5050', t, d: 650 }); } }
        const kh = ev.kh ? D.HEROES[ev.kh] : null; const vh = D.HEROES[ev.vh];
        const d = document.createElement('div'); d.className = 'kf ' + (ev.team === 0 ? 'b' : 'r');
        d.innerHTML = `${kh ? kh.glyph + ' ' + esc(ev.kn) : esc(ev.kn)} <span style="color:#c8aa6e">⚔</span> ${vh.glyph} ${esc(ev.vn)}${ev.a && ev.a.length ? ' <span class="dim" style="font-size:11px">+' + ev.a.map(h => D.HEROES[h].glyph).join('') + '</span>' : ''}`;
        $('killfeed').prepend(d); setTimeout(() => d.remove(), 9000); while ($('killfeed').children.length > 6) $('killfeed').lastChild.remove();
        const ally = ev.team === myTeam;
        { const vp = unitPos(ev.v); if (vp) { burst(vp.x, vp.y, '#ff4040', 30, 520); burst(vp.x, vp.y, '#ffffff', 12, 260); fx.push({ k: 'ring', x: vp.x, y: vp.y, r: 220, c: '#ff5050', t, d: 600 }); } }
        if (ev.first) announce('선취점!', `${ev.kn} 님이 첫 처치를 기록했습니다`, ally);
        else if (ev.streak >= 3) announce(['', '', '', '연속 처치 3회!', '연속 처치 4회!', '전장을 지배하는 중!'][Math.min(5, ev.streak)] || '전설적인 활약!', ev.kn, ally);
        else if (me && ev.v === me.id) announce('처치당했습니다', '', false);
        else if (me && ev.k === me.id) announce('적을 처치했습니다!', vh.name, true);
        audio.play(ally ? 'kill' : 'death');
        break;
      }
      case 'ace': announce(ev.team === myTeam ? '적 팀 전멸!' : '아군 전멸', '', ev.team === myTeam); break;
      case 'tower': announce(ev.team === myTeam ? '적 포탑 파괴!' : '아군 포탑이 파괴되었습니다', '', ev.team === myTeam); fx.push({ k: 'boom', x: ev.x, y: ev.y, r: 300, c: '#ffae42', t, d: 900 }); audio.play('boom'); break;
      case 'inhib': announce(ev.team === myTeam ? '적 억제기 파괴!' : '아군 억제기가 파괴되었습니다', '이 라인에 강화 미니언이 등장합니다', ev.team === myTeam); break;
      case 'inhibUp': announce(ev.team === myTeam ? '아군 억제기 재생성' : '적 억제기 재생성', '', ev.team === myTeam); break;
      case 'epic': if (ev.k === 'drake') { const di = D.DRAKE_INFO[ev.dk] || ['원소', '#fff', '']; announce(ev.soul ? `${ev.team === myTeam ? '아군' : '적'}이 ${D.DRAKE_INFO[ev.soul][0]}의 영혼을 획득했습니다!` : `${ev.team === myTeam ? '아군' : '적'}이 ${di[0]} 비룡을 처치했습니다`, ev.soul ? D.DRAKE_INFO[ev.soul][3] : di[2], ev.team === myTeam); break; } announce(ev.k === 'drake' ? (ev.team === myTeam ? '아군이 원소 비룡을 처치했습니다' : '적이 원소 비룡을 처치했습니다') : (ev.team === myTeam ? '아군이 심연의 거신을 처치했습니다!' : '적이 심연의 거신을 처치했습니다!'), ev.k === 'drake' ? '팀 공격력/주문력 +5% (중첩)' : '3분간 강화: 공격력+40 주문력+60, 미니언 강화, 빠른 귀환', ev.team === myTeam); break;
      case 'timewarn': announce('5분 후 시간 판정', '45분에 파괴한 구조물이 많은 팀이 승리합니다', true); break;
      case 'timeup': announce('시간 판정 종료', '', true); break;
      case 'shutdown': if (ev.v >= 400) announce('현상금 획득!', `${ev.vn} 처치 · ${ev.v} 골드`, ev.team === myTeam); break;
      case 'awaken': announce('전장 각성!', '모든 라인에 강화 미니언이 출현합니다. 30분부터 구조물이 점점 약해집니다', true); break;
      case 'spawn': announce(ev.k === 'drake' ? `${(D.DRAKE_INFO[ev.dk] || ['원소'])[0]} 비룡이 출현했습니다` : '심연의 거신이 출현했습니다', '', true); break;
      case 'end': break;
      case 'respawn': { const u = units.get(ev.id); if (u) { burst(u.x, u.y, '#9fe0ff', 24, 300); fx.push({ k: 'ring', x: u.x, y: u.y, r: 160, c: '#9fe0ff', t, d: 600 }); } break; }
      case 'buff': if (me && ev.id === me.id) announce(ev.b === 'azure' ? '창공의 가호 획득' : '진홍의 가호 획득', ev.b === 'azure' ? '스킬 가속 +20, 마나 재생 증가' : '기본 공격이 불태우고 둔화시킴', true); break;
      case 'cast': audio.play('cast', ev.hero, ev.s); break;
      case 'atk': { const a = unitPos(ev.id), b = unitPos(ev.tx); if (a && b) { const d = Math.hypot(b.x - a.x, b.y - a.y) || 1; lunges.set(ev.id, { t: performance.now(), dx: (b.x - a.x) / d, dy: (b.y - a.y) / d }); } break; }
      case 'fx': if (!ev.c) ev.c = '#ffffff'; fx.push({ ...ev, t, d: ev.k === 'warn' ? ev.d * 1000 : ev.k === 'zoneMark' ? ev.d * 1000 : ev.k === 'blast' ? 650 : ev.k === 'chain' ? 650 : 500 });
        if (ev.k === 'blast' || ev.k === 'boom') burst(ev.x, ev.y, ev.c, 26, ev.r * 2.2); else if (ev.k === 'ring') burst(ev.x, ev.y, ev.c, 16, ev.r * 1.6); else if (ev.k === 'slash') burst(ev.x, ev.y, ev.c, 10, 300);
        else if (ev.k === 'chain' || ev.k === 'smite') { const b = unitPos(ev.id2); if (b) burst(b.x, b.y, ev.k === 'smite' ? '#ffcc33' : ev.c, 12, 300); } else if (ev.k === 'blink') { burst(ev.x, ev.y, ev.c, 10, 200); burst(ev.x2, ev.y2, ev.c, 10, 200); } if (ev.k === 'blast' || ev.k === 'boom') audio.play('boom'); break;
    }
  }
  let annT = 0;
  let helpAuto = false;
  let lastSpeak = 0, ultWasCd = false;
  function speak(text) { try { if (audio.muted || !window.speechSynthesis) return; const now = performance.now(); if (now - lastSpeak < 1200) return; lastSpeak = now; const t = String(text).replace(/<[^>]*>/g, '').replace(/[^\p{L}\p{N}\s!.,]/gu, '').trim(); if (!t) return; speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(t); u.lang = 'ko-KR'; u.rate = 1.15; u.volume = 0.8; speechSynthesis.speak(u); } catch (e) {} }
  function announce(a, s, good) { speak(a); const el = $('announce'); el.innerHTML = `<span style="color:${good ? '#f0d890' : '#ff7070'}">${a}</span><span class="s">${esc(s || '')}</span>`; el.style.opacity = 1; clearTimeout(annT); annT = setTimeout(() => el.style.opacity = 0, 2600); }
  let toastT = 0;
  function toast(msg) { const el = $('toast'); el.textContent = msg; el.style.opacity = 1; clearTimeout(toastT); toastT = setTimeout(() => el.style.opacity = 0, 1600); }
  sock.on('disconnect', () => { if (inGame) $('netLost').classList.remove('hidden'); });
  sock.on('connect', () => $('netLost').classList.add('hidden'));
  function addChat(html) { const log = $('chatLog'); const d = document.createElement('div'); d.innerHTML = html; log.appendChild(d); while (log.children.length > 9) log.firstChild.remove(); setTimeout(() => { d.style.opacity = 0.35; }, 12000); }

  // ================= CAMERA / INPUT =================
  const cv = $('cv'), ctx = cv.getContext('2d');
  const cam = { x: 1000, y: 7000 }; let camLock = true; let scale = 1;
  const mouse = { x: 0, y: 0, wx: 0, wy: 0, in: true };
  function resize() { const dpr = Math.min(2, window.devicePixelRatio || 1); cv.width = innerWidth * dpr; cv.height = innerHeight * dpr; scale = (innerHeight / (1150 * zoom)) * dpr; }
  let zoom = +(localStorage.getItem('zoom') || 1.15);
  addEventListener('wheel', (e) => { if (e.target !== cv) return; zoom = Math.max(0.9, Math.min(1.45, zoom + (e.deltaY > 0 ? 0.05 : -0.05))); localStorage.setItem('zoom', zoom); resize(); }, { passive: true });
  addEventListener('resize', resize); resize();
  const toWorld = (sx, sy) => { const dpr = cv.width / innerWidth; return { x: cam.x + (sx * dpr - cv.width / 2) / scale, y: cam.y + (sy * dpr - cv.height / 2) / scale }; };
  cv.addEventListener('mousemove', (e) => { mouse.x = e.clientX; mouse.y = e.clientY; });
  document.addEventListener('mouseleave', () => mouse.in = false); document.addEventListener('mouseenter', () => mouse.in = true);
  cv.addEventListener('contextmenu', (e) => e.preventDefault());
  let attackMove = false; let clickMarker = null;
  const held = {}; // ability keys held for indicator
  cv.addEventListener('mousedown', (e) => {
    $('help').classList.add('hidden');
    const w = toWorld(e.clientX, e.clientY);
    if (e.button === 2) {
      if (!$('help').classList.contains('hidden') && helpAuto) $('help').classList.add('hidden');
      if (Object.keys(held).length) { for (const k in held) delete held[k]; return; } // right click cancels indicator
      attackMove = false;
      const u = pickUnit(w.x, w.y);
      if (u) { send({ t: 'attack', id: u.id }); clickMarker = { x: u.x, y: u.y, t: performance.now(), atk: true }; }
      else { send({ t: 'move', x: w.x, y: w.y }); clickMarker = { x: w.x, y: w.y, t: performance.now() }; }
    } else if (e.button === 0) {
      const heldKey = Object.keys(held)[0];
      if (heldKey) { castKey(heldKey); delete held[heldKey]; return; }
      if (attackMove) { send({ t: 'amove', x: w.x, y: w.y }); clickMarker = { x: w.x, y: w.y, t: performance.now(), atk: true }; attackMove = false; cv.classList.remove('atk'); }
      else { const u = pickUnit(w.x, w.y); if (u) { send({ t: 'attack', id: u.id }); clickMarker = { x: u.x, y: u.y, t: performance.now(), atk: true }; } }
    } else if (e.button === 1) { dragCam = { x: e.clientX, y: e.clientY, cx: cam.x, cy: cam.y }; camLock = false; }
  });
  let dragCam = null;
  addEventListener('mouseup', (e) => { if (e.button === 1) dragCam = null; });
  addEventListener('mousemove', (e) => { if (dragCam) { const dpr = cv.width / innerWidth; cam.x = dragCam.cx - (e.clientX - dragCam.x) * dpr / scale; cam.y = dragCam.cy - (e.clientY - dragCam.y) * dpr / scale; } });

  // ================= TUTORIAL =================
  let tut = null;
  const TUT_STEPS = [
    { t: '아이템 사기', b: '먼저 장비부터! 아이템은 <b>우물(시작 지점)</b>에서만 살 수 있습니다. <kbd>P</kbd>로 상점을 열고 <b>추천</b> 탭의 <b>다음 추천</b> 아이템을 <b>우클릭</b>(또는 선택 후 구매)하세요.', ok: () => me && me.items.some(Boolean) },
    { t: '이동하기', b: '<b>마우스 오른쪽 클릭</b>으로 이동합니다. 화면에 표시된 <b>노란 원</b>으로 이동해 보세요.<br>카메라는 <kbd>Space</kbd>로 내 영웅에게 맞추고, <kbd>Y</kbd>로 고정/자유 시점을 바꿉니다.', marker: () => ({ x: 1150, y: 6850, r: 220 }), ok: () => me && Math.hypot(me.x - 1150, me.y - 6850) < 260 },
    { t: '스킬 배우기', b: '레벨이 오르면 스킬 포인트가 생깁니다. <kbd>Shift</kbd>+<kbd>Q</kbd> 또는 스킬 아이콘 위 <b>+</b> 버튼으로 <b>Q 스킬</b>을 배우세요.', ok: () => me && me.ranks[0] > 0 },
    { t: '라인으로 가기', b: '미드 라인의 <b>아군 포탑 앞</b>(노란 원)으로 이동하세요. <b>미니맵을 우클릭</b>해도 그곳으로 이동합니다.', marker: () => ({ x: 3600, y: 4400, r: 260 }), ok: () => me && Math.hypot(me.x - 3600, me.y - 4400) < 400 },
    { t: '미니언 막타', b: '미니언은 <b>마지막 일격</b>을 넣어야 골드를 줍니다. 체력이 낮아 <b>흰 테두리</b>가 생긴 적 미니언을 우클릭해서 처치하세요.<br><span class="dim">미니언 웨이브는 30초마다 양쪽 기지에서 출발해 라인 중앙에서 만납니다. 아군 미니언 뒤에 서 있으세요.</span>', n: 4, prog: () => (me.cs || 0) - tut.cs0, ok: () => me && (me.cs || 0) - tut.cs0 >= 4 },
    { t: '스킬 사용', b: '<kbd>Q</kbd>를 누르면 범위 표시가 나오고, <b>키를 떼는 순간 커서 방향</b>으로 시전됩니다. 적 미니언이나 적 영웅을 향해 Q를 써보세요.', ok: () => me && me.cds[0] > 0 },
    { t: '적 영웅과 교전', b: '빨간 체력바의 <b>훈련 상대</b>(적 영웅)를 기본 공격과 스킬로 공격해 <b>300 피해</b>를 주세요.<br>⚠ <b>적 포탑</b> 사거리(빨간 원) 안으로는 들어가지 마세요 — 아군 미니언이 맞고 있을 때만 안전합니다.', n: 300, prog: () => tut.f.hitHero || 0, ok: () => (tut.f.hitHero || 0) >= 300 },
    { t: '와드로 시야 확보', b: '풀숲과 강은 안개에 가려 보이지 않습니다. 커서를 풀숲에 두고 <kbd>4</kbd>를 눌러 <b>와드</b>를 설치하세요.', ok: () => tut.f.ward },
    { t: '귀환', b: '먼저 <b>적과 미니언에게서 떨어진 안전한 곳</b>(아군 포탑 뒤)으로 물러나세요. 그다음 <kbd>B</kbd>를 누르고 <b>8초 동안 움직이지 않으면</b> 우물로 돌아갑니다. 공격받거나 움직이면 귀환이 취소되니 다시 B를 누르세요. 우물에서는 체력과 마나가 빠르게 회복되고 아이템을 살 수 있습니다.', ok: () => me && tut.f.recall && Math.hypot(me.x - D.FOUNTAIN[me.team].x, me.y - D.FOUNTAIN[me.team].y) < D.FOUNTAIN_R },
    { t: '튜토리얼 완료! 🎉', b: '게임의 목표는 <b>포탑 → 억제기 → 넥서스</b>를 차례로 부수는 것입니다.<br><kbd>Tab</kbd> 점수판 · <kbd>F1</kbd> 조작법 · <kbd>D</kbd>/<kbd>F</kbd> 소환사 주문 · <kbd>Enter</kbd> 채팅<br>계속 연습하거나 <b>튜토리얼 종료</b>를 눌러 친구들과 실전을 시작하세요!', ok: () => false, last: true },
  ];
  function tutStart(on) {
    if (!on) { tut = null; $('tut').classList.add('hidden'); document.body.classList.remove('tutmode'); return; }
    tut = { i: 0, f: {}, cs0: 0 }; $('tut').classList.remove('hidden'); document.body.classList.add('tutmode'); $('help').classList.add('hidden'); tutShow();
  }
  function tutShow() {
    const st = TUT_STEPS[tut.i]; tut.marker = st.marker ? st.marker() : null; tut.cs0 = me ? me.cs || 0 : 0;
    $('tutStep').textContent = st.last ? '완료' : `단계 ${tut.i + 1} / ${TUT_STEPS.length - 1}`;
    $('tutTitle').textContent = st.t; $('tutBody').innerHTML = st.b; $('tutProg').textContent = '';
    $('tut').classList.toggle('done', !!st.last); $('tutSkip').textContent = st.last ? '로비로 나가기' : '튜토리얼 종료';
  }
  function nearEnemyMinion() { for (const u of units.values()) if (u.k === 'm' && u.team !== myTeam && Math.hypot(u.x - me.x, u.y - me.y) < 1200) return true; return false; }
  function tutTick() {
    if (!tut || !me) return; const st = TUT_STEPS[tut.i];
    if (st.prog) { let w = ''; if (st.t === '미니언 막타' && !nearEnemyMinion()) w = ' · 미니언 웨이브를 기다리는 중...'; $('tutProg').textContent = `진행: ${Math.min(st.n, Math.floor(st.prog()))} / ${st.n}${w}`; }
    if (st.ok()) { tut.i++; audio.play('gold'); tutShow(); }
  }
  setInterval(tutTick, 250);
  $('tutSkip').onclick = () => { tut = null; $('tut').classList.add('hidden'); location.href = location.pathname; };
  function toggleMenu(show) { const m = $('gameMenu'); m.classList.toggle('hidden', show === undefined ? !m.classList.contains('hidden') : !show); }
  $('menuBtn').onclick = () => toggleMenu(true);
  $('gmResume').onclick = () => toggleMenu(false);
  $('gmFF').onclick = () => { sock.emit('chat', '/ff'); toggleMenu(false); };
  $('gmHelp').onclick = () => { toggleMenu(false); $('help').classList.remove('hidden'); };
  $('gmLeave').onclick = () => { if (!confirm('게임에서 나가 메인 메뉴로 돌아갈까요?')) return; leaving = true; sock.emit('leave'); setTimeout(() => { location.href = location.pathname; }, 150); };
  let leaving = false;
  addEventListener('beforeunload', (e) => { if (inGame && !endShown && !leaving) { e.preventDefault(); e.returnValue = ''; } });
  let lastSent = null;
  function send(o) { lastSent = o; if (tut) { if (o.t === 'ward') tut.f.ward = true; if (o.t === 'recall') tut.f.recall = true; } sock.emit('o', o); }
  function pickUnit(x, y, opts = {}) {
    let best = null, bd = 1e9;
    for (const u of units.values()) {
      if (u.team === myTeam && !opts.ally) continue; if (opts.ally && (u.team !== myTeam || u.k !== 'h')) continue;
      if (u.k === 'w' && u.team === myTeam) continue;
      const r = (u.r || 40) + 25; const d = Math.hypot(u.x - x, u.y - y);
      if (d < r && d - (u.k === 'h' ? 15 : 0) < bd) { bd = d; best = u; }
    }
    if (!best && !opts.ally) for (const s of structures.values()) { if (s.team === myTeam || s.dead) continue; const r = s.k === 'N' ? 120 : 75; if (Math.hypot(s.x - x, s.y - y) < r) best = s; }
    return best;
  }
  function castKey(k) {
    const slot = 'QWER'.indexOf(k); const w = toWorld(mouse.x, mouse.y);
    if (slot >= 0) {
      const H = D.HEROES[me.hero]; const ab = H.abilities[slot];
      if (!me.ranks[slot]) { toast('아직 배우지 않은 스킬입니다'); return; }
      if (me.cds[slot] > 0) { toast(`재사용 대기 중 (${Math.ceil(me.cds[slot])}초)`); return; }
      if (H.base.mp && me.mp < ab.mana[me.ranks[slot] - 1]) { toast('마나가 부족합니다'); return; }
      const u = ab.type === 'targeted' ? pickUnit(w.x, w.y, { ally: ab.target === 'ally' }) : null;
      send({ t: 'cast', slot, x: w.x, y: w.y, id: u ? u.id : 0 });
    } else if (k === 'D' || k === 'F') {
      const slot2 = k === 'D' ? 0 : 1; const u = pickUnit(w.x, w.y) || null;
      send({ t: 'spell', slot: slot2, x: w.x, y: w.y, id: u ? u.id : 0 });
    }
  }
  const chatIn = $('chatIn');
  addEventListener('keydown', (e) => {
    if (!inGame) return;
    if (document.activeElement === chatIn) {
      if (e.key === 'Enter') { if (chatIn.value.trim()) sock.emit('chat', chatIn.value); chatIn.value = ''; chatIn.blur(); chatIn.classList.add('hidden'); }
      if (e.key === 'Escape') { chatIn.blur(); chatIn.classList.add('hidden'); }
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ' && !$('shop').classList.contains('hidden')) { e.preventDefault(); send({ t: 'undo' }); return; }
    if (document.activeElement === $('shopSearch')) { if (e.key === 'Escape') $('shopSearch').blur(); return; }
    const k = e.key.toUpperCase();
    if (e.key === 'Enter') { chatIn.classList.remove('hidden'); chatIn.focus(); e.preventDefault(); return; }
    if (e.key === 'Tab') { e.preventDefault(); $('scoreboard').classList.remove('hidden'); renderScoreboard(); return; }
    if (e.key === 'F1') { e.preventDefault(); $('help').classList.toggle('hidden'); return; }
    if (e.key === ' ') { e.preventDefault(); centerCam = true; return; }
    if (e.key === 'Escape' && $('shop').classList.contains('hidden') && $('help').classList.contains('hidden') && !attackMove) { toggleMenu(); return; }
    if (e.key === 'Escape') { $('help').classList.add('hidden'); $('shop').classList.add('hidden'); for (const kk in held) delete held[kk]; attackMove = false; cv.classList.remove('atk'); return; }
    if (!me) return;
    if (e.shiftKey && !e.ctrlKey && !e.metaKey && 'QWER'.includes(k) && k.length === 1) { e.preventDefault(); if (me.pts <= 0) toast('사용할 스킬 포인트가 없습니다'); else send({ t: 'level', slot: 'QWER'.indexOf(k) }); return; }
    if (e.repeat) return;
    if ('QWERDF'.includes(k) && k.length === 1) { held[k] = true; return; }
    if (k === 'A') { attackMove = true; cv.classList.add('atk'); return; }
    if (k === 'S') { send({ t: 'stop' }); return; }
    if (k === 'B') { send({ t: 'recall' }); return; }
    if (k === 'P') { toggleShop(); return; }
    if (k === 'Y') { camLock = !camLock; toast(camLock ? '카메라 고정' : '카메라 자유 이동'); return; }
    if (k === 'M') { audio.muted = !audio.muted; toast(audio.muted ? '소리 끔' : '소리 켬'); return; }
    if (k === '4') { const w = toWorld(mouse.x, mouse.y); send({ t: 'ward', x: w.x, y: w.y }); return; }
    if ('123567'.includes(k)) { const map = { 1: 0, 2: 1, 3: 2, 5: 3, 6: 4, 7: 5 }; const w = toWorld(mouse.x, mouse.y); send({ t: 'use', slot: map[k], x: w.x, y: w.y }); return; }
  });
  let centerCam = false;
  addEventListener('keyup', (e) => {
    if (!inGame) return;
    const k = e.key.toUpperCase();
    if (e.key === 'Tab') { $('scoreboard').classList.add('hidden'); return; }
    if (e.key === ' ') { centerCam = false; return; }
    if (held[k]) { delete held[k]; if (me) castKey(k); }
  });

  // ================= MINIMAP =================
  const mm = $('minimap'), mctx = mm.getContext('2d'); let mmBg = null;
  let wallTex = null, wallShadow = null, wallRim = null;
  function buildWalls() {
    const N = D.MAP_W / terrain.cell, S = 1024, k = S / N;
    const m = document.createElement('canvas'); m.width = N; m.height = N; const mc = m.getContext('2d'); const id = mc.createImageData(N, N);
    for (let i = 0; i < N * N; i++) { const w = terrain.mask[i] === '0'; id.data[i * 4 + 3] = w ? 255 : 0; }
    mc.putImageData(id, 0, 0);
    const mk = () => { const c = document.createElement('canvas'); c.width = S; c.height = S; const x = c.getContext('2d'); x.imageSmoothingEnabled = true; x.filter = 'blur(3px)'; x.drawImage(m, 0, 0, S, S); x.filter = 'none'; return [c, x]; };
    const [sh, sx] = mk(); sx.globalCompositeOperation = 'source-in'; sx.fillStyle = 'rgba(0,0,0,0.7)'; sx.fillRect(0, 0, S, S); wallShadow = sh;
    const [rm, rx] = mk(); rx.globalCompositeOperation = 'source-in'; rx.fillStyle = '#c8b27a'; rx.fillRect(0, 0, S, S); wallRim = rm;
    const [wt, wx] = mk(); wx.globalCompositeOperation = 'source-atop';
    wx.fillStyle = '#0d2412'; wx.fillRect(0, 0, S, S);
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 9000; i++) { const x = rnd() * S, y = rnd() * S, r = 3 + rnd() * 7; const c = ['#112c16', '#16371b', '#1b4221', '#0f2713', '#204c26'][(rnd() * 5) | 0];
      wx.fillStyle = c; wx.beginPath(); wx.arc(x, y, r, 0, 7); wx.fill(); wx.fillStyle = 'rgba(120,180,100,0.10)'; wx.beginPath(); wx.arc(x - r * 0.3, y - r * 0.3, r * 0.45, 0, 7); wx.fill(); }
    wallTex = wt;
  }
  function buildMinimapBg() {
    mmBg = document.createElement('canvas'); mmBg.width = 240; mmBg.height = 240; const c = mmBg.getContext('2d'); const s = 240 / D.MAP_W;
    c.fillStyle = '#1f3a22'; c.fillRect(0, 0, 240, 240);
    c.strokeStyle = '#6b5a3a'; c.lineWidth = 9; c.lineCap = 'round'; c.lineJoin = 'round';
    for (const k in D.LANES) { c.beginPath(); D.LANES[k].forEach((p, i) => i ? c.lineTo(p[0] * s, p[1] * s) : c.moveTo(p[0] * s, p[1] * s)); c.stroke(); }
    c.strokeStyle = '#2b5f86'; c.lineWidth = 12; c.beginPath(); c.moveTo(D.RIVER[0][0] * s, D.RIVER[0][1] * s); c.lineTo(D.RIVER[1][0] * s, D.RIVER[1][1] * s); c.stroke();
    if (wallTex) { c.globalAlpha = 0.9; c.drawImage(wallTex, 0, 0, 240, 240); c.globalAlpha = 1; }
    c.fillStyle = '#0f1a12'; for (const r of terrain.rocks) { c.beginPath(); c.arc(r.x * s, r.y * s, r.r * s, 0, 7); c.fill(); }
    c.fillStyle = '#2f6b2f'; for (const b of terrain.brush) { c.beginPath(); c.arc(b.x * s, b.y * s, b.r * s, 0, 7); c.fill(); }
    for (const t of [0, 1]) { c.fillStyle = t ? '#4a2020' : '#1c2c4a'; c.beginPath(); c.arc(D.BASE[t].x * s, D.BASE[t].y * s, 1500 * s, 0, 7); c.fill(); }
  }
  let mmDrag = false;
  const mmWorld = (e) => { const r = mm.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width * D.MAP_W, y: (e.clientY - r.top) / r.height * D.MAP_H }; };
  mm.addEventListener('contextmenu', (e) => e.preventDefault());
  mm.addEventListener('mousedown', (e) => { const w = mmWorld(e); if (e.button === 0) { mmDrag = true; camLock = false; cam.x = w.x; cam.y = w.y; } else if (e.button === 2) { send({ t: attackMove ? 'amove' : 'move', x: w.x, y: w.y }); clickMarker = { x: w.x, y: w.y, t: performance.now() }; } });
  addEventListener('mousemove', (e) => { if (mmDrag) { const w = mmWorld(e); cam.x = w.x; cam.y = w.y; } });
  addEventListener('mouseup', () => mmDrag = false);

  function drawMinimap() {
    if (!mmBg) return; const s = 240 / D.MAP_W;
    mctx.drawImage(mmBg, 0, 0);
    // fog
    mctx.save(); mctx.fillStyle = 'rgba(0,0,0,0.45)'; mctx.fillRect(0, 0, 240, 240); mctx.globalCompositeOperation = 'destination-out';
    for (const u of units.values()) if (u.team === myTeam) { const r = u.k === 'h' ? 1250 : u.k === 'w' ? 900 : 850; mctx.beginPath(); mctx.arc(u.x * s, u.y * s, r * s, 0, 7); mctx.fill(); }
    for (const st of structures.values()) if (st.team === myTeam && !st.dead) { mctx.beginPath(); mctx.arc(st.x * s, st.y * s, 1100 * s, 0, 7); mctx.fill(); }
    mctx.restore();
    // re-draw bg underneath vision cutouts with darker overlay for non-visible done; draw structures
    for (const st of structures.values()) {
      if (st.dead) { mctx.fillStyle = '#555'; } else mctx.fillStyle = TEAMC[st.team];
      const sz = st.k === 'N' ? 9 : st.k === 'I' ? 6 : 5;
      mctx.fillRect(st.x * s - sz / 2, st.y * s - sz / 2, sz, sz);
    }
    for (const u of units.values()) {
      if (u.k === 'm') { mctx.fillStyle = TEAMC[u.team]; mctx.fillRect(u.x * s - 1.5, u.y * s - 1.5, 3, 3); }
      else if (u.k === 'j') { mctx.fillStyle = '#e0a040'; mctx.beginPath(); mctx.arc(u.x * s, u.y * s, u.big ? 3.5 : 2, 0, 7); mctx.fill(); }
      else if (u.k === 'w') { mctx.fillStyle = '#ffe060'; mctx.fillRect(u.x * s - 2, u.y * s - 2, 4, 4); }
    }
    for (const u of units.values()) if (u.k === 'h') {
      const H = D.HEROES[u.hero]; mctx.fillStyle = H.color; mctx.strokeStyle = me && u.id === me.id ? '#fff' : TEAMC[u.team]; mctx.lineWidth = 2.5;
      mctx.beginPath(); mctx.arc(u.x * s, u.y * s, 7, 0, 7); mctx.fill(); mctx.stroke();
      mctx.font = '9px sans-serif'; mctx.textAlign = 'center'; mctx.textBaseline = 'middle'; mctx.fillStyle = '#fff'; mctx.fillText(H.glyph, u.x * s, u.y * s + 1);
    }
    // camps timers
    if (score) for (const [id, t] of score.camps) { const c = D.CAMPS.find(c => c.id === id); if (!c) continue; if (t > 0 && t < 60) { mctx.fillStyle = '#ccc'; mctx.font = '8px sans-serif'; mctx.fillText(t, c.x * s, c.y * s); } }
    // camera rect
    const vw = cv.width / scale, vh = cv.height / scale; mctx.strokeStyle = '#fff'; mctx.lineWidth = 1; mctx.strokeRect((cam.x - vw / 2) * s, (cam.y - vh / 2) * s, vw * s, vh * s);
    // pings for drake/titan
    mctx.font = '12px sans-serif'; mctx.fillText('🐉', D.PITS.dragon.x * s, D.PITS.dragon.y * s); mctx.fillText('👹', D.PITS.titan.x * s, D.PITS.titan.y * s);
  }

  // ================= RENDER =================
  let grassPat = null;
  function makePatterns() {
    const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
    g.fillStyle = '#2b4a2a'; g.fillRect(0, 0, 256, 256);
    let s = 7; const R = () => (s = (s * 9301 + 49297) % 233280) / 233280;
    for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(${40 + R() * 40},${70 + R() * 50},${30 + R() * 30},${0.35 + R() * 0.4})`; g.fillRect(R() * 256, R() * 256, 2 + R() * 3, 2 + R() * 6); }
    for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(20,40,20,0.25)`; g.beginPath(); g.arc(R() * 256, R() * 256, 10 + R() * 25, 0, 7); g.fill(); }
    grassPat = ctx.createPattern(c, 'repeat');
  }
  makePatterns();

  function drawTerrain(vx0, vy0, vx1, vy1) {
    ctx.fillStyle = grassPat; ctx.save(); ctx.fillRect(vx0 - 10, vy0 - 10, vx1 - vx0 + 20, vy1 - vy0 + 20); ctx.restore();
    // bases
    for (const t of [0, 1]) {
      const b = D.BASE[t]; const g = ctx.createRadialGradient(b.x, b.y, 200, b.x, b.y, 1650);
      g.addColorStop(0, t ? '#5a4040' : '#40485a'); g.addColorStop(0.85, t ? '#4a3434' : '#343c4a'); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(b.x, b.y, 1650, 0, 7); ctx.fill();
      const f = D.FOUNTAIN[t]; ctx.fillStyle = t ? 'rgba(255,80,80,0.18)' : 'rgba(80,150,255,0.18)'; ctx.beginPath(); ctx.arc(f.x, f.y, D.FOUNTAIN_R, 0, 7); ctx.fill();
      ctx.strokeStyle = t ? '#ff8080' : '#80b0ff'; ctx.lineWidth = 6; ctx.setLineDash([30, 20]); ctx.stroke(); ctx.setLineDash([]);
    }
    // lanes
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const [w, c] of [[560, '#5d4f36'], [470, '#75654a'], [380, '#82714f']]) { ctx.strokeStyle = c; ctx.lineWidth = w; for (const k in D.LANES) { ctx.beginPath(); D.LANES[k].forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); ctx.stroke(); } }
    // river
    const tm = performance.now() / 1000;
    ctx.strokeStyle = '#1e4a6a'; ctx.lineWidth = 760; ctx.beginPath(); ctx.moveTo(D.RIVER[0][0], D.RIVER[0][1]); ctx.lineTo(D.RIVER[1][0], D.RIVER[1][1]); ctx.stroke();
    ctx.strokeStyle = '#2a6a8c'; ctx.lineWidth = 600; ctx.stroke();
    ctx.strokeStyle = 'rgba(160,220,255,0.12)'; ctx.lineWidth = 8; ctx.setLineDash([60, 140]); ctx.lineDashOffset = -tm * 60;
    for (const o of [-180, -60, 60, 180]) { ctx.beginPath(); ctx.moveTo(D.RIVER[0][0] + o, D.RIVER[0][1] - o); ctx.lineTo(D.RIVER[1][0] + o, D.RIVER[1][1] - o); ctx.stroke(); }
    ctx.setLineDash([]);
    // pits
    for (const [k, p] of Object.entries(D.PITS)) { ctx.fillStyle = k === 'dragon' ? '#5a3a24' : '#3a2a4a'; ctx.beginPath(); ctx.arc(p.x, p.y, 480, 0, 7); ctx.fill(); ctx.strokeStyle = '#00000055'; ctx.lineWidth = 20; ctx.stroke(); }
    // camps clearings
    for (const c of D.CAMPS) { if (c.x < vx0 - 400 || c.x > vx1 + 400 || c.y < vy0 - 400 || c.y > vy1 + 400) continue; if (c.side < 0) continue; ctx.fillStyle = 'rgba(90,75,50,0.45)'; ctx.beginPath(); ctx.arc(c.x, c.y, 260, 0, 7); ctx.fill(); }
    if (!terrain) return;
    if (terrain.corridors) { ctx.lineCap = 'round'; ctx.strokeStyle = 'rgba(120,100,62,0.55)'; ctx.lineWidth = 300; for (const q of terrain.corridors) { if (Math.max(q[0], q[2]) < vx0 - 300 || Math.min(q[0], q[2]) > vx1 + 300 || Math.max(q[1], q[3]) < vy0 - 300 || Math.min(q[1], q[3]) > vy1 + 300) continue; for (const [a, b, c, d] of [[q[0], q[1], q[2], q[3]], [q[1], q[0], q[3], q[2]]]) { ctx.beginPath(); ctx.moveTo(a, b); ctx.lineTo(c, d); ctx.stroke(); } } }
    if (wallTex) { ctx.globalAlpha = 0.55; ctx.drawImage(wallRim, -28, -28, D.MAP_W + 56, D.MAP_H + 56); ctx.globalAlpha = 1; ctx.drawImage(wallShadow, 45, 60, D.MAP_W, D.MAP_H); ctx.drawImage(wallTex, 0, 0, D.MAP_W, D.MAP_H); }
    // rocks
    for (const r of terrain.rocks.concat(terrain.deco || [])) {
      if (r.x + r.r < vx0 || r.x - r.r > vx1 || r.y + r.r < vy0 || r.y - r.r > vy1) continue;
      ctx.fillStyle = '#00000055'; ctx.beginPath(); ctx.arc(r.x + 18, r.y + 22, r.r, 0, 7); ctx.fill();
      const g = ctx.createRadialGradient(r.x - r.r * 0.35, r.y - r.r * 0.4, r.r * 0.1, r.x, r.y, r.r);
      g.addColorStop(0, '#7a7466'); g.addColorStop(0.6, '#4d4a42'); g.addColorStop(1, '#2c2a26');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(r.x, r.y, r.r, 0, 7); ctx.fill();
      ctx.fillStyle = '#2f5a2a'; ctx.beginPath(); ctx.arc(r.x + r.r * 0.3, r.y - r.r * 0.5, r.r * 0.35, 0, 7); ctx.fill();
    }
  }
  function drawBrush(vx0, vy0, vx1, vy1, meInBrush) {
    if (!terrain) return;
    terrain.brush.forEach((b, i) => {
      if (b.x + b.r < vx0 || b.x - b.r > vx1 || b.y + b.r < vy0 || b.y - b.r > vy1) return;
      ctx.globalAlpha = meInBrush === i ? 0.45 : 0.92;
      for (let k = 0; k < 9; k++) { const a = k / 9 * Math.PI * 2; const rr = b.r * 0.55; ctx.fillStyle = k % 2 ? '#2e7a34' : '#25662c'; ctx.beginPath(); ctx.arc(b.x + Math.cos(a) * rr * 0.7, b.y + Math.sin(a) * rr * 0.7, b.r * 0.5, 0, 7); ctx.fill(); }
      ctx.fillStyle = '#3a8f3e'; ctx.beginPath(); ctx.arc(b.x, b.y, b.r * 0.55, 0, 7); ctx.fill();
      ctx.strokeStyle = '#5ab05a'; ctx.lineWidth = 3; for (let k = 0; k < 14; k++) { const a = k * 2.4; const x = b.x + Math.cos(a) * b.r * 0.6 * ((k % 3) / 3 + 0.3), y = b.y + Math.sin(a) * b.r * 0.6 * ((k % 3) / 3 + 0.3); ctx.beginPath(); ctx.moveTo(x, y + 14); ctx.lineTo(x + 4, y - 10); ctx.stroke(); }
      ctx.globalAlpha = 1;
    });
  }

  function hpBar(x, y, w, h, hp, mh, color, sh = 0) {
    const tot = Math.max(mh, hp + sh);
    ctx.fillStyle = '#000c'; ctx.fillRect(x - w / 2 - 2, y - 2, w + 4, h + 4);
    ctx.fillStyle = color; ctx.fillRect(x - w / 2, y, w * Math.max(0, hp) / tot, h);
    if (sh > 0) { ctx.fillStyle = '#eee'; ctx.fillRect(x - w / 2 + w * hp / tot, y, w * sh / tot, h); }
    if (mh > 400) { ctx.strokeStyle = '#0008'; ctx.lineWidth = 1; const step = mh > 3000 ? 1000 : 100; for (let v = step; v < mh; v += step) { const xx = x - w / 2 + w * v / tot; ctx.beginPath(); ctx.moveTo(xx, y); ctx.lineTo(xx, y + h * (v % 1000 === 0 ? 1 : 0.5)); ctx.stroke(); } }
  }

  function drawStructure(s, now) {
    const col = TEAMC[s.team];
    if (s.k === 'T') {
      if (s.dead) { ctx.fillStyle = '#3a3a3a'; ctx.beginPath(); ctx.arc(s.x, s.y, 70, 0, 7); ctx.fill(); ctx.fillStyle = '#555'; for (let i = 0; i < 5; i++) { ctx.fillRect(s.x - 50 + i * 22, s.y - 10 + (i % 2) * 18, 18, 14); } return; }
      ctx.fillStyle = '#00000066'; ctx.beginPath(); ctx.ellipse(s.x + 20, s.y + 30, 80, 50, 0, 0, 7); ctx.fill();
      ctx.fillStyle = '#5c5a58'; ctx.beginPath(); ctx.arc(s.x, s.y, 72, 0, 7); ctx.fill(); ctx.strokeStyle = '#2a2826'; ctx.lineWidth = 6; ctx.stroke();
      ctx.fillStyle = '#8a8478'; ctx.beginPath(); ctx.moveTo(s.x - 42, s.y + 20); ctx.lineTo(s.x - 28, s.y - 150); ctx.lineTo(s.x + 28, s.y - 150); ctx.lineTo(s.x + 42, s.y + 20); ctx.closePath(); ctx.fill(); ctx.strokeStyle = '#3a3630'; ctx.lineWidth = 4; ctx.stroke();
      const g = ctx.createRadialGradient(s.x, s.y - 175, 4, s.x, s.y - 175, 50); g.addColorStop(0, '#fff'); g.addColorStop(0.3, col); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(s.x, s.y - 175, 50 + Math.sin(now / 300) * 4, 0, 7); ctx.fill();
      ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(s.x, s.y - 210); ctx.lineTo(s.x + 18, s.y - 175); ctx.lineTo(s.x, s.y - 140); ctx.lineTo(s.x - 18, s.y - 175); ctx.closePath(); ctx.fill();
      if (s.inv) { ctx.strokeStyle = '#fff6'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(s.x, s.y - 60, 95, 0, 7); ctx.stroke(); }
      hpBar(s.x, s.y - 250, 150, 12, s.hp, s.mh, s.team === myTeam ? '#4fa3ff' : '#ff5050');
      // tower range ring for my hero
      if (me && s.team !== myTeam && !me.dead && Math.hypot(me.x - s.x, me.y - s.y) < 1250) { ctx.strokeStyle = 'rgba(255,60,60,0.5)'; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(s.x, s.y, 800, 0, 7); ctx.stroke(); }
      // laser to target
      const tgt = s.tgt && unitPos(s.tgt); if (tgt && !s.dead) { ctx.strokeStyle = me && s.tgt === me.id ? '#ff3030aa' : col + '66'; ctx.lineWidth = me && s.tgt === me.id ? 5 : 2; ctx.beginPath(); ctx.moveTo(s.x, s.y - 175); ctx.lineTo(tgt.x, tgt.y); ctx.stroke(); }
    } else if (s.k === 'I') {
      ctx.fillStyle = '#2a2a30'; ctx.beginPath(); ctx.arc(s.x, s.y, 80, 0, 7); ctx.fill();
      if (!s.dead) { const g = ctx.createRadialGradient(s.x, s.y - 20, 5, s.x, s.y - 20, 70); g.addColorStop(0, '#fff'); g.addColorStop(0.4, col); g.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(s.x, s.y - 20, 70, 0, 7); ctx.fill();
        ctx.strokeStyle = col; ctx.lineWidth = 6; ctx.beginPath(); ctx.arc(s.x, s.y - 20, 50, now / 500, now / 500 + 4); ctx.stroke(); hpBar(s.x, s.y - 120, 130, 10, s.hp, s.mh, s.team === myTeam ? '#4fa3ff' : '#ff5050'); }
      else { ctx.fillStyle = '#555'; ctx.font = '20px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('재생성 중', s.x, s.y + 5); }
    } else if (s.k === 'N') {
      ctx.fillStyle = '#26262c'; ctx.beginPath(); ctx.arc(s.x, s.y, 130, 0, 7); ctx.fill(); ctx.strokeStyle = col; ctx.lineWidth = 8; ctx.stroke();
      const pulse = Math.sin(now / 400) * 8;
      const g = ctx.createRadialGradient(s.x, s.y - 60, 10, s.x, s.y - 60, 130 + pulse); g.addColorStop(0, '#fff'); g.addColorStop(0.35, col); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(s.x, s.y - 60, 130 + pulse, 0, 7); ctx.fill();
      ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(s.x, s.y - 170); ctx.lineTo(s.x + 40, s.y - 60); ctx.lineTo(s.x, s.y + 10); ctx.lineTo(s.x - 40, s.y - 60); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#fff8'; ctx.lineWidth = 3; ctx.stroke();
      hpBar(s.x, s.y - 210, 200, 14, s.hp, s.mh, s.team === myTeam ? '#4fa3ff' : '#ff5050');
    }
  }

  const MON_STYLE = { sentinel: ['#4aa0ff', '🗿'], brute: ['#e04a3a', '👹'], croaker: ['#6aa040', '🐸'], fangs: ['#9a9aa8', '🐺'], ravens: ['#555566', '🐦'], mites: ['#8a7a5a', '🪲'], drake: ['#ff8030', '🐉'], titan: ['#a040ff', '👾'] };

  const lunges = new Map(), hitFlash = new Map();
  function drawUnit(u, now) {
    const pn = performance.now(); const L = lunges.get(u.id); let ox = 0, oy = 0;
    if (L) { const k = (pn - L.t) / 180; if (k >= 1) lunges.delete(u.id); else { const m = Math.sin(k * Math.PI) * (u.k === 'h' ? 14 : 9); ox = L.dx * m; oy = L.dy * m; } }
    const hf = hitFlash.get(u.id); const fk = hf ? 1 - (pn - hf) / 130 : 0; if (hf && fk <= 0) hitFlash.delete(u.id);
    if (ox || oy) { ctx.save(); ctx.translate(ox, oy); }
    drawUnit0(u, now);
    if (fk > 0 && u.k !== 'w') { const rr = u.k === 'h' ? 40 : u.k === 'j' ? u.e[9] : 30; ctx.globalAlpha = fk * 0.55; ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(u.x, u.y - (u.k === 'h' && (u.e[12] & 2) ? 26 : 0), rr, 0, 7); ctx.fill(); ctx.globalAlpha = 1; }
    if (ox || oy) ctx.restore();
  }
  function drawUnit0(u, now) {
    const e = u.e; const col = TEAMC[u.team]; const enemy = u.team !== myTeam;
    const hover = hoverId === u.id;
    if (u.k === 'm') {
      const type = e[7]; const r = { melee: 30, caster: 26, siege: 42, super: 48 }[type];
      ctx.fillStyle = '#0005'; ctx.beginPath(); ctx.ellipse(u.x + 6, u.y + 10, r, r * 0.6, 0, 0, 7); ctx.fill();
      ctx.fillStyle = col; ctx.strokeStyle = hover ? '#ff4040' : '#111'; ctx.lineWidth = hover ? 5 : 3;
      ctx.beginPath();
      if (type === 'melee') ctx.arc(u.x, u.y, r, 0, 7);
      else if (type === 'caster') { ctx.moveTo(u.x, u.y - r * 1.2); ctx.lineTo(u.x + r, u.y); ctx.lineTo(u.x, u.y + r * 1.2); ctx.lineTo(u.x - r, u.y); ctx.closePath(); }
      else { for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; ctx.lineTo(u.x + Math.cos(a) * r, u.y + Math.sin(a) * r); } ctx.closePath(); }
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#ffffffaa'; ctx.beginPath(); ctx.arc(u.x - r * 0.25, u.y - r * 0.3, r * 0.28, 0, 7); ctx.fill();
      if (type === 'super') { ctx.strokeStyle = '#ffd700'; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(u.x, u.y, r + 6, 0, 7); ctx.stroke(); }
      const lowHit = me && enemy && e[5] < (me.stats ? me.stats.ad : 0);
      if (e[5] < e[6] || hover) hpBar(u.x, u.y - r - 14, 50, 5, e[5], e[6], enemy ? (lowHit ? '#ffffff' : '#e04040') : '#4fa3ff');
      if (lowHit) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(u.x, u.y, r + 5, 0, 7); ctx.stroke(); }
    } else if (u.k === 'j') {
      const [c, gl] = MON_STYLE[e[7]] || ['#aaa', '?']; const r = e[9];
      ctx.fillStyle = '#0006'; ctx.beginPath(); ctx.ellipse(u.x + 8, u.y + 14, r, r * 0.6, 0, 0, 7); ctx.fill();
      const g = ctx.createRadialGradient(u.x - r * 0.3, u.y - r * 0.3, 2, u.x, u.y, r); g.addColorStop(0, '#fff8'); g.addColorStop(0.3, c); g.addColorStop(1, '#111');
      ctx.fillStyle = g; ctx.strokeStyle = hover ? '#ff4040' : '#000'; ctx.lineWidth = hover ? 5 : 3; ctx.beginPath(); ctx.arc(u.x, u.y, r, 0, 7); ctx.fill(); ctx.stroke();
      ctx.font = `${r * 1.1}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(gl, u.x, u.y + 2);
      hpBar(u.x, u.y - r - 20, e[8] ? 110 : 60, e[8] ? 9 : 6, e[5], e[6], '#e0a040');
    } else if (u.k === 'w') {
      ctx.fillStyle = enemy ? '#ff5050' : '#ffe060'; ctx.globalAlpha = 0.85; ctx.beginPath(); ctx.moveTo(u.x, u.y - 40); ctx.lineTo(u.x + 14, u.y); ctx.lineTo(u.x, u.y + 10); ctx.lineTo(u.x - 14, u.y); ctx.closePath(); ctx.fill(); ctx.globalAlpha = 1;
      if (!enemy) { ctx.strokeStyle = 'rgba(255,224,96,0.12)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(u.x, u.y, 900, 0, 7); ctx.stroke(); }
    } else if (u.k === 'h') {
      const H = D.HEROES[e[10]]; const fl = e[12]; const isMe = me && u.id === me.id;
      let r = 40 * ((fl & 64) ? 1.35 : 1); const air = (fl & 2) ? 26 : 0;
      const stealth = fl & 16;
      ctx.globalAlpha = stealth ? (enemy ? 0.25 : 0.45) : 1;
      ctx.fillStyle = '#0007'; ctx.beginPath(); ctx.ellipse(u.x + 8, u.y + 16, r, r * 0.6, 0, 0, 7); ctx.fill();
      // team ring
      ctx.strokeStyle = isMe ? '#7dff7d' : col; ctx.lineWidth = 5; ctx.beginPath(); ctx.ellipse(u.x, u.y + 10, r + 14, (r + 14) * 0.55, 0, 0, 7); ctx.stroke();
      const y = u.y - air;
      // body
      const g = ctx.createRadialGradient(u.x - r * 0.35, y - r * 0.4, 3, u.x, y, r); g.addColorStop(0, '#ffffffcc'); g.addColorStop(0.35, H.color); g.addColorStop(1, shade(H.color, -0.55));
      ctx.fillStyle = g; ctx.strokeStyle = hover ? '#ff4040' : '#111'; ctx.lineWidth = hover ? 6 : 3; ctx.beginPath(); ctx.arc(u.x, y, r, 0, 7); ctx.fill(); ctx.stroke();
      // facing weapon
      const fa = e[14]; ctx.strokeStyle = shade(H.color, 0.4); ctx.lineWidth = 7; ctx.beginPath(); ctx.moveTo(u.x + Math.cos(fa) * r * 0.6, y + Math.sin(fa) * r * 0.6); ctx.lineTo(u.x + Math.cos(fa) * (r + 26), y + Math.sin(fa) * (r + 26)); ctx.stroke();
      ctx.font = `${r}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(H.glyph, u.x, y + 3);
      ctx.globalAlpha = 1;
      if (fl & 1024) { ctx.strokeStyle = '#7bd36b88'; ctx.lineWidth = 4; for (let i = 0; i < 8; i++) { const a = now / 300 + i * 0.785; ctx.beginPath(); ctx.moveTo(u.x + Math.cos(a) * 260, y + Math.sin(a) * 260); ctx.lineTo(u.x + Math.cos(a) * 300, y + Math.sin(a) * 300); ctx.stroke(); } }
      if (fl & 32768) { ctx.strokeStyle = '#ffe08a'; ctx.lineWidth = 5; ctx.setLineDash([12, 8]); ctx.beginPath(); ctx.arc(u.x, y, r + 16, now / 300, now / 300 + 6.283); ctx.stroke(); ctx.setLineDash([]); }
      if (fl & 65536) { ctx.fillStyle = 'rgba(255,215,90,0.55)'; ctx.beginPath(); ctx.arc(u.x, y, r + 6, 0, 7); ctx.fill(); }
      if (fl & 256) { ctx.strokeStyle = '#ffffffaa'; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(u.x, y, r + 8, 0, 7); ctx.stroke(); }
      if (fl & 1 || fl & 2) { ctx.fillStyle = '#ffe060'; for (let i = 0; i < 3; i++) { const a = now / 200 + i * 2.1; ctx.beginPath(); ctx.arc(u.x + Math.cos(a) * 30, y - r - 12 + Math.sin(a) * 8, 6, 0, 7); ctx.fill(); } }
      if (fl & 4) { ctx.strokeStyle = '#a070ff'; ctx.lineWidth = 6; ctx.beginPath(); ctx.ellipse(u.x, u.y + 10, r + 4, (r + 4) * 0.5, 0, 0, 7); ctx.stroke(); }
      const tags = []; if (fl & 2) tags.push(['🌀 공중', '#ffe060']); else if (fl & 1) tags.push(['💫 기절', '#ffe060']); if (fl & 4) tags.push(['⛓ 속박', '#c090ff']); if (fl & 4096) tags.push(['😠 도발', '#ff6060']); if (fl & 8192) tags.push(['🎯 표식', '#ff70b0']); if (fl & 16384) tags.push(['⚡ 충전', '#7fdcff']); if (fl & 8) tags.push(['❄ 둔화', '#80c0ff']);
      if (tags.length) { ctx.font = 'bold 20px sans-serif'; let tx = u.x - (tags.length - 1) * 42; for (const [t2, c2] of tags) { ctx.lineWidth = 4; ctx.strokeStyle = '#000'; ctx.strokeText(t2, tx, y - r - 88); ctx.fillStyle = c2; ctx.fillText(t2, tx, y - r - 88); tx += 84; } }
      if (fl & 8192) { ctx.strokeStyle = '#ff70b0'; ctx.lineWidth = 3; ctx.setLineDash([8, 6]); ctx.beginPath(); ctx.arc(u.x, y, r + 18, now / 300, now / 300 + 6); ctx.stroke(); ctx.setLineDash([]); }
      if (fl & 8) { ctx.fillStyle = '#80c0ff'; ctx.font = '16px sans-serif'; ctx.fillText('❄', u.x + r, y + r * 0.6); }
      if (fl & 32) { const pr = Math.min(1, e[15] / 8); ctx.strokeStyle = '#7ab8ff'; ctx.lineWidth = 6; ctx.beginPath(); ctx.arc(u.x, u.y, r + 30, -Math.PI / 2, -Math.PI / 2 + pr * Math.PI * 2); ctx.stroke(); ctx.fillStyle = 'rgba(122,184,255,0.15)'; ctx.beginPath(); ctx.arc(u.x, u.y, r + 30, 0, 7); ctx.fill(); }
      if (fl & 128) { ctx.strokeStyle = '#c66cff'; ctx.lineWidth = 6; ctx.beginPath(); ctx.arc(u.x, u.y, r + 30 + Math.sin(now / 100) * 6, 0, 7); ctx.stroke(); }
      // bars
      const bw = 150; const by = y - r - 46;
      ctx.fillStyle = '#000c'; ctx.fillRect(u.x - bw / 2 - 26, by - 3, bw + 30, e[8] > 0 ? 26 : 20);
      ctx.fillStyle = '#111'; ctx.fillRect(u.x - bw / 2 - 24, by - 1, 22, 22);
      ctx.fillStyle = '#f0d890'; ctx.font = 'bold 15px sans-serif'; ctx.fillText(e[9], u.x - bw / 2 - 13, by + 10);
      hpBar(u.x + 2, by, bw, 13, e[5], e[6], isMe ? '#5ed65e' : enemy ? '#e04040' : '#4fa3ff', e[13]);
      if (e[8] > 0) { ctx.fillStyle = '#1b2f6a'; ctx.fillRect(u.x + 2 - bw / 2, by + 15, bw, 5); ctx.fillStyle = '#4a90ff'; ctx.fillRect(u.x + 2 - bw / 2, by + 15, bw * e[7] / e[8], 5); }
      ctx.font = '14px sans-serif'; ctx.fillStyle = '#fff'; ctx.strokeStyle = '#000'; ctx.lineWidth = 3; ctx.strokeText(e[11], u.x, by - 12); ctx.fillText(e[11], u.x, by - 12);
    }
  }
  function shade(hex, p) { const n = parseInt(hex.slice(1), 16); let r = n >> 16, g = (n >> 8) & 255, b = n & 255; const f = (c) => Math.round(p < 0 ? c * (1 + p) : c + (255 - c) * p); return `rgb(${f(r)},${f(g)},${f(b)})`; }

  function drawProjectiles() {
    for (const p of projs) {
      if (p[1] === 0) {
        const c = p[4] === 'tower' ? TEAMC[p[5]] : D.HEROES[p[4]] ? D.HEROES[p[4]].color : TEAMC[p[5]];
        const r = p[4] === 'tower' ? 22 : D.HEROES[p[4]] ? 12 : 9;
        const g = ctx.createRadialGradient(p[2], p[3], 1, p[2], p[3], r * 1.6); g.addColorStop(0, '#fff'); g.addColorStop(0.4, c); g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p[2], p[3], r * 1.6, 0, 7); ctx.fill();
      } else {
        const H = D.HEROES[p[4]]; const a = p[6], w = p[7];
        if (H && parts.length < 600 && Math.random() < 0.7) burst(p[2] - Math.cos(a) * w, p[3] - Math.sin(a) * w, H.color, 1, 60);
        if (H && w >= 30) { ctx.globalAlpha = 0.9; ctx.font = `${w * 0.9}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(H.glyph, p[2], p[3]); ctx.globalAlpha = 1; }
        ctx.save(); ctx.translate(p[2], p[3]); ctx.rotate(a);
        const g = ctx.createLinearGradient(-w * 3, 0, w * 0.6, 0); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.7, H.color); g.addColorStop(1, '#fff');
        ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(-w, 0, w * 2.2, w * 0.55, 0, 0, 7); ctx.fill();
        ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(w * 0.4, 0, w * 0.35, 0, 7); ctx.fill();
        if (p[8] === 0 && p[4] === 'sela') { ctx.restore(); const o = units.get(heroesInfo.find(h => h.hero === 'sela' && h.team === p[5])?.id); if (o) { ctx.strokeStyle = '#9ab'; ctx.lineWidth = 5; ctx.setLineDash([10, 6]); ctx.beginPath(); ctx.moveTo(o.x, o.y); ctx.lineTo(p[2], p[3]); ctx.stroke(); ctx.setLineDash([]); } continue; }
        ctx.restore();
      }
    }
  }
  function drawZones(now) {
    for (const z of zones) {
      const H = D.HEROES[z[4]]; const ally = z[5] === myTeam;
      ctx.fillStyle = H.color + '33'; ctx.strokeStyle = H.color; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(z[1], z[2], z[3], 0, 7); ctx.fill(); ctx.stroke();
      for (let i = 0; i < 6; i++) { const a = now / 600 + i; ctx.fillStyle = H.color + '88'; ctx.beginPath(); ctx.arc(z[1] + Math.cos(a * 1.3) * z[3] * 0.6, z[2] + Math.sin(a) * z[3] * 0.6, 10, 0, 7); ctx.fill(); }
    }
    for (const t of traps) { ctx.strokeStyle = '#ffae42'; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(t[1], t[2], t[3], 0, 7); ctx.stroke(); ctx.beginPath(); ctx.moveTo(t[1] - 30, t[2] - 30); ctx.lineTo(t[1] + 30, t[2] + 30); ctx.moveTo(t[1] + 30, t[2] - 30); ctx.lineTo(t[1] - 30, t[2] + 30); ctx.stroke(); }
  }
  function drawFx(now) {
    for (let i = fx.length - 1; i >= 0; i--) {
      const f = fx[i]; const k = (now - f.t) / f.d; if (k >= 1) { fx.splice(i, 1); continue; }
      ctx.globalAlpha = 1 - k * (f.k === 'warn' ? 0 : 1);
      switch (f.k) {
        case 'ring': ctx.strokeStyle = f.c; ctx.lineWidth = 10 * (1 - k) + 2; ctx.beginPath(); ctx.arc(f.x, f.y, f.r * (0.5 + k * 0.5), 0, 7); ctx.stroke(); ctx.fillStyle = f.c + '22'; ctx.fill(); break;
        case 'warn': { const ally = f.team === myTeam; ctx.strokeStyle = ally ? f.c : '#ff3030'; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, 7); ctx.stroke(); ctx.fillStyle = (ally ? f.c : '#ff3030') + '33'; ctx.beginPath(); ctx.arc(f.x, f.y, f.r * k, 0, 7); ctx.fill(); break; }
        case 'zoneMark': ctx.strokeStyle = f.c + '88'; ctx.setLineDash([20, 14]); ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, 7); ctx.stroke(); ctx.setLineDash([]); break;
        case 'blast': case 'boom': { const g = ctx.createRadialGradient(f.x, f.y, 5, f.x, f.y, f.r * (0.6 + k * 0.6)); g.addColorStop(0, '#fff'); g.addColorStop(0.3, f.c); g.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(f.x, f.y, f.r * (0.6 + k * 0.6), 0, 7); ctx.fill(); break; }
        case 'cone': ctx.fillStyle = f.c + '66'; ctx.beginPath(); ctx.moveTo(f.x, f.y); ctx.arc(f.x, f.y, f.r, f.a - f.w / 2, f.a + f.w / 2); ctx.closePath(); ctx.fill(); break;
        case 'blink': ctx.strokeStyle = f.c; ctx.lineWidth = 8 * (1 - k); ctx.setLineDash([12, 10]); ctx.beginPath(); ctx.moveTo(f.x, f.y); ctx.lineTo(f.x2, f.y2); ctx.stroke(); ctx.setLineDash([]); ctx.fillStyle = f.c + '88'; ctx.beginPath(); ctx.arc(f.x, f.y, 50 * (1 - k), 0, 7); ctx.fill(); ctx.beginPath(); ctx.arc(f.x2, f.y2, 60 * k, 0, 7); ctx.fill(); break;
        case 'slash': ctx.strokeStyle = f.c; ctx.lineWidth = 9; ctx.beginPath(); ctx.moveTo(f.x - 60 + k * 30, f.y - 60); ctx.lineTo(f.x + 60 - k * 30, f.y + 60); ctx.stroke(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.stroke(); break;
        case 'chain': { const a = unitPos(f.id1), b = unitPos(f.id2); if (!a || !b) break; if (f.c === '#9ee8ff') { ctx.strokeStyle = '#e8fbff'; ctx.lineWidth = 7 * (1 - k) + 2; ctx.shadowColor = '#4fc3f7'; ctx.shadowBlur = 25; ctx.beginPath(); ctx.moveTo(a.x, a.y); const n = 7; for (let j = 1; j < n; j++) { const tt = j / n; ctx.lineTo(a.x + (b.x - a.x) * tt + (Math.random() - 0.5) * 60, a.y + (b.y - a.y) * tt + (Math.random() - 0.5) * 60); } ctx.lineTo(b.x, b.y); ctx.stroke(); ctx.shadowBlur = 0; ctx.fillStyle = '#bff3ff'; ctx.beginPath(); ctx.arc(b.x, b.y, 70 * (1 - k), 0, 7); ctx.fill(); break; } ctx.strokeStyle = f.c; ctx.lineWidth = 7 * (1 - k) + 1; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); break; }
        case 'beam': case 'smite': { const a = unitPos(f.id1), b = unitPos(f.id2); if (!a || !b) break; ctx.strokeStyle = f.k === 'smite' ? '#ffcc33' : f.c; ctx.lineWidth = f.k === 'smite' ? 18 * (1 - k) : 7 * (1 - k) + 1; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); if (f.k === 'smite') { ctx.fillStyle = '#ffcc3388'; ctx.beginPath(); ctx.arc(b.x, b.y, 120 * (1 - k), 0, 7); ctx.fill(); } break; }
        case 'buff': { const u = unitPos(f.id); if (!u) break; ctx.strokeStyle = f.c; ctx.lineWidth = 5; for (let j = 0; j < 3; j++) { ctx.beginPath(); ctx.arc(u.x, u.y - k * 80 - j * 25, 50 - j * 10, 0, 7); ctx.stroke(); } break; }
        case 'lvl': { const u = unitPos(f.id); if (!u) break; ctx.fillStyle = '#f0d890'; ctx.font = 'bold 26px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('LEVEL UP', u.x, u.y - 150 - k * 40); ctx.strokeStyle = '#f0d890'; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(u.x, u.y, 60 + k * 80, 0, 7); ctx.stroke(); break; }
      }
      ctx.globalAlpha = 1;
    }
  }
  const parts = [];
  function burst(x, y, c, n = 14, sp = 380) { c = c || '#ffffff'; for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, v = sp * (0.3 + Math.random() * 0.7); parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, c, t: performance.now(), d: 350 + Math.random() * 350, s: 5 + Math.random() * 7 }); } if (parts.length > 600) parts.splice(0, parts.length - 600); }
  function drawParts(now, dt) { for (let i = parts.length - 1; i >= 0; i--) { const p = parts[i]; const k = (now - p.t) / p.d; if (k >= 1) { parts.splice(i, 1); continue; } p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.92; p.vy *= 0.92; ctx.globalAlpha = 1 - k; ctx.fillStyle = p.c; ctx.beginPath(); ctx.arc(p.x, p.y, p.s * (1 - k * 0.5), 0, 7); ctx.fill(); } ctx.globalAlpha = 1; }
  function drawFloaters(now) {
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (let i = floaters.length - 1; i >= 0; i--) {
      const f = floaters[i]; const k = (now - f.t) / 1000; if (k >= 1) { floaters.splice(i, 1); continue; }
      ctx.globalAlpha = 1 - k * k; ctx.font = `bold ${f.size + (k < 0.1 ? 8 * (1 - k * 10) : 0)}px sans-serif`;
      ctx.lineWidth = 4; ctx.strokeStyle = '#000'; ctx.strokeText(f.text, f.x, f.y - k * 60); ctx.fillStyle = f.color; ctx.fillText(f.text, f.x, f.y - k * 60);
    }
    ctx.globalAlpha = 1;
  }
  function drawIndicators() {
    if (!me || me.dead) return; const mu = units.get(me.id); if (!mu) return;
    const H = D.HEROES[me.hero]; const w = toWorld(mouse.x, mouse.y);
    if (attackMove) { ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(mu.x, mu.y, H.range + 40, 0, 7); ctx.stroke(); }
    for (const key in held) {
      const slot = 'QWER'.indexOf(key);
      if (slot < 0) { if (key === 'D' || key === 'F') { const sp = me.spells[key === 'D' ? 0 : 1]; const S = D.SPELLS[sp]; if (S.range) { ctx.strokeStyle = 'rgba(255,255,255,0.4)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(mu.x, mu.y, S.range, 0, 7); ctx.stroke(); } } continue; }
      const ab = H.abilities[slot]; const a = Math.atan2(w.y - mu.y, w.x - mu.x);
      ctx.strokeStyle = 'rgba(120,200,255,0.55)'; ctx.fillStyle = 'rgba(120,200,255,0.18)'; ctx.lineWidth = 3;
      const range = Math.min(ab.range || ab.radius || 0, 2500);
      if (range && ab.type !== 'aoe_self') { ctx.beginPath(); ctx.arc(mu.x, mu.y, range, 0, 7); ctx.stroke(); }
      if (ab.type === 'skillshot') { const L = Math.min(ab.range, 2500); ctx.save(); ctx.translate(mu.x, mu.y); ctx.rotate(a); ctx.fillRect(0, -ab.width / 2, L, ab.width); ctx.strokeRect(0, -ab.width / 2, L, ab.width); ctx.restore(); }
      else if (ab.type === 'aoe_ground' || ab.type === 'zone' || ab.type === 'trap' || ab.type === 'barrage') { let d = Math.min(Math.hypot(w.x - mu.x, w.y - mu.y), ab.range); const x = mu.x + Math.cos(a) * d, y = mu.y + Math.sin(a) * d; ctx.beginPath(); ctx.arc(x, y, ab.radius, 0, 7); ctx.fill(); ctx.stroke(); }
      else if (ab.type === 'aoe_self' || ab.type === 'global_heal') { ctx.beginPath(); ctx.arc(mu.x, mu.y, ab.radius, 0, 7); ctx.fill(); ctx.stroke(); }
      else if (ab.type === 'volley') { ctx.beginPath(); ctx.moveTo(mu.x, mu.y); ctx.arc(mu.x, mu.y, ab.range, a - ab.spread / 2, a + ab.spread / 2); ctx.closePath(); ctx.fill(); ctx.stroke(); }
      else if (ab.type === 'cone') { ctx.beginPath(); ctx.moveTo(mu.x, mu.y); ctx.arc(mu.x, mu.y, ab.range, a - ab.angle / 2, a + ab.angle / 2); ctx.closePath(); ctx.fill(); ctx.stroke(); }
      else if (ab.type === 'dash' || ab.type === 'blink') { const dd = ab.backward ? ab.range : Math.min(Math.hypot(w.x - mu.x, w.y - mu.y), ab.range); const aa = ab.backward ? a + Math.PI : a; ctx.beginPath(); ctx.moveTo(mu.x, mu.y); ctx.lineTo(mu.x + Math.cos(aa) * dd, mu.y + Math.sin(aa) * dd); ctx.lineWidth = 30; ctx.stroke(); ctx.lineWidth = 3; }
    }
  }

  let wasAggro = false;
  let hoverId = null; let lastFrame = performance.now();
  function frame() {
    requestAnimationFrame(frame);
    if (!inGame) return;
    const now = performance.now(); const dt = Math.min(0.05, (now - lastFrame) / 1000); lastFrame = now;
    const st = interpState(); if (!st) return;
    // update units map
    const seen = new Set();
    for (const { e, x, y } of st) {
      seen.add(e[0]);
      const k = e[1]; const o = units.get(e[0]) || {};
      Object.assign(o, { id: e[0], k, team: e[2], x, y, e, hero: k === 'h' ? e[10] : null, r: k === 'h' ? 40 : k === 'm' ? 30 : k === 'j' ? e[9] : 20, big: k === 'j' && e[8] });
      units.set(e[0], o);
    }
    for (const id of [...units.keys()]) if (!seen.has(id)) units.delete(id);
    // camera
    const mu = me && units.get(me.id);
    if (mu && (camLock || centerCam)) { cam.x += (mu.x - cam.x) * Math.min(1, dt * 12); cam.y += (mu.y - cam.y) * Math.min(1, dt * 12); }
    else if (me && me.dead && centerCam) { /* nothing */ }
    else if (mouse.in && !dragCam && document.hasFocus()) { const m = 12, sp = 2400 * dt; if (mouse.x < m) cam.x -= sp; if (mouse.x > innerWidth - m) cam.x += sp; if (mouse.y < m) cam.y -= sp; if (mouse.y > innerHeight - m) cam.y += sp; }
    cam.x = Math.max(0, Math.min(D.MAP_W, cam.x)); cam.y = Math.max(0, Math.min(D.MAP_H, cam.y));
    const w = toWorld(mouse.x, mouse.y); mouse.wx = w.x; mouse.wy = w.y;
    const hv = pickUnit(w.x, w.y); hoverId = hv ? hv.id : null; cv.classList.toggle('atk', !!hv || attackMove);

    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#0a0f0a'; ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.setTransform(scale, 0, 0, scale, cv.width / 2 - cam.x * scale, cv.height / 2 - cam.y * scale);
    const vw = cv.width / scale, vh = cv.height / scale; const vx0 = cam.x - vw / 2, vy0 = cam.y - vh / 2, vx1 = cam.x + vw / 2, vy1 = cam.y + vh / 2;
    drawTerrain(vx0, vy0, vx1, vy1);
    drawZones(now);
    if (tut && tut.marker) { const m = tut.marker, k = (now % 1200) / 1200; ctx.strokeStyle = '#ffd860'; ctx.lineWidth = 6; ctx.globalAlpha = 1 - k; ctx.beginPath(); ctx.arc(m.x, m.y, 60 + k * 120, 0, 7); ctx.stroke(); ctx.globalAlpha = 1; ctx.fillStyle = '#ffd86055'; ctx.beginPath(); ctx.arc(m.x, m.y, m.r || 200, 0, 7); ctx.fill(); ctx.fillStyle = '#ffd860'; ctx.font = 'bold 34px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('▼ 여기로', m.x, m.y - 70); }
    // click marker
    if (clickMarker && now - clickMarker.t < 500) { const k = (now - clickMarker.t) / 500; ctx.strokeStyle = clickMarker.atk ? '#ff4040' : '#60ff60'; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(clickMarker.x, clickMarker.y, 40 * (1 - k) + 8, 0, 7); ctx.stroke(); }
    // fx under units (warn)
    const sorted = [];
    for (const s of structures.values()) if (s.x > vx0 - 300 && s.x < vx1 + 300 && s.y > vy0 - 300 && s.y < vy1 + 400) sorted.push({ s, y: s.y });
    for (const u of units.values()) if (u.x > vx0 - 200 && u.x < vx1 + 200 && u.y > vy0 - 200 && u.y < vy1 + 300) sorted.push({ u, y: u.y });
    sorted.sort((a, b) => a.y - b.y);
    drawIndicators();
    let meBrush = -1; if (mu && terrain) terrain.brush.forEach((b, i) => { if (Math.hypot(mu.x - b.x, mu.y - b.y) < b.r) meBrush = i; });
    for (const o of sorted) if (o.u) drawUnit(o.u, now); else drawStructure(o.s, now);
    drawBrush(vx0, vy0, vx1, vy1, meBrush);
    // redraw allies/me inside brush semi-visible on top
    for (const u of units.values()) if (u.k === 'h' && terrain && terrain.brush.some(b => Math.hypot(u.x - b.x, u.y - b.y) < b.r)) { ctx.globalAlpha = 0.6; drawUnit(u, now); ctx.globalAlpha = 1; }
    drawProjectiles();
    drawFx(now);
    drawParts(now, dt);
    drawFog(vx0, vy0, vx1, vy1);
    drawFloaters(now);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    drawMinimap();
    // channel bar
    if (me && (me.recall >= 0 || me.tp >= 0)) { $('channel').classList.remove('hidden'); const p = me.recall >= 0 ? me.recall / 8 : me.tp / 4; $('channelLbl').textContent = me.recall >= 0 ? '귀환 중...' : '순간이동 중...'; $('channelFill').style.width = Math.min(100, p * 100) + '%'; }
    else $('channel').classList.add('hidden');
    // objective HP bar
    const epic = [...units.values()].find(u => u.k === 'j' && (u.e[7] === 'drake' || u.e[7] === 'titan') && u.e[5] < u.e[6]);
    const ob = $('objBar');
    if (epic) { ob.classList.remove('hidden'); ob.querySelector('.lbl').textContent = (epic.e[7] === 'drake' ? '🐉 원소 비룡' : '👾 심연의 거신') + `  ${epic.e[5]} / ${epic.e[6]}`; ob.querySelector('.fill').style.width = (epic.e[5] / epic.e[6] * 100) + '%'; } else ob.classList.add('hidden');
    // tower aggro warning
    const aggro = me && !me.dead && [...structures.values()].some(st => st.k === 'T' && !st.dead && st.team !== myTeam && st.tgt === me.id);
    $('towerWarn').classList.toggle('hidden', !aggro); if (aggro && !wasAggro) audio.play('warn'); wasAggro = aggro;
    updateTooltipLive();
  }
  // fog of war overlay
  const fogC = document.createElement('canvas'); const fctx = fogC.getContext('2d');
  function drawFog(vx0, vy0, vx1, vy1) {
    const FS = 0.08; const W = Math.ceil((vx1 - vx0) * FS), H = Math.ceil((vy1 - vy0) * FS);
    if (fogC.width !== W || fogC.height !== H) { fogC.width = W; fogC.height = H; }
    fctx.globalCompositeOperation = 'source-over'; fctx.clearRect(0, 0, W, H); fctx.fillStyle = 'rgba(5,8,20,0.62)'; fctx.fillRect(0, 0, W, H);
    fctx.globalCompositeOperation = 'destination-out';
    const hole = (x, y, r) => { const cx = (x - vx0) * FS, cy = (y - vy0) * FS, rr = r * FS; if (cx + rr < 0 || cy + rr < 0 || cx - rr > W || cy - rr > H) return; const g = fctx.createRadialGradient(cx, cy, rr * 0.8, cx, cy, rr); g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,0)'); fctx.fillStyle = g; fctx.beginPath(); fctx.arc(cx, cy, rr, 0, 7); fctx.fill(); };
    for (const u of units.values()) if (u.team === myTeam) hole(u.x, u.y, u.k === 'h' ? 1250 : u.k === 'w' ? 900 : u.k === 'm' ? 850 : 0);
    for (const s of structures.values()) if (s.team === myTeam && !s.dead) hole(s.x, s.y, s.k === 'T' ? 1100 : 1000);
    const f = D.FOUNTAIN[myTeam]; hole(f.x, f.y, 1300);
    for (const z of zones) if (z[5] === myTeam) hole(z[1], z[2], z[3]);
    ctx.imageSmoothingEnabled = true; ctx.drawImage(fogC, vx0, vy0, W / FS, H / FS);
  }
  requestAnimationFrame(frame);

  // ================= HUD =================
  let abilBuilt = null; let lastPts = -1, ptsShownAt = 0;
  function buildAbilityBar(heroId) {
    const H = D.HEROES[heroId]; abilBuilt = heroId; const row = $('abilRow'); row.innerHTML = '';
    const mk = (html, cls, tip) => { const d = document.createElement('div'); d.className = cls; d.innerHTML = html; d.onmouseenter = () => showTip(tip, d); d.onmouseleave = hideTip; return d; };
    row.appendChild(mk(`<span>${H.glyph}</span>`, 'ab passive', () => `<b>${H.passive.name}</b> <span class="dim">(패시브)</span><br>${H.passive.desc}`));
    H.abilities.forEach((ab, i) => {
      const w = document.createElement('div'); w.className = 'abw';
      const up = document.createElement('div'); up.className = 'lvlup off'; up.textContent = '+'; up.id = 'up' + i; up.onclick = () => send({ t: 'level', slot: i });
      const icon = (ABICON_OVR[heroId] || [])[i] || AB_ICON[ab.type];
      const d = mk(`<span>${icon}</span><div class="pips">${(i === 3 ? [0, 1, 2] : [0, 1, 2, 3, 4]).map(() => '<i></i>').join('')}</div><span class="cost" id="cost${i}"></span><span class="key">${ab.key}</span><div class="cd" id="cd${i}"></div>`, 'ab', () => abilityTip(ab, i));
      d.id = 'ab' + i; d.style.background = `radial-gradient(circle at 35% 30%, ${shade(H.color, 0.3)}, ${shade(H.color, -0.5)})`;
      d.onclick = () => { if (me) castKey(ab.key); };
      w.appendChild(up); w.appendChild(d); row.appendChild(w);
    });
    for (let i = 0; i < 2; i++) {
      const d = mk(`<span id="spI${i}"></span><span class="key">${i ? 'F' : 'D'}</span><div class="cd" id="scd${i}"></div>`, 'ab sm', () => { const S = D.SPELLS[me.spells[i]]; return `<b>${S.name}</b> <span class="dim">(재사용 ${S.cd}초)</span><br>${S.desc}`; });
      d.style.background = '#1a222c'; d.id = 'sp' + i; row.appendChild(d);
    }
  }
  function abilityTip(ab, i) {
    const r = me ? me.ranks[i] : 0; const R = Math.max(0, r - 1);
    const fmt = (arr) => arr ? arr.map((v, j) => j === R && r ? `<span class="num">${v}</span>` : v).join(' / ') : '';
    let s = `<b>${ab.key} · ${ab.name}</b> <span class="dim">레벨 ${r}</span><br>${ab.desc}<br>`;
    if (ab.dmg) { s += `피해: ${fmt(ab.dmg)}`; const parts = []; if (ab.ad) parts.push(`공격력의 ${ab.ad * 100}%`); if (ab.bad) parts.push(`추가 공격력의 ${ab.bad * 100}%`); if (ab.ap) parts.push(`주문력의 ${ab.ap * 100}%`); if (parts.length) s += ` (+${parts.join(', ')})`; s += ab.magic ? ' <span style="color:#b48cff">마법</span>' : ' <span style="color:#ffae42">물리</span>'; s += '<br>'; }
    if (ab.heal) s += `회복: ${fmt(ab.heal)}<br>`; if (ab.shield) s += `보호막: ${fmt(ab.shield)}<br>`;
    if (ab.stun) s += `기절 ${ab.stun}초<br>`; if (ab.taunt) s += `도발 ${ab.taunt[R]}초<br>`; if (ab.knockback) s += `밀쳐내기 ${ab.knockback}<br>`; if (ab.mark) s += `받는 피해 +${Math.round(ab.mark[R] * 100)}%<br>`; if (ab.root) s += `속박 ${ab.root[R]}초<br>`; if (ab.knockup) s += `에어본 ${ab.knockup}초<br>`; if (ab.slow) s += `둔화 ${ab.slow[0] * 100}% (${ab.slow[1]}초)<br>`;
    s += `<span class="dim">재사용 대기시간: ${fmt(ab.cd)}초 · 마나: ${fmt(ab.mana)}${ab.range ? ' · 사거리 ' + ab.range : ''}</span>`;
    if (me && me.pts > 0) s += `<br><span class="dim">Shift+${ab.key} 로 레벨업</span>`;
    return s;
  }
  let tipFn = null, tipEl = null;
  function showTip(fn, el) { tipFn = fn; tipEl = el; updateTooltipLive(); $('tooltip').classList.remove('hidden'); }
  function hideTip() { tipFn = null; $('tooltip').classList.add('hidden'); }
  function updateTooltipLive() {
    if (!tipFn || !me) return; const t = $('tooltip'); t.innerHTML = tipFn();
    const r = tipEl.getBoundingClientRect(); t.style.left = Math.min(innerWidth - 330, Math.max(5, r.left)) + 'px'; t.style.top = (r.top - t.offsetHeight - 8) + 'px';
  }

  function updateHud() {
    if (!me) return;
    if (abilBuilt !== me.hero) buildAbilityBar(me.hero);
    const H = D.HEROES[me.hero];
    $('portGlyph').textContent = H.glyph; $('portGlyph').style.background = `radial-gradient(${H.color}, ${shade(H.color, -0.6)})`;
    $('portLvl').textContent = me.lvl;
    const xpP = me.lvl >= 18 ? 1 : (me.xp - me.xpPrev) / Math.max(1, me.xpNext - me.xpPrev); $('xpArc').style.strokeDashoffset = 289 * (1 - xpP);
    const tot = Math.max(me.maxHp, me.hp + me.shield);
    $('hpFill').style.width = (me.hp / tot * 100) + '%'; $('shFill').style.left = (me.hp / tot * 100) + '%'; $('shFill').style.width = (me.shield / tot * 100) + '%';
    $('hpTxt').textContent = `${me.hp} / ${me.maxHp}` + (me.shield ? ` (+${me.shield})` : '');
    $('mpFill').style.width = me.maxMp ? (me.mp / me.maxMp * 100) + '%' : '0%'; $('mpTxt').textContent = me.maxMp ? `${me.mp} / ${me.maxMp}` : '마나 없음';
    H.abilities.forEach((ab, i) => {
      const el = $('ab' + i); if (!el) return; const r = me.ranks[i];
      el.classList.toggle('locked', !r);
      const cost = r ? ab.mana[r - 1] : 0; el.classList.toggle('nomana', !!r && H.base.mp > 0 && me.mp < cost);
      $('cost' + i).textContent = r && cost ? cost : '';
      el.querySelectorAll('.pips i').forEach((p, j) => p.classList.toggle('on', j < r));
      const cd = me.cds[i], mx = me.cdMax[i] || 1; const c = $('cd' + i);
      if (i === 3 && r > 0 && !me.dead) { if (cd > 0) ultWasCd = true; else if (ultWasCd) { ultWasCd = false; toast('궁극기 준비 완료!'); audio.play('lvl'); } }
      if (i === 0) document.body.classList.toggle('lowhp', !me.dead && me.hp < me.maxHp * 0.3);
      if (cd > 0) { c.style.setProperty('--p', (cd / mx * 100) + '%'); c.textContent = cd >= 1 ? Math.ceil(cd) : cd.toFixed(1); } else { c.style.setProperty('--p', '0%'); c.textContent = ''; }
      const canUp = me.pts > 0 && (i === 3 ? me.lvl >= [6, 11, 16][r] && r < 3 : r < 5 && r < Math.ceil(me.lvl / 2));
      $('up' + i).classList.toggle('off', !canUp);
    });
    for (let i = 0; i < 2; i++) {
      const sp = me.spells[i]; $('spI' + i).textContent = SPELL_ICON[sp];
      const c = $('scd' + i); const cd = sp === 'smite' ? (me.smite > 0 ? 0 : 1) : me.scd[i];
      if (sp === 'smite') { c.style.setProperty('--p', me.smite ? '0%' : '100%'); c.textContent = me.smite; c.style.fontSize = '12px'; c.style.alignItems = 'flex-start'; c.style.justifyContent = 'flex-end'; }
      else if (cd > 0) { c.style.setProperty('--p', (cd / D.SPELLS[sp].cd * 100) + '%'); c.textContent = cd; } else { c.style.setProperty('--p', '0%'); c.textContent = ''; }
    }
    // items
    const it = $('items'); if (!it.children.length) { for (let i = 0; i < 7; i++) { const s = document.createElement('div'); s.className = 'slot'; s.id = 'slot' + i; s.onmouseenter = () => showTip(() => slotTip(i), s); s.onmouseleave = hideTip; s.oncontextmenu = (e) => { e.preventDefault(); if (i < 6) send({ t: 'sell', slot: i }); }; s.onclick = () => { if (i < 6) send({ t: 'use', slot: i, x: mouse.wx, y: mouse.wy }); }; it.appendChild(s); } }
    const keys = ['1', '2', '3', '5', '6', '7', '4'];
    for (let i = 0; i < 6; i++) { const s = $('slot' + i); const x = me.items[i]; s.className = 'slot' + (x ? ' tier-' + tierOf(x.id) : ''); s.innerHTML = (x ? D.ITEMS[x.id].icon + (D.ITEMS[x.id].consumable ? `<span class="n">${x.n}</span>` : '') + (x.cdl ? `<span class="icd">${x.cdl}</span>` : '') : '') + `<span class="k">${keys[i]}</span>`; }
    $('slot6').innerHTML = `👁<span class="n">${me.trinket}</span><span class="k">4</span>`; $('slot6').classList.add('trinket'); $('slot6').style.opacity = me.trinket ? 1 : 0.5;
    $('gold').textContent = '💰 ' + me.gold;
    const s = me.stats; $('statsPanel').innerHTML = `<div><span>⚔</span>${s.ad}</div><div><span>✦</span>${s.ap}</div><div><span>🛡</span>${s.armor}</div><div><span>🔰</span>${s.mr}</div><div><span>⚡</span>${s.as}</div><div><span>👟</span>${s.ms}</div><div><span>💥</span>${s.crit}%</div><div><span>⏱</span>${s.haste}</div>`;
    $('buffRow').innerHTML = (score && score.dk && score.dk[myTeam].length ? score.dk[myTeam].map((k, i) => `<span style="color:${D.DRAKE_INFO[k][1]}" title="${i === 3 ? D.DRAKE_INFO[k][3] : D.DRAKE_INFO[k][2]}">🐉${D.DRAKE_INFO[k][0]}${i === 3 ? ' 영혼' : ''}</span>`).join('') : '') + (score && score.titan[myTeam] ? `<span style="color:#c890ff">👾 거신 ${score.titan[myTeam]}s</span>` : '') + me.buffs.map(b => `<span style="color:${b[0] === 'azure' ? '#7ab8ff' : '#ff7a6a'}">${b[0] === 'azure' ? '창공' : '진홍'} ${b[1]}s</span>`).join('') + (me.cc ? `<span style="color:#ffd060">${me.cc}</span>` : '');
    const firstBuy = me.inShop && !me.dead && me.items.every(x => !x) && me.gold >= 400;
    $('buyHint').classList.toggle('hidden', !!tut || !firstBuy || !$('shop').classList.contains('hidden'));
    if (me.pts !== lastPts) { lastPts = me.pts; ptsShownAt = performance.now(); }
    $('ptsHint').classList.toggle('hidden', !$('buyHint').classList.contains('hidden') || !(me.pts > 0) || me.lvl > 3 || performance.now() - ptsShownAt > 6000);
    $('ptsHint').textContent = `스킬 포인트 ${me.pts}개 — Shift+Q/W/E/R 또는 + 버튼으로 스킬을 배우세요`;
    $('deathOverlay').classList.toggle('hidden', !me.dead || endShown); if (me.dead && me.recap && $('recap').dataset.k !== String(me.recap.tot)) { $('recap').dataset.k = me.recap.tot; const rc = me.recap; $('recap').innerHTML = `<div class="rh">사망 요약 · 받은 피해 ${rc.tot}</div>` + rc.src.map(o => { const s = o.phys + o.magic + o.true; return `<div class="rr"><span>${o.h && D.HEROES[o.h] ? D.HEROES[o.h].glyph + ' ' : ''}${o.n}</span><span class="bar"><i style="width:${s / Math.max(1, rc.tot) * 100}%;background:linear-gradient(90deg,#ff8a50 ${o.phys / s * 100}%,#a87bff ${o.phys / s * 100}% ${(o.phys + o.magic) / s * 100}%,#fff ${(o.phys + o.magic) / s * 100}%)"></i></span><b>${s}</b></div>`; }).join('') + '<div class="small"><span style="color:#ff8a50">■</span> 물리 <span style="color:#a87bff">■</span> 마법 <span>■</span> 고정</div>'; } $('game').classList.toggle('dead', !!me.dead && !endShown); $('respawnT').textContent = me.respawn;
    if (!$('shop').classList.contains('hidden')) { $('shopGold').textContent = '💰 ' + me.gold; $('shopUndo').disabled = !me.undo; if (Date.now() - lastShopRender > 300) { const k = shopKey(); if (k !== lastShopKey) renderShopList(); } }
  }
  function slotTip(i) {
    if (i === 6) return `<b>감시 와드 (장신구)</b><br>충전 ${me.trinket}/2 ${me.trinket < 2 ? '· ' + me.trinketT + '초 후 충전' : ''}<br><span class="dim">키 4: 커서 위치에 90초 동안 시야를 밝히는 와드 설치</span>`;
    const x = me.items[i]; if (!x) return '<span class="dim">빈 슬롯</span>'; return itemTip(x.id) + '<br><span class="dim">우클릭: 판매 (상점 근처)</span>';
  }
  const STAT_NAMES = { ad: '공격력', ap: '주문력', hp: '체력', mp: '마나', armor: '방어력', mr: '마법 저항력', as: '공격 속도', ms: '이동 속도', crit: '치명타 확률', haste: '스킬 가속', mpen: '마법 관통력', apen: '물리 관통력', hp5: '체력 재생', mp5: '마나 재생' };
  function itemTip(id) {
    const it = D.ITEMS[id]; let s = `<b>${it.icon} ${it.name}</b> <span style="color:#f0c850">${it.cost}G</span><br>`;
    if (it.stats) for (const k in it.stats) { const v = it.stats[k]; s += `<span class="num">+${k === 'as' || k === 'crit' ? Math.round(v * 100) + '%' : v}</span> ${STAT_NAMES[k]}<br>`; }
    if (it.lifesteal) s += `<span class="num">+${it.lifesteal * 100}%</span> 생명력 흡수<br>`;
    if (it.apMult) s += `주문력 30% 증가<br>`; if (it.critBonus) s += `치명타 피해 +35%<br>`;
    if (it.desc) s += `<span class="dim">${it.desc}</span>`;
    return s;
  }

  // ================= SHOP =================
  let shopCat = '추천', shopSel = null, lastShopRender = 0;
  function toggleShop() { $('help').classList.add('hidden'); const s = $('shop'); s.classList.toggle('hidden'); if (!s.classList.contains('hidden')) { renderShopCats(); renderShopList(); } }
  $('shopBtn').onclick = toggleShop; $('shopClose').onclick = () => $('shop').classList.add('hidden');
  $('shopSearch').oninput = () => renderShopList();
  $('shopUndo').onclick = () => send({ t: 'undo' });
  function renderShopCats() {
    const cats = ['추천', '전체', '시작', '기본', '신발', '공격', '마법', '방어', '지원', '소모품']; const el = $('shopCats'); el.innerHTML = '';
    for (const c of cats) { const b = document.createElement('div'); b.className = 'chip' + (c === shopCat ? ' sel' : ''); b.textContent = c; b.onclick = () => { shopCat = c; renderShopCats(); renderShopList(); }; el.appendChild(b); }
  }
  const REC = {
    '탱커': ['starter_shield', 'potion', 'boots', 'boots_steel', 'titan_heart', 'thorn_mail', 'warden_cloak', 'spirit_plate', 'guardian_relic'],
    '전사': ['starter_blade', 'potion', 'boots', 'war_axe', 'boots_steel', 'blood_blade', 'titan_heart', 'warden_cloak', 'thorn_mail'],
    '정글러': ['hunter_charm', 'potion', 'boots', 'war_axe', 'boots_steel', 'thorn_mail', 'blood_blade', 'warden_cloak', 'titan_heart'],
    '암살자': ['starter_blade', 'potion', 'boots', 'shadow_edge', 'boots_swift', 'blood_blade', 'reaper', 'warden_cloak', 'war_axe'],
    '원거리 딜러': ['starter_blade', 'potion', 'boots', 'storm_bow', 'boots_berserk', 'rapid_bow', 'reaper', 'blood_blade', 'warden_cloak'],
    '메이지': ['starter_ring', 'potion', 'boots', 'mana_tome', 'boots_mage', 'arch_crown', 'void_staff', 'hourglass', 'frost_orb'],
    '서포터': ['starter_shield', 'ward', 'boots', 'guardian_relic', 'boots_wise', 'spirit_plate', 'hourglass', 'titan_heart', 'warden_cloak'] };
  function tierOf(id) { const it = D.ITEMS[id]; return it.consumable ? 'c' : it.cat === '시작' ? 's' : it.boots ? 'b' : it.from ? 'l' : 'k'; }
  function costFor(id) {
    // mirrors server buyCost
    const it = D.ITEMS[id]; const have = me.items.map(x => x ? x.id : null); const used = []; let cost = it.cost;
    const consume = (c) => { const idx = have.findIndex((x, i) => x === c && !used.includes(i)); if (idx >= 0) { used.push(idx); cost -= D.ITEMS[c].cost; return; } const sub = D.ITEMS[c]; if (sub.from) sub.from.forEach(consume); };
    if (it.from) it.from.forEach(consume); return Math.max(0, cost);
  }
  let lastShopKey = '';
  function shopKey() { return me.items.map(x => x ? x.id + x.n : '-').join() + '|' + shopSel + '|' + shopCat + '|' + $('shopSearch').value + '|' + D.SHOP_ORDER.map(id => costFor(id) > me.gold ? 1 : 0).join(''); }
  function renderShopList() {
    if (!me) return; lastShopRender = Date.now(); lastShopKey = shopKey();
    const q = $('shopSearch').value.trim(); const el = $('shopList'); el.innerHTML = '';
    const rec = REC[D.HEROES[me.hero].role] || [];
    const ownedIds = me.items.filter(Boolean).map(x => x.id);
    const nextRec = rec.find(id => !ownedIds.includes(id) && !D.ITEMS[id].consumable && !(D.ITEMS[id].cat === '시작' && ownedIds.length));
    for (const id of (shopCat === '추천' ? rec : D.SHOP_ORDER)) {
      const it = D.ITEMS[id];
      if (shopCat !== '전체' && shopCat !== '추천' && it.cat !== shopCat) continue;
      if (q && !it.name.includes(q)) continue;
      const c = costFor(id); const d = document.createElement('div'); d.className = 'sitem' + (c > me.gold ? ' na' : '') + (shopSel === id ? ' sel' : '');
      d.innerHTML = `<div class="ic tier-${tierOf(id)}">${it.icon}</div><div class="c">${ownedIds.includes(id) && !it.consumable ? '보유' : c}</div><div class="nm">${it.name}</div>` + (shopCat === '추천' && id === nextRec ? '<div class="nexttag">다음 추천</div>' : '');
      if (ownedIds.includes(id) && !it.consumable) d.style.opacity = 0.55;
      d.onclick = () => { shopSel = id; renderShopList(); renderShopDetail(); };
      d.oncontextmenu = (e) => { e.preventDefault(); send({ t: 'buy', item: id }); audio.play('gold'); };
      d.ondblclick = () => send({ t: 'buy', item: id });
      el.appendChild(d);
    }
    renderShopDetail();
  }
  function renderShopDetail() {
    const el = $('shopDetail'); if (!shopSel) { el.innerHTML = '<span class="dim">아이템을 선택하세요.<br>우클릭/더블클릭: 즉시 구매<br>' + (me && me.inShop ? '' : '<b style="color:#f66">상점은 우물(기지)에서만 이용 가능합니다</b>') + '</span>'; return; }
    const it = D.ITEMS[shopSel];
    const into = D.SHOP_ORDER.filter(k => (D.ITEMS[k].from || []).includes(shopSel));
    el.innerHTML = itemTip(shopSel) + (it.from ? `<div class="dim" style="margin-top:6px">조합 재료</div><div class="tree">${it.from.map(c => `<span class="sitem" style="width:auto" title="${D.ITEMS[c].name}"><span class="ic" style="width:32px;height:32px;font-size:18px">${D.ITEMS[c].icon}</span></span>`).join('')}</div>` : '') +
      (into.length ? `<div class="dim">상위 아이템</div><div class="tree">${into.map(c => `<span title="${D.ITEMS[c].name}" style="font-size:22px;cursor:pointer" data-sel="${c}">${D.ITEMS[c].icon}</span>`).join('')}</div>` : '') +
      `<div style="margin-top:10px"><button class="btn gold" id="buyBtn" ${me && me.inShop && costFor(shopSel) <= me.gold ? '' : 'disabled'}>구매 (${me ? costFor(shopSel) : it.cost}G)</button></div>` + (me && !me.inShop ? '<div style="color:#f66;margin-top:6px">우물에서만 구매 가능</div>' : '');
    $('buyBtn').onclick = () => { send({ t: 'buy', item: shopSel }); audio.play('gold'); };
    el.querySelectorAll('[data-sel]').forEach(s => s.onclick = () => { shopSel = s.dataset.sel; renderShopList(); });
  }

  // ================= TOP / SCOREBOARD =================
  function updateTop() {
    if (!score) return;
    $('killsB').textContent = score.kills[0]; $('killsR').textContent = score.kills[1];
    const mine = me && score.heroes.find(h => h.id === me.id);
    if (mine) { $('kda').textContent = `${mine.k}/${mine.d}/${mine.a}`; $('cs').textContent = mine.cs; }
    const t = lastSnap ? lastSnap.t : 0; $('clock').textContent = `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
    const dr = score.camps.find(c => c[0] === 'dragon'), ti = score.camps.find(c => c[0] === 'titan');
    $('objInfo').innerHTML = `<span class="obj">🐉 <b>${dr[1] ? fmtT(dr[1]) : '출현'}</b></span><span class="obj">👾 <b>${ti[1] ? fmtT(ti[1]) : '출현'}</b></span><span class="obj">다음 <b style="color:${D.DRAKE_INFO[score.nextDrake][1]}">${D.DRAKE_INFO[score.nextDrake][0]}</b></span><span class="obj">비룡 <b style="color:#59a6ff">${score.drake[0]}</b>:<b style="color:#ff6464">${score.drake[1]}</b></span>` + (score.titan[myTeam] ? `<span class="obj" style="color:#c890ff">거신 ${score.titan[myTeam]}s</span>` : '');
  }
  setInterval(() => { if (inGame && lastSnap) { const t = lastSnap.t; $('clock').textContent = `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`; } }, 500);
  function fmtT(s) { return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
  function renderScoreboard(target) {
    if (!score) return; const el = target || $('scoreboard');
    let h = `<div style="display:flex;justify-content:space-between;margin-bottom:6px"><b style="color:#59a6ff">블루 ${score.kills[0]}킬 · 포탑 ${score.towers[0]}</b><b style="color:#ff6464">레드 ${score.kills[1]}킬 · 포탑 ${score.towers[1]}</b></div><table>`;
    h += '<tr class="th"><td></td><td>소환사</td><td>레벨</td><td>K/D/A</td><td>CS</td><td>아이템</td><td>골드</td></tr>';
    for (const t of [0, 1]) {
      for (const p of score.heroes.filter(x => x.team === t)) {
        const H = D.HEROES[p.hero];
        h += `<tr class="${me && p.id === me.id ? 'me' : ''}"><td style="border-left:3px solid ${TEAMC[t]}"><span style="font-size:18px">${H.glyph}</span>${p.dead ? ` <span style="color:#f66">${p.respawn}s</span>` : ''}</td><td>${esc(p.name)}${p.bot ? ' 🤖' : ''}<br><span class="dim" style="font-size:11px">${H.name} ${p.spells.map(s => SPELL_ICON[s]).join('')}</span></td><td>${p.lvl}</td><td>${p.k}/${p.d}/${p.a}</td><td>${p.cs}</td><td>${p.items.map(i => i ? `<span class="itm">${D.ITEMS[i].icon}</span>` : '<span class="itm empty"></span>').join('')}</td><td style="color:#f0c850">${t === myTeam ? p.gold : '?'}</td></tr>`;
      }
      if (t === 0) h += '<tr><td colspan="7" style="height:8px;border:none"></td></tr>';
    }
    el.innerHTML = h + '</table>';
  }

  // ================= AUDIO (synth) =================
  const audio = {
    ctx: null, last: {},
    init() { if (!this.ctx) try { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { } },
    play(k, hero, slot) {
      if (!this.ctx || this.muted) return;
      if (k === 'cast' && slot !== undefined) { const base = [520, 420, 640, 300][slot] || 500; return this.tone(base, base * (slot === 3 ? 0.4 : 0.6), slot === 3 ? 0.4 : 0.14, slot === 3 ? 'sawtooth' : 'triangle', slot === 3 ? 0.07 : 0.04); } const now = this.ctx.currentTime; if (this.last[k] && now - this.last[k] < 0.06) return; this.last[k] = now;
      const o = this.ctx.createOscillator(), g = this.ctx.createGain(); o.connect(g); g.connect(this.ctx.destination);
      const P = { hit: [220, 120, 0.05, 'square', 0.03], warn: [880, 440, 0.35, 'square', 0.06], gold: [1200, 1600, 0.08, 'sine', 0.05], lvl: [500, 1000, 0.3, 'triangle', 0.08], kill: [400, 800, 0.4, 'sawtooth', 0.06], death: [300, 80, 0.6, 'sawtooth', 0.06], cast: [600, 300, 0.12, 'triangle', 0.04], boom: [120, 40, 0.35, 'sawtooth', 0.07], win: [400, 900, 1.2, 'triangle', 0.1], lose: [300, 100, 1.2, 'triangle', 0.1] }[k];
      if (!P) return; o.type = P[3]; o.frequency.setValueAtTime(P[0], now); o.frequency.exponentialRampToValueAtTime(P[1], now + P[2]);
      g.gain.setValueAtTime(P[4], now); g.gain.exponentialRampToValueAtTime(0.0001, now + P[2]); o.start(now); o.stop(now + P[2] + 0.02);
    },
  };
  audio.tone = function (f0, f1, d, type, vol) { const now = this.ctx.currentTime; const o = this.ctx.createOscillator(), g = this.ctx.createGain(); o.connect(g); g.connect(this.ctx.destination); o.type = type; o.frequency.setValueAtTime(f0, now); o.frequency.exponentialRampToValueAtTime(f1, now + d); g.gain.setValueAtTime(vol, now); g.gain.exponentialRampToValueAtTime(0.0001, now + d); o.start(now); o.stop(now + d + 0.02); };
  addEventListener('mousedown', () => audio.init(), { once: true });
  window.__dbg = { get me() { return me; }, units, structures, send, cam, get score() { return score; }, get lastSent() { return lastSent; }, toScreen(x, y) { const dpr = cv.width / innerWidth; return { x: ((x - cam.x) * scale + cv.width / 2) / dpr, y: ((y - cam.y) * scale + cv.height / 2) / dpr }; } };
})();
