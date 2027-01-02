/**
 * Graphics quality presets + Auto frame-time governor (target: 60 FPS).
 *
 * Auto picks a starting preset from the device, then steps down when the rolling average
 * frame time stays above 17.5 ms and steps up (at most once per session) after 8 s below 12 ms.
 * The user's choice (Auto / High / Medium / Low) is persisted in localStorage.
 */
export type QualityLevel = 'high' | 'medium' | 'low';
export type QualityMode = 'auto' | QualityLevel;

export interface QualityPreset {
  level: QualityLevel;
  /** Device pixel ratio cap. */
  dpr: number;
  /** MSAA samples on the composer target (0 => FXAA pass instead). */
  msaa: number;
  /** Ground-truth ambient occlusion (half resolution). */
  gtao: boolean;
  /** GTAO hemisphere samples per pixel (High: 10, Medium: 6, Low: 0). */
  gtaoSamples: number;
  /** Poisson bilateral denoise samples for GTAO. */
  gtaoPdSamples: number;
  /** GTAO blend intensity (High: 1.0, Medium: 0.88, Low: 0). */
  gtaoBlend: number;
  bloom: boolean;
  shadowMap: number;
  /** MeshPhysicalMaterial clearcoat / sheen on toy plastic, foam and felt. */
  physical: boolean;
  /** Angled warm stadium floodlight spotlights (specular rim highlights; High + Medium). */
  floodLights: boolean;
  /** Dust / snow / grit motes. */
  motes: number;
  /** Miniature tilt-shift blur. */
  tiltShift: boolean;
}

export const PRESETS: Record<QualityLevel, QualityPreset> = {
  high: {
    level: 'high',
    dpr: 2,
    msaa: 4,
    gtao: true,
    gtaoSamples: 8,
    gtaoPdSamples: 8,
    gtaoBlend: 1.0,
    bloom: true,
    shadowMap: 3072,
    physical: true,
    floodLights: true,
    motes: 320,
    tiltShift: true,
  },
  medium: {
    level: 'medium',
    dpr: 1.5,
    msaa: 4,
    gtao: true,
    gtaoSamples: 6,
    gtaoPdSamples: 6,
    gtaoBlend: 0.88,
    bloom: true,
    shadowMap: 2048,
    physical: false,
    floodLights: true,
    motes: 180,
    tiltShift: true,
  },
  low: {
    level: 'low',
    dpr: 1,
    msaa: 2,
    gtao: false,
    gtaoSamples: 0,
    gtaoPdSamples: 0,
    gtaoBlend: 0,
    bloom: false,
    shadowMap: 1024,
    physical: false,
    floodLights: false,
    motes: 0,
    tiltShift: false,
  },
};

const ORDER: QualityLevel[] = ['low', 'medium', 'high'];
const MODES: QualityMode[] = ['auto', 'high', 'medium', 'low'];
const STORE_KEY = 'bs.gfx';

const STEP_DOWN_MS = 17.5;
const STEP_UP_MS = 12;
const STEP_UP_HOLD_S = 8;
const WINDOW = 90;
const COOLDOWN_S = 3;

function initialAutoLevel(): QualityLevel {
  const nav = navigator as Navigator & { deviceMemory?: number };
  const touch = matchMedia('(pointer: coarse)').matches;
  if (touch || (nav.deviceMemory !== undefined && nav.deviceMemory <= 4)) return 'medium';
  return 'high';
}

export class QualityManager {
  public mode: QualityMode;
  public level: QualityLevel;
  private listeners: ((p: QualityPreset) => void)[] = [];
  private samples: number[] = [];
  private sum = 0;
  private cooldown = COOLDOWN_S;
  private fastFor = 0;
  private steppedUp = false;
  private fpsEl: HTMLDivElement | null = null;
  private fpsAcc = 0;
  private fpsFrames = 0;

  constructor() {
    let saved: string | null = null;
    try {
      saved = localStorage.getItem(STORE_KEY);
    } catch {
      /* storage blocked */
    }
    this.mode = (MODES as string[]).includes(saved ?? '') ? (saved as QualityMode) : 'auto';
    this.level = this.mode === 'auto' ? initialAutoLevel() : this.mode;

    if (new URLSearchParams(location.search).has('fps')) {
      this.fpsEl = document.createElement('div');
      this.fpsEl.style.cssText =
        'position:fixed;left:12px;top:10px;z-index:99;padding:5px 9px;border-radius:7px;border:2px solid #141c2c;background:#141c2cd9;color:#ffe45e;font:700 11.5px/1.35 ui-monospace,monospace;pointer-events:none;white-space:pre;box-shadow:0 3px 0 #141c2c';
      document.body.appendChild(this.fpsEl);
    }
  }

  get preset(): QualityPreset {
    return PRESETS[this.level];
  }

  onChange(fn: (p: QualityPreset) => void): void {
    this.listeners.push(fn);
  }

  /** Cycle Auto -> High -> Medium -> Low -> Auto. Returns the new mode. */
  cycle(): QualityMode {
    const next = MODES[(MODES.indexOf(this.mode) + 1) % MODES.length];
    this.setMode(next);
    return next;
  }

  setMode(mode: QualityMode): void {
    this.mode = mode;
    try {
      localStorage.setItem(STORE_KEY, mode);
    } catch {
      /* storage blocked */
    }
    this.steppedUp = false;
    this.setLevel(mode === 'auto' ? initialAutoLevel() : mode);
  }

  label(): string {
    return this.mode === 'auto' ? `Auto (${this.level[0].toUpperCase()}${this.level.slice(1)})` : this.mode[0].toUpperCase() + this.mode.slice(1);
  }

  shortLabel(): string {
    const map: Record<QualityLevel, string> = { high: 'High', medium: 'Med', low: 'Low' };
    return this.mode === 'auto' ? 'Auto' : map[this.mode];
  }

  private setLevel(level: QualityLevel): void {
    this.resetWindow();
    this.cooldown = COOLDOWN_S;
    if (level === this.level) {
      this.listeners.forEach((fn) => fn(this.preset));
      return;
    }
    this.level = level;
    this.listeners.forEach((fn) => fn(this.preset));
  }

  private resetWindow(): void {
    this.samples.length = 0;
    this.sum = 0;
    this.fastFor = 0;
  }

  /**
   * Feed one frame interval (seconds). `active` = a match is on screen (menus don't count).
   * `info` is used only for the ?fps overlay.
   */
  sample(
    dt: number,
    active: boolean,
    info?: { calls: number; triangles: number },
    mem?: { geometries: number; textures: number },
  ): void {
    if (this.fpsEl) {
      this.fpsAcc += dt;
      this.fpsFrames++;
      if (this.fpsAcc >= 0.5) {
        const ms = (this.fpsAcc / this.fpsFrames) * 1000;
        const rLine = info ? `\ncalls ${info.calls}  tris ${(info.triangles / 1000).toFixed(0)}k` : '';
        const mLine = mem ? `\ngeo ${mem.geometries}  tex ${mem.textures}` : '';
        this.fpsEl.textContent = `${(1000 / ms).toFixed(0)} fps  ${ms.toFixed(1)} ms\n${this.label()}${rLine}${mLine}`;
        this.fpsAcc = 0;
        this.fpsFrames = 0;
      }
    }

    if (this.mode !== 'auto' || !active || dt <= 0 || dt > 0.1 || document.hidden) return;
    if (this.cooldown > 0) {
      this.cooldown -= dt;
      return;
    }
    const ms = dt * 1000;
    this.samples.push(ms);
    this.sum += ms;
    if (this.samples.length > WINDOW) this.sum -= this.samples.shift()!;
    if (this.samples.length < WINDOW) return;

    const avg = this.sum / this.samples.length;
    const idx = ORDER.indexOf(this.level);
    if (avg > STEP_DOWN_MS && idx > 0) {
      this.setLevel(ORDER[idx - 1]);
      return;
    }
    if (avg < STEP_UP_MS && idx < ORDER.length - 1 && !this.steppedUp) {
      this.fastFor += dt;
      if (this.fastFor >= STEP_UP_HOLD_S) {
        this.steppedUp = true;
        this.setLevel(ORDER[idx + 1]);
      }
    } else {
      this.fastFor = 0;
    }
  }
}
