// Navigation grid + A* pathfinding
const D = require('../shared/data');
const CELL = 100;
const GW = Math.ceil(D.MAP_W / CELL), GH = Math.ceil(D.MAP_H / CELL);

class Nav {
  constructor(terrain) {
    const rocks = terrain.rocks; this.rocks = rocks;
    // fine wall mask (center-walkable cells)
    const WC = this.wc = terrain.cell; const MW = this.mw = D.MAP_W / WC;
    this.wall = new Uint8Array(MW * MW); for (let i = 0; i < this.wall.length; i++) this.wall[i] = terrain.mask[i] === '1' ? 0 : 1;
    // nearest free cell for every wall cell (multi-source BFS)
    this.near = new Int32Array(MW * MW).fill(-1); const q = [];
    for (let i = 0; i < this.wall.length; i++) if (!this.wall[i]) { this.near[i] = i; q.push(i); }
    for (let h = 0; h < q.length; h++) { const i = q[h], x = i % MW, y = (i / MW) | 0; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= MW || ny >= MW) continue; const j = ny * MW + nx; if (this.near[j] < 0) { this.near[j] = this.near[i]; q.push(j); } } }
    this.blocked = new Uint8Array(GW * GH);
    for (let gy = 0; gy < GH; gy++) for (let gx = 0; gx < GW; gx++) {
      const x = gx * CELL + CELL / 2, y = gy * CELL + CELL / 2;
      let b = x < 150 || y < 150 || x > D.MAP_W - 150 || y > D.MAP_H - 150 || this.isWall(x, y) || this.isWall(x - 45, y - 45) || this.isWall(x + 45, y - 45) || this.isWall(x - 45, y + 45) || this.isWall(x + 45, y + 45);
      if (!b) for (const r of rocks) { if (Math.hypot(x - r.x, y - r.y) < r.r + 35) { b = true; break; } }
      this.blocked[gy * GW + gx] = b ? 1 : 0;
    }
    // spatial buckets for rock collision
    this.bucket = new Map();
    for (const r of rocks) {
      const x0 = Math.floor((r.x - r.r) / 500), x1 = Math.floor((r.x + r.r) / 500);
      const y0 = Math.floor((r.y - r.r) / 500), y1 = Math.floor((r.y + r.r) / 500);
      for (let a = x0; a <= x1; a++) for (let b = y0; b <= y1; b++) { const k = a * 1000 + b; if (!this.bucket.has(k)) this.bucket.set(k, []); this.bucket.get(k).push(r); }
    }
  }
  isWall(x, y) { const gx = Math.floor(x / this.wc), gy = Math.floor(y / this.wc); if (gx < 0 || gy < 0 || gx >= this.mw || gy >= this.mw) return true; return this.wall[gy * this.mw + gx] === 1; }
  rocksNear(x, y) { return this.bucket.get(Math.floor(x / 500) * 1000 + Math.floor(y / 500)) || []; }
  isBlockedPt(x, y, rad = 0) {
    if (x < 120 || y < 120 || x > D.MAP_W - 120 || y > D.MAP_H - 120) return true;
    if (this.isWall(x, y)) return true;
    if (rad > 0) { const q = rad * 0.75; if (this.isWall(x + rad, y) || this.isWall(x - rad, y) || this.isWall(x, y + rad) || this.isWall(x, y - rad) || this.isWall(x + q, y + q) || this.isWall(x - q, y - q) || this.isWall(x + q, y - q) || this.isWall(x - q, y + q)) return true; }
    for (const r of this.rocksNear(x, y)) if (Math.hypot(x - r.x, y - r.y) < r.r + rad) return true;
    return false;
  }
  // push a circle out of rocks / borders
  resolve(u) {
    const m = 130;
    if (u.x < m) u.x = m; if (u.y < m) u.y = m; if (u.x > D.MAP_W - m) u.x = D.MAP_W - m; if (u.y > D.MAP_H - m) u.y = D.MAP_H - m;
    for (const r of this.rocksNear(u.x, u.y)) {
      const dx = u.x - r.x, dy = u.y - r.y; const d = Math.hypot(dx, dy); const min = r.r + Math.min(u.r, 40);
      if (d < min && d > 0.01) { u.x = r.x + dx / d * min; u.y = r.y + dy / d * min; }
    }
    if (this.isWall(u.x, u.y)) {
      const gx = Math.floor(u.x / this.wc), gy = Math.floor(u.y / this.wc); const j = this.near[gy * this.mw + gx];
      if (j >= 0) { const fx = (j % this.mw) * this.wc + this.wc / 2, fy = ((j / this.mw) | 0) * this.wc + this.wc / 2; const dx = fx - u.x, dy = fy - u.y, d = Math.hypot(dx, dy) || 1;
        // step to the cell edge facing the free cell
        const push = Math.max(0, d - this.wc * 0.45); u.x += dx / d * push; u.y += dy / d * push; }
    }
  }
  cellOf(x, y) { return [Math.max(0, Math.min(GW - 1, Math.floor(x / CELL))), Math.max(0, Math.min(GH - 1, Math.floor(y / CELL)))]; }
  nearestFree(x, y) {
    if (!this.isBlockedPt(x, y, 40)) return { x, y };
    for (let rad = 50; rad < 1500; rad += 50) for (let a = 0; a < 16; a++) {
      const nx = x + Math.cos(a / 16 * Math.PI * 2) * rad, ny = y + Math.sin(a / 16 * Math.PI * 2) * rad;
      if (!this.isBlockedPt(nx, ny, 40)) return { x: nx, y: ny };
    }
    return { x, y };
  }
  lineClear(x0, y0, x1, y1) {
    const d = Math.hypot(x1 - x0, y1 - y0); const n = Math.ceil(d / 40);
    for (let i = 1; i <= n; i++) { const t = i / n; if (this.isBlockedPt(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, 32)) return false; }
    return true;
  }
  path(sx, sy, tx, ty) {
    if (this.lineClear(sx, sy, tx, ty)) return [{ x: tx, y: ty }];
    const t0 = this.nearestFree(tx, ty); tx = t0.x; ty = t0.y;
    const [ax, ay] = this.cellOf(sx, sy); let [bx, by] = this.cellOf(tx, ty);
    const N = GW * GH; const g = new Float32Array(N).fill(1e9); const came = new Int32Array(N).fill(-1); const closed = new Uint8Array(N);
    const start = ay * GW + ax, goal = by * GW + bx;
    // binary heap
    const heap = []; const push = (i, f) => { heap.push([f, i]); let k = heap.length - 1; while (k > 0) { const p = (k - 1) >> 1; if (heap[p][0] <= heap[k][0]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
    const pop = () => { const top = heap[0]; const last = heap.pop(); if (heap.length) { heap[0] = last; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } } return top; };
    g[start] = 0; push(start, 0); let found = false; let iter = 0; let best = start, bestH = 1e9;
    while (heap.length && iter++ < 8000) {
      const [, cur] = pop(); if (closed[cur]) continue; closed[cur] = 1;
      if (cur === goal) { found = true; break; }
      const cx = cur % GW, cy = (cur / GW) | 0;
      const h0 = Math.hypot(cx - bx, cy - by); if (h0 < bestH) { bestH = h0; best = cur; }
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
        if (!dx && !dy) continue; const nx = cx + dx, ny = cy + dy; if (nx < 0 || ny < 0 || nx >= GW || ny >= GH) continue;
        const ni = ny * GW + nx; if (closed[ni]) continue;
        if (this.blocked[ni] && ni !== goal) continue;
        if (dx && dy && (this.blocked[cy * GW + nx] || this.blocked[ny * GW + cx])) continue;
        const ng = g[cur] + (dx && dy ? 1.414 : 1);
        if (ng < g[ni]) { g[ni] = ng; came[ni] = cur; push(ni, ng + Math.hypot(nx - bx, ny - by)); }
      }
    }
    let end = found ? goal : best;
    const cells = []; for (let c = end; c !== -1 && c !== start; c = came[c]) cells.push(c);
    cells.reverse();
    let pts = cells.map(c => ({ x: (c % GW) * CELL + CELL / 2, y: ((c / GW) | 0) * CELL + CELL / 2 }));
    if (found) pts.push({ x: tx, y: ty });
    // string pulling
    const out = []; let cx = sx, cy = sy; let i = 0;
    while (i < pts.length) {
      let j = pts.length - 1;
      while (j > i && !this.lineClear(cx, cy, pts[j].x, pts[j].y)) j--;
      out.push(pts[j]); cx = pts[j].x; cy = pts[j].y; i = j + 1;
    }
    return out.length ? out : [{ x: tx, y: ty }];
  }
}
module.exports = Nav;
