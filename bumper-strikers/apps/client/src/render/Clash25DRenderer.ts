import {
  ARENA,
  HEROES,
  type BiomeId,
  type HeroId,
  type PlayerState,
  type SimEvent,
  type SimSnapshot,
} from '@bumper/shared';

interface Particle2D {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  r: number;
  color: string;
  life: number;
  maxLife: number;
  additive: boolean;
}

interface ShockRing {
  x: number;
  z: number;
  r: number;
  maxR: number;
  color: string;
  life: number;
  maxLife: number;
}

interface TrailPt {
  x: number;
  y: number;
  z: number;
  bank: number;
  special: HeroId | null;
}

const BANK_COLORS = ['#ffffff', '#ffe45e', '#ff8c2b', '#ff4fd8'];

/**
 * Clash Royale × Hades Pre-Rendered 2.5D Diorama Renderer.
 * Projects the exact 60Hz simulation onto the pre-rendered sunlit miniature stadium plate
 * using an analytic 4-point projective homography, full Y/Z depth sorting, dynamic shadows,
 * squash-and-stretch sprite animation, and additive glowing special-shot VFX.
 */
export class Clash25DRenderer {
  public readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;

  // Exposed for live designer tuning drawer compatibility
  public cameraHeight = 25.5;
  public cameraDist = 31.5;

  private stadiums: Record<BiomeId, HTMLImageElement>;
  private sprites: Record<string, HTMLImageElement> = {};
  private ballImg: HTMLImageElement;
  private currentBiome: BiomeId = 'meadow';

  // Exact normalized (0..1) pitch inner-wall trapezoid on arena_background_plate (1344x756)
  private readonly vTop = 0.296;
  private readonly vBot = 0.872;
  private readonly halfUTop = 0.278; // Top inner touchline spans u = 0.222 .. 0.778
  private readonly halfUBot = 0.356; // Bot inner touchline spans u = 0.144 .. 0.856
  private readonly perspK = 0.356 / 0.278; // ~1.2806 perspective foreshortening ratio

  // Viewport rectangle where the 16:9 stadium plate is drawn
  private vp = { x: 0, y: 0, w: 1280, h: 720 };
  private dpr = 1;
  private time = 0;
  private shake = 0;
  private zoomPunch = 0;
  private ballSpin = 0;
  private facingCache = new Map<string, 1 | -1>();

  private trail: TrailPt[] = [];
  private particles: Particle2D[] = [];
  private rings: ShockRing[] = [];

  constructor(container: HTMLElement) {
    this.canvas = document.createElement('canvas');
    this.canvas.style.display = 'block';
    this.canvas.style.width = '100%';
    this.canvas.style.height = '100%';
    container.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d')!;

    const loadImg = (src: string): HTMLImageElement => {
      const img = new Image();
      img.src = src;
      return img;
    };

    this.stadiums = {
      meadow: loadImg('/assets/stadium/stadium-meadow.jpg'),
      peak: loadImg('/assets/stadium/stadium-peak.jpg'),
      canyon: loadImg('/assets/stadium/stadium-canyon.jpg'),
    };

    const heroNames: Record<HeroId, string> = {
      blaze: 'neva',
      bouldo: 'bram',
      zappy: 'rueda',
      finley: 'kaz',
    };
    for (const hid of Object.keys(heroNames) as HeroId[]) {
      const base = heroNames[hid];
      this.sprites[`${hid}_0`] = loadImg(`/assets/sprites/${base}-blue.png`);
      this.sprites[`${hid}_1`] = loadImg(`/assets/sprites/${base}-coral.png`);
    }
    this.ballImg = loadImg('/assets/sprites/ball.png');

    this.resize(container);
    window.addEventListener('resize', () => this.resize(container));
  }

  private resize(container: HTMLElement): void {
    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(w * this.dpr);
    this.canvas.height = Math.round(h * this.dpr);

    // Full-bleed edge-to-edge cover (zero letterbox bars on 16:9 or 16:10!) while keeping both goals framed
    const imgAspect = 16 / 9;
    const winAspect = w / h;
    if (winAspect > imgAspect) {
      const drawW = w;
      const drawH = drawW / imgAspect;
      this.vp = { x: 0, y: (h - drawH) * 0.5, w: drawW, h: drawH };
    } else {
      // Fill height cleanly (clamped to 1.15x width so goals never crop on narrow screens)
      const drawH = Math.min(h, (w * 1.15) / imgAspect);
      const drawW = drawH * imgAspect;
      this.vp = { x: (w - drawW) * 0.5, y: (h - drawH) * 0.5, w: drawW, h: drawH };
    }
  }

  public setBiome(biome: BiomeId): void {
    this.currentBiome = biome;
  }

  /** Analytic 4-point projective homography: World (x, y, z) -> Canvas CSS pixels + perspective scale */
  private project(x: number, y: number, z: number): { sx: number; sy: number; scale: number } {
    const nx = x / ARENA.halfW; // -1 .. +1
    const nz = (z + ARENA.halfZ) / (ARENA.halfZ * 2); // 0 (north wall) .. 1 (south wall)

    const k = this.perspK;
    const denom = k + (1 - k) * nz;
    const p = nz / Math.max(0.2, denom); // Projective vertical fraction 0..1

    const v = this.vTop + p * (this.vBot - this.vTop);
    const halfU = this.halfUTop + p * (this.halfUBot - this.halfUTop);
    const u = 0.5 + nx * halfU;

    const scaleAtMid = 1 / (k + (1 - k) * 0.5);
    const scale = (1 / Math.max(0.2, denom)) / scaleAtMid;

    // Height lift along screen -Y proportional to local perspective scale
    const pxPerUnitY = (this.vp.h * 0.036) * scale;
    const sx = this.vp.x + u * this.vp.w;
    const sy = this.vp.y + v * this.vp.h - y * pxPerUnitY;
    return { sx, sy, scale };
  }

  /** Exact inverse homography: Mouse NDC (-1..1) -> Aim Angle in World XZ */
  public getAimAngleFromMouse(ndc: { x: number; y: number }, playerX: number, playerZ: number): number {
    const cw = this.canvas.width / this.dpr;
    const ch = this.canvas.height / this.dpr;
    const mouseX = (ndc.x * 0.5 + 0.5) * cw;
    const mouseY = (-ndc.y * 0.5 + 0.5) * ch;

    const u = (mouseX - this.vp.x) / this.vp.w;
    const v = (mouseY - this.vp.y) / this.vp.h;
    const p = (v - this.vTop) / (this.vBot - this.vTop);
    const k = this.perspK;
    const nz = (p * k) / Math.max(0.2, 1 + p * (k - 1));
    const halfU = this.halfUTop + p * (this.halfUBot - this.halfUTop);
    const nx = (u - 0.5) / Math.max(0.05, halfU);

    const worldX = nx * ARENA.halfW;
    const worldZ = (nz * 2 - 1) * ARENA.halfZ;
    return Math.atan2(worldZ - playerZ, worldX - playerX);
  }

  public projectToScreen(x: number, y: number, z: number): { x: number; y: number } {
    const pt = this.project(x, y, z);
    return { x: pt.sx, y: pt.sy };
  }

  public handleEvent(ev: SimEvent): void {
    const col = ev.color || '#ffe45e';
    if (ev.intensity) this.shake = Math.max(this.shake, ev.intensity * 13);

    if (ev.type === 'goal' || ev.type === 'team_wipe') {
      this.zoomPunch = 0.045;
      this.spawnBurst(ev.x, 1.0, ev.z, '#ffe45e', 22, 12, true);
      this.spawnBurst(ev.x, 1.2, ev.z, '#ff6b57', 16, 11, false);
      this.spawnBurst(ev.x, 1.2, ev.z, '#3b9eff', 16, 11, false);
      this.rings.push({ x: ev.x, z: ev.z, r: 0.6, maxR: 8.5, color: '#ffe45e', life: 0.55, maxLife: 0.55 });
    } else if (ev.type === 'ko') {
      this.zoomPunch = 0.03;
      this.spawnBurst(ev.x, 1.2, ev.z, '#ffe45e', 18, 10, true);
      this.spawnBurst(ev.x, 1.0, ev.z, '#ffffff', 12, 8, false);
      this.rings.push({ x: ev.x, z: ev.z, r: 0.4, maxR: 5.2, color: '#ff5757', life: 0.42, maxLife: 0.42 });
    } else if (ev.type === 'special' || ev.type === 'parry') {
      this.zoomPunch = 0.025;
      this.spawnBurst(ev.x, 1.0, ev.z, col, 18, 10, true);
      this.rings.push({ x: ev.x, z: ev.z, r: 0.4, maxR: 5.5, color: col, life: 0.4, maxLife: 0.4 });
    } else if (ev.type === 'bank' || ev.type === 'bumper') {
      this.spawnBurst(ev.x, 0.7, ev.z, col, 10, 8, true);
      this.rings.push({ x: ev.x, z: ev.z, r: 0.3, maxR: 3.2, color: col, life: 0.3, maxLife: 0.3 });
    } else if (ev.type === 'kick' || ev.type === 'shove' || ev.type === 'brawl') {
      this.spawnBurst(ev.x, 0.5, ev.z, col, 8, 6, false);
      if (ev.type === 'brawl') {
        this.rings.push({ x: ev.x, z: ev.z, r: 0.4, maxR: 4.6, color: col, life: 0.36, maxLife: 0.36 });
      }
    }
  }

  private spawnBurst(
    x: number,
    y: number,
    z: number,
    color: string,
    count: number,
    speed: number,
    additive: boolean,
  ): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = speed * (0.35 + Math.random() * 0.85);
      const ml = 0.35 + Math.random() * 0.35;
      this.particles.push({
        x,
        y,
        z,
        vx: Math.cos(a) * sp,
        vy: 3.5 + Math.random() * 6.5,
        vz: Math.sin(a) * sp,
        r: 4 + Math.random() * 6,
        color,
        life: ml,
        maxLife: ml,
        additive,
      });
    }
  }

  public render(snap: SimSnapshot | null, localPlayerId: string | null, dt: number, _orbitMenu: boolean): void {
    this.time += dt;
    if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 36);
    if (this.zoomPunch > 0) this.zoomPunch = Math.max(0, this.zoomPunch - dt * 0.12);

    const ctx = this.ctx;
    const cw = this.canvas.width / this.dpr;
    const ch = this.canvas.height / this.dpr;

    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // Matched warm park/stone backdrop for any thin letterbox margins
    ctx.fillStyle = this.currentBiome === 'peak' ? '#b8d7e8' : this.currentBiome === 'canyon' ? '#c9a66b' : '#6ca134';
    ctx.fillRect(0, 0, cw, ch);

    // Micro camera shake + hype zoom punch
    if (this.shake > 0.2 || this.zoomPunch > 0.001) {
      const sx = (Math.random() - 0.5) * this.shake;
      const sy = (Math.random() - 0.5) * this.shake;
      const zScale = 1 + this.zoomPunch;
      ctx.translate(cw * 0.5 + sx, ch * 0.5 + sy);
      ctx.scale(zScale, zScale);
      ctx.translate(-cw * 0.5, -ch * 0.5);
    }

    if (snap) this.setBiome(snap.biome);

    // 1. Pre-Rendered Sunlit Clash Royale Stadium Backplate!
    const plate = this.stadiums[this.currentBiome];
    if (plate && plate.complete && plate.naturalWidth > 0) {
      ctx.drawImage(plate, this.vp.x, this.vp.y, this.vp.w, this.vp.h);
    }

    if (!snap) {
      ctx.restore();
      return;
    }

    // 2. Overtime Electric Perimeter Glow along the curved padded walls!
    if (snap.overtime) {
      this.drawOvertimeWalls(ctx);
    }

    // 3. Expanding Floor Shockwave Rings (Brawl slams, KOs, Banks, Goals)
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const rg = this.rings[i];
      rg.life -= dt;
      if (rg.life <= 0) {
        this.rings.splice(i, 1);
        continue;
      }
      const f = 1 - rg.life / rg.maxLife;
      const curR = rg.r + (rg.maxR - rg.r) * f;
      const cPt = this.project(rg.x, 0, rg.z);
      const ePt = this.project(rg.x + curR, 0, rg.z);
      const rx = Math.abs(ePt.sx - cPt.sx);
      const ry = rx * 0.52;
      ctx.save();
      ctx.globalAlpha = (1 - f) * 0.85;
      ctx.strokeStyle = rg.color;
      ctx.lineWidth = Math.max(2, (1 - f) * 8);
      ctx.beginPath();
      ctx.ellipse(cPt.sx, cPt.sy, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 4. Update & Draw Glowing Bank-Shot / Phoenix Sweeping Ribbon Trail (on turf/air)
    const b = snap.ball;
    const bSpeed = Math.hypot(b.vx, b.vz);
    this.ballSpin += bSpeed * dt * 0.55;
    this.trail.push({ x: b.x, y: b.y, z: b.z, bank: b.bank, special: b.special });
    if (this.trail.length > 22) this.trail.shift();

    // Emit glowing phoenix embers while blazing!
    if (b.special === 'blaze' && Math.random() < 0.75) {
      this.spawnBurst(b.x, b.y, b.z, Math.random() < 0.5 ? '#ffe45e' : '#ff6b1a', 2, 4.5, true);
    }

    this.drawBallTrail(ctx, bSpeed);

    // 5. Depth-Sort ALL 2.5D Entities (Players, Ball, Decoys, Temporary Bumpers) by Z!
    type DrawItem = { z: number; draw: () => void };
    const queue: DrawItem[] = [];

    for (const bmp of snap.bumpers) {
      queue.push({
        z: bmp.z,
        draw: () => this.drawBumper(ctx, bmp.x, bmp.z, bmp.r, bmp.pulse, bmp.temporary),
      });
    }

    for (const p of snap.players) {
      queue.push({
        z: p.z,
        draw: () => this.drawPlayer(ctx, p, p.id === localPlayerId),
      });
    }

    for (const d of snap.decoys) {
      queue.push({
        z: d.z,
        draw: () => this.drawBananaDecoy(ctx, d.x, d.y, d.z),
      });
    }

    queue.push({
      z: b.z,
      draw: () => this.drawBall(ctx, snap),
    });

    queue.sort((a, bItem) => a.z - bItem.z);
    for (const item of queue) item.draw();

    // 6. 2.5D Particles (Dust puffs, sparks, goal confetti!)
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life -= dt;
      if (pt.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      pt.vy -= 22 * dt;
      pt.x += pt.vx * dt;
      pt.y = Math.max(0.05, pt.y + pt.vy * dt);
      pt.z += pt.vz * dt;
      const scr = this.project(pt.x, pt.y, pt.z);
      const frac = pt.life / pt.maxLife;
      ctx.save();
      if (pt.additive) ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = Math.min(1, frac * 1.4);
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(scr.sx, scr.sy, pt.r * scr.scale * Math.max(0.25, frac), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    ctx.restore();
  }

  private drawOvertimeWalls(ctx: CanvasRenderingContext2D): void {
    const tl = this.project(-ARENA.halfW, 0.4, -ARENA.halfZ);
    const tr = this.project(ARENA.halfW, 0.4, -ARENA.halfZ);
    const br = this.project(ARENA.halfW, 0.4, ARENA.halfZ);
    const bl = this.project(-ARENA.halfW, 0.4, ARENA.halfZ);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = Math.sin(this.time * 20) > 0 ? '#ffe45e' : '#ff7b1c';
    ctx.lineWidth = 6;
    ctx.globalAlpha = 0.65;
    ctx.beginPath();
    ctx.moveTo(tl.sx, tl.sy);
    ctx.lineTo(tr.sx, tr.sy);
    ctx.lineTo(br.sx, br.sy);
    ctx.lineTo(bl.sx, bl.sy);
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
  }

  private drawBallTrail(ctx: CanvasRenderingContext2D, bSpeed: number): void {
    if (this.trail.length < 3) return;
    const latest = this.trail[this.trail.length - 1];
    if (!latest.special && latest.bank === 0 && bSpeed < 13) return;

    const pts = this.trail.map((pt) => this.project(pt.x, pt.y + 0.35, pt.z));
    const first = pts[0];
    const last = pts[pts.length - 1];
    const isPhoenix = latest.special === 'blaze';
    const col = isPhoenix ? '#ff922b' : BANK_COLORS[latest.bank] || '#ffe45e';
    const sc = (this.vp.w / 1280) * last.scale;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const grad = ctx.createLinearGradient(first.sx, first.sy, last.sx, last.sy);
    grad.addColorStop(0, 'rgba(255, 228, 94, 0)');
    grad.addColorStop(0.6, col);
    grad.addColorStop(1, isPhoenix ? '#fff3b0' : '#ffffff');

    // Outer soft glowing flame ribbon
    ctx.strokeStyle = grad;
    ctx.globalAlpha = isPhoenix ? 0.8 : 0.52;
    ctx.lineWidth = (isPhoenix ? 28 : 18) * sc;
    ctx.beginPath();
    ctx.moveTo(first.sx, first.sy);
    for (let i = 1; i < pts.length - 1; i++) {
      const mx = (pts[i].sx + pts[i + 1].sx) * 0.5;
      const my = (pts[i].sy + pts[i + 1].sy) * 0.5;
      ctx.quadraticCurveTo(pts[i].sx, pts[i].sy, mx, my);
    }
    ctx.lineTo(last.sx, last.sy);
    ctx.stroke();

    // Bright hot inner core ribbon
    ctx.globalAlpha = isPhoenix ? 0.95 : 0.7;
    ctx.lineWidth = (isPhoenix ? 11 : 7) * sc;
    ctx.stroke();
    ctx.restore();
  }

  private drawBumper(
    ctx: CanvasRenderingContext2D,
    x: number,
    z: number,
    r: number,
    pulse: number,
    temporary: boolean,
  ): void {
    const pt = this.project(x, 0, z);
    const pxR = (this.vp.w / 1280) * 30 * r * pt.scale * (1 + pulse * 0.24);
    ctx.save();
    // Soft ground shadow
    ctx.fillStyle = 'rgba(20, 42, 12, 0.34)';
    ctx.beginPath();
    ctx.ellipse(pt.sx + 5, pt.sy + 5, pxR * 1.05, pxR * 0.62, 0, 0, Math.PI * 2);
    ctx.fill();

    // Plump glossy arcade spring bumper pad
    const baseGrad = ctx.createRadialGradient(pt.sx - pxR * 0.25, pt.sy - pxR * 0.3, 4, pt.sx, pt.sy, pxR);
    baseGrad.addColorStop(0, temporary ? '#67e8f9' : '#ff8a5b');
    baseGrad.addColorStop(1, temporary ? '#0284c7' : '#d42f26');
    ctx.fillStyle = baseGrad;
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(pt.sx, pt.sy - 4, pxR, pxR * 0.65, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = pulse > 0.1 ? '#ffffff' : '#ffe45e';
    ctx.beginPath();
    ctx.ellipse(pt.sx, pt.sy - 8, pxR * 0.62, pxR * 0.38, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawPlayer(ctx: CanvasRenderingContext2D, p: PlayerState, isLocal: boolean): void {
    const ground = this.project(p.x, 0, p.z);
    const lifted = this.project(p.x, p.y, p.z);
    const uiScale = (this.vp.w / 1280) * ground.scale;

    const spd = Math.hypot(p.vx, p.vz);
    const isKO = p.koTimer > 0;

    // Smooth facing hysteresis so sprite never flickers when aiming vertically
    let face = this.facingCache.get(p.id) ?? (p.team === 0 ? 1 : -1);
    const lookX = spd > 1.5 ? p.vx : Math.cos(p.aim);
    if (lookX > 0.15) face = 1;
    else if (lookX < -0.15) face = -1;
    this.facingCache.set(p.id, face);

    // 1. Soft Angled Sunlit Ground Shadow (down-right matching stadium plate light!)
    const shadowScale = Math.max(0.45, 1 - p.y * 0.08);
    ctx.save();
    ctx.fillStyle = 'rgba(18, 42, 12, 0.36)';
    ctx.beginPath();
    ctx.ellipse(
      ground.sx + 7 * uiScale,
      ground.sy + 4 * uiScale,
      27 * uiScale * shadowScale,
      12.5 * uiScale * shadowScale,
      0.08,
      0,
      Math.PI * 2,
    );
    ctx.fill();
    ctx.restore();

    // 2. Subtle Diegetic Ground Poise Arc & Local Player Aim Cone (Clean, never distracting!)
    if (!isKO) {
      if (isLocal) {
        const aimPt = this.project(
          p.x + Math.cos(p.aim) * (2.6 + p.chargeTime * 2.2),
          0,
          p.z + Math.sin(p.aim) * (2.6 + p.chargeTime * 2.2),
        );
        const ang = Math.atan2(aimPt.sy - ground.sy, aimPt.sx - ground.sx);
        const len = Math.hypot(aimPt.sx - ground.sx, aimPt.sy - ground.sy);
        ctx.save();
        ctx.translate(ground.sx, ground.sy);
        ctx.rotate(ang);
        const grad = ctx.createLinearGradient(16 * uiScale, 0, len, 0);
        grad.addColorStop(0, p.chargeTime > 0.1 ? 'rgba(255, 150, 30, 0.7)' : 'rgba(255, 228, 94, 0.55)');
        grad.addColorStop(1, 'rgba(255, 228, 94, 0.05)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(18 * uiScale, -10 * uiScale);
        ctx.lineTo(len, 0);
        ctx.lineTo(18 * uiScale, 10 * uiScale);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }

      // Thin subtle Poise arc right under cleats (only bright when damaged or local player)
      const pf = p.poise / Math.max(1, p.maxPoise);
      if (isLocal || pf < 0.95) {
        ctx.save();
        ctx.strokeStyle = isLocal ? 'rgba(255, 228, 94, 0.55)' : 'rgba(15, 23, 42, 0.35)';
        ctx.lineWidth = 3.5 * uiScale;
        ctx.beginPath();
        ctx.ellipse(ground.sx, ground.sy, 26 * uiScale, 12.5 * uiScale, 0, 0.15 * Math.PI, 0.85 * Math.PI);
        ctx.stroke();

        ctx.strokeStyle = pf > 0.55 ? '#52e565' : pf > 0.28 ? '#ffe14a' : '#ff4d4d';
        ctx.lineWidth = 3.5 * uiScale;
        ctx.beginPath();
        ctx.ellipse(
          ground.sx,
          ground.sy,
          26 * uiScale,
          12.5 * uiScale,
          0,
          0.15 * Math.PI,
          (0.15 + 0.7 * pf) * Math.PI,
        );
        ctx.stroke();
        ctx.restore();
      }
    }

    // 3. Pre-Rendered Supercell Stylized Footballer Sprite with Alive Squash-and-Stretch!
    const img = this.sprites[`${p.hero}_${p.team}`];
    if (img && img.complete && img.naturalWidth > 0) {
      const heroBaseH: Record<HeroId, number> = {
        blaze: 112,
        bouldo: 120,
        zappy: 116,
        finley: 110,
      };
      const drawH = heroBaseH[p.hero] * uiScale;
      const drawW = drawH * (img.naturalWidth / img.naturalHeight);

      // Lively run-stride bounce, charge crouch, kick lunge, or airborne ragdoll KO spin!
      const runAmt = Math.min(1, spd / 9.5);
      const hop = isKO ? 0 : Math.abs(Math.sin(this.time * 15 + p.x * 0.6)) * 8.5 * runAmt * uiScale;
      const tilt = isKO
        ? p.tumbleSpin
        : (p.vx / 22) * 0.16 + Math.sin(this.time * 15 + p.x * 0.6) * 0.055 * runAmt;

      let sx = 1;
      let sy = 1;
      if (!isKO) {
        if (p.chargeTime > 0) {
          sy = 1 - p.chargeTime * 0.2;
          sx = 1 / Math.sqrt(sy);
        } else if (p.kickAnim > 0.1) {
          sx = 1 + p.kickAnim * 0.18;
          sy = 1 - p.kickAnim * 0.08;
        } else if (runAmt > 0.2) {
          const bounceSquash = Math.cos(this.time * 30 + p.x * 1.2) * 0.045 * runAmt;
          sy = 1 + bounceSquash;
          sx = 1 - bounceSquash * 0.7;
        }
      }

      ctx.save();
      if (isKO) {
        // Spin cleanly around character's center while tumbling through the air!
        ctx.translate(lifted.sx, lifted.sy - drawH * 0.5);
        ctx.rotate(tilt);
        ctx.scale(face * sx, sy);
        if (p.hitFlash > 0.15) ctx.filter = 'brightness(2.2)';
        ctx.drawImage(img, -drawW * 0.5, -drawH * 0.5, drawW, drawH);
      } else {
        // Anchor cleanly at bottom-center cleats!
        ctx.translate(lifted.sx, lifted.sy - hop);
        ctx.rotate(tilt);
        ctx.scale(face * sx, sy);
        if (p.hitFlash > 0.15) ctx.filter = 'brightness(2.1)';
        ctx.drawImage(img, -drawW * 0.5, -drawH * 0.94, drawW, drawH);
      }
      ctx.restore();

      // Orbiting Golden Comic Dizzy Stars when KO'd (just like Target A!)
      if (isKO) {
        ctx.save();
        for (let i = 0; i < 3; i++) {
          const a = this.time * 7 + (i * Math.PI * 2) / 3;
          const stX = lifted.sx + Math.cos(a) * 32 * uiScale;
          const stY = lifted.sy - drawH * 0.85 + Math.sin(a) * 10 * uiScale;
          this.drawStar(ctx, stX, stY, 8 * uiScale, '#ffe45e', '#7c470b');
        }
        ctx.restore();
      }

      // Subtle glowing golden chevron above local player's head
      if (isLocal && !isKO) {
        const cy = lifted.sy - drawH * 1.03 - hop + Math.sin(this.time * 6) * 3;
        ctx.save();
        ctx.fillStyle = '#ffe45e';
        ctx.strokeStyle = '#1e293b';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(lifted.sx, cy + 9 * uiScale);
        ctx.lineTo(lifted.sx - 7 * uiScale, cy);
        ctx.lineTo(lifted.sx + 7 * uiScale, cy);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      // Kaz Iridescent Energy Bubble Parry Dome!
      if (p.shieldTimer > 0) {
        ctx.save();
        const rad = 58 * uiScale;
        const g = ctx.createRadialGradient(lifted.sx - rad * 0.25, lifted.sy - drawH * 0.55, 6, lifted.sx, lifted.sy - drawH * 0.45, rad);
        g.addColorStop(0, 'rgba(255, 255, 255, 0.55)');
        g.addColorStop(0.55, 'rgba(56, 189, 248, 0.32)');
        g.addColorStop(1, 'rgba(192, 132, 252, 0.72)');
        ctx.fillStyle = g;
        ctx.strokeStyle = '#a5f3fc';
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.arc(lifted.sx, lifted.sy - drawH * 0.48, rad, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  private drawBall(ctx: CanvasRenderingContext2D, snap: SimSnapshot): void {
    const b = snap.ball;
    const ground = this.project(b.x, 0, b.z);
    const pos = this.project(b.x, b.y, b.z);
    const uiScale = (this.vp.w / 1280) * ground.scale;
    const radius = (b.r / 0.68) * 20 * uiScale;

    // Ground Contact Shadow
    const shScale = Math.max(0.45, 1 - b.y * 0.08);
    ctx.save();
    ctx.fillStyle = 'rgba(16, 38, 10, 0.36)';
    ctx.beginPath();
    ctx.ellipse(ground.sx + 5 * uiScale, ground.sy + 3 * uiScale, radius * 1.05 * shScale, radius * 0.52 * shScale, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Supercharged Bank Glow Halo
    if (b.bank > 0 || b.special) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const glowR = radius * (b.special === 'blaze' ? 2.5 : 1.75);
      const col = b.special === 'blaze' ? '#ff922b' : BANK_COLORS[b.bank] || '#ffe45e';
      const grad = ctx.createRadialGradient(pos.sx, pos.sy, radius * 0.2, pos.sx, pos.sy, glowR);
      grad.addColorStop(0, col);
      grad.addColorStop(1, 'rgba(255, 140, 0, 0)');
      ctx.fillStyle = grad;
      ctx.globalAlpha = 0.72;
      ctx.beginPath();
      ctx.arc(pos.sx, pos.sy, glowR, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Special Shot Visuals OR Classic Pixar Soccer Ball!
    if (b.special === 'bouldo') {
      // Lava-Cracked Giant Mega Boulder
      ctx.save();
      ctx.translate(pos.sx, pos.sy);
      ctx.rotate(this.ballSpin * 0.4);
      const grad = ctx.createRadialGradient(-radius * 0.3, -radius * 0.3, 4, 0, 0, radius * 1.25);
      grad.addColorStop(0, '#948a7e');
      grad.addColorStop(1, '#3d352e');
      ctx.fillStyle = grad;
      ctx.strokeStyle = '#1f1916';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const rr = radius * (i % 2 === 0 ? 1.25 : 1.08);
        if (i === 0) ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
        else ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Glowing molten lava crack lines
      ctx.strokeStyle = '#ff6a14';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-radius * 0.6, -radius * 0.3);
      ctx.lineTo(0, 0);
      ctx.lineTo(radius * 0.7, -radius * 0.2);
      ctx.moveTo(0, 0);
      ctx.lineTo(-radius * 0.2, radius * 0.7);
      ctx.stroke();
      ctx.restore();
    } else if (b.special === 'zappy') {
      this.drawBananaDecoy(ctx, b.x, b.y, b.z, 1.35);
    } else {
      // Draw Pre-Rendered Pixar Soccer Ball!
      if (this.ballImg.complete && this.ballImg.naturalWidth > 0) {
        ctx.save();
        ctx.translate(pos.sx, pos.sy);
        ctx.rotate(this.ballSpin);
        ctx.drawImage(this.ballImg, -radius, -radius, radius * 2, radius * 2);
        ctx.restore();
      } else {
        ctx.fillStyle = '#fff';
        ctx.beginPath();
        ctx.arc(pos.sx, pos.sy, radius, 0, Math.PI * 2);
        ctx.fill();
      }

      // Target A Glowing Stylized Fiery Phoenix Soaring Right Above the Ball!
      if (b.special === 'blaze') {
        const ang = Math.atan2(b.vz, b.vx);
        this.drawFieryPhoenix(ctx, pos.sx, pos.sy - radius * 1.15, uiScale, ang);
      } else if (b.special === 'finley') {
        const ang = Math.atan2(b.vz, b.vx);
        this.drawFlyingFish(ctx, pos.sx, pos.sy - radius * 0.6, uiScale, ang);
      }
    }
  }

  private drawFieryPhoenix(ctx: CanvasRenderingContext2D, sx: number, sy: number, sc: number, angle: number): void {
    const flap = Math.sin(this.time * 20) * 0.38;
    const flip = Math.cos(angle) < 0 ? -1 : 1;
    ctx.save();
    ctx.translate(sx, sy);
    ctx.scale(flip * sc * 1.15, sc * 1.15);
    ctx.globalCompositeOperation = 'lighter';

    // Luminous warm outer flame aura
    const aura = ctx.createRadialGradient(0, 0, 8, 0, 0, 68);
    aura.addColorStop(0, 'rgba(255, 240, 140, 0.95)');
    aura.addColorStop(0.45, 'rgba(255, 130, 20, 0.65)');
    aura.addColorStop(1, 'rgba(255, 60, 0, 0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(0, 0, 68, 0, Math.PI * 2);
    ctx.fill();

    // Sculpted flapping golden-orange phoenix wings & sweeping tail
    ctx.fillStyle = '#ff922b';
    ctx.strokeStyle = '#fff3b0';
    ctx.lineWidth = 2.5;
    for (const wy of [-1, 1]) {
      ctx.save();
      ctx.rotate(wy * (0.28 + flap));
      ctx.beginPath();
      ctx.moveTo(6, 0);
      ctx.quadraticCurveTo(-8, wy * 44, -42, wy * 52);
      ctx.quadraticCurveTo(-24, wy * 18, -14, wy * 4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    // Radiant bird body & beak
    ctx.fillStyle = '#ffe45e';
    ctx.beginPath();
    ctx.ellipse(6, 0, 18, 9, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(22, -4);
    ctx.lineTo(34, 0);
    ctx.lineTo(22, 5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  private drawFlyingFish(ctx: CanvasRenderingContext2D, sx: number, sy: number, sc: number, angle: number): void {
    const flip = Math.cos(angle) < 0 ? -1 : 1;
    ctx.save();
    ctx.translate(sx, sy);
    ctx.scale(flip * sc * 1.1, sc * 1.1);
    const grad = ctx.createLinearGradient(0, -18, 0, 18);
    grad.addColorStop(0, '#0ea5e9');
    grad.addColorStop(0.55, '#67e8f9');
    grad.addColorStop(1, '#e0f2fe');
    ctx.fillStyle = grad;
    ctx.strokeStyle = '#0c4a6e';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(4, 0, 28, 15, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-22, 0);
    ctx.lineTo(-40, -16);
    ctx.lineTo(-34, 0);
    ctx.lineTo(-40, 16);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(18, -4, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(19.5, -4, 2.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawBananaDecoy(ctx: CanvasRenderingContext2D, x: number, y: number, z: number, mult = 1): void {
    const pos = this.project(x, y, z);
    const s = (this.vp.w / 1280) * pos.scale * mult;
    ctx.save();
    ctx.translate(pos.sx, pos.sy);
    ctx.rotate(this.time * 12);
    ctx.scale(s, s);
    ctx.fillStyle = '#ffe14a';
    ctx.strokeStyle = '#7c470b';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, -6, 20, 0.25, Math.PI - 0.25);
    ctx.quadraticCurveTo(0, 6, 19, -2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  private drawStar(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string, stroke: string): void {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = (i * Math.PI) / 5 - Math.PI / 2;
      const rad = i % 2 === 0 ? r : r * 0.45;
      if (i === 0) ctx.moveTo(x + Math.cos(a) * rad, y + Math.sin(a) * rad);
      else ctx.lineTo(x + Math.cos(a) * rad, y + Math.sin(a) * rad);
    }
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 2;
    ctx.fill();
    ctx.stroke();
  }
}
