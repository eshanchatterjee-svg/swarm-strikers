import type { KoCause, SimEventType } from '@bumper/shared';

export class SoundEngine {
  private ctx: AudioContext | null = null;
  public muted = false;
  public bgmMuted = false;

  // Mild Sunny Arcade Sports Procedural BGM Sequencer
  private bgmGain: GainNode | null = null;
  private bgmTimer: number | null = null;
  private bgmStep = 0;
  private bgmDuck = 1.0;

  private ensure(): AudioContext | null {
    if (!this.ctx) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  /**
   * Starts a mild, warm, breezy indie-sports background groove (~114 BPM).
   * Safe to call repeatedly — idempotent once running.
   */
  public startMusic(): void {
    const ctx = this.ensure();
    if (!ctx) return;

    if (!this.bgmGain) {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 1450;
      filter.Q.value = 0.7;

      const gain = ctx.createGain();
      gain.gain.value = this.bgmMuted ? 0 : 0.13 * this.bgmDuck;
      filter.connect(gain);
      gain.connect(ctx.destination);
      this.bgmGain = gain;
      (this.bgmGain as unknown as { _in: AudioNode })._in = filter;
    }

    if (this.bgmTimer !== null) return;

    // 4-bar sunny progression: Cmaj7 -> Am7 -> Fmaj7 -> G6 (16 eighth-note steps per loop = 32 steps)
    const chords: number[][] = [
      [261.63, 329.63, 392.0, 493.88], // Cmaj7
      [220.0, 261.63, 329.63, 392.0],  // Am7
      [174.61, 220.0, 261.63, 329.63], // Fmaj7
      [196.0, 246.94, 293.66, 329.63], // G6
    ];
    const bassRoots = [130.81, 110.0, 87.31, 98.0];
    const melodyNotes = [
      523.25, 0, 587.33, 659.25, 0, 587.33, 523.25, 392.0,
      440.0, 0, 523.25, 587.33, 0, 523.25, 440.0, 0,
      349.23, 0, 440.0, 523.25, 0, 587.33, 523.25, 440.0,
      392.0, 0, 493.88, 587.33, 659.25, 0, 587.33, 0,
    ];

    const stepMs = 263; // ~114 BPM eighth-note groove
    this.bgmTimer = window.setInterval(() => {
      if (!this.ctx || !this.bgmGain || this.bgmMuted || this.ctx.state !== 'running') return;
      const dest = (this.bgmGain as unknown as { _in: AudioNode })._in;
      const now = this.ctx.currentTime + 0.02;
      const step = this.bgmStep % 32;
      const bar = Math.floor(step / 8);
      const sub = step % 8;

      // Soft warm Rhodes/marimba chord pad on beats 0 & 4
      if (sub === 0 || sub === 4) {
        const vol = sub === 0 ? 0.14 : 0.08;
        for (const freq of chords[bar]) {
          this.bgmNote(this.ctx, dest, now, 'triangle', freq, 0.42, vol);
        }
      }

      // Bouncy soft plucked bassline on 0, 3, 6
      if (sub === 0 || sub === 3 || sub === 6) {
        const root = bassRoots[bar] * (sub === 6 ? 1.5 : 1);
        this.bgmNote(this.ctx, dest, now, 'sine', root, 0.24, 0.26);
      }

      // Breezy playful marimba melody hook
      const mel = melodyNotes[step];
      if (mel > 0) {
        this.bgmNote(this.ctx, dest, now, 'sine', mel, 0.19, 0.11);
      }

      // Ultra-mild soft kick/shaker pulse
      if (sub === 0 || sub === 4) {
        this.bgmKick(this.ctx, dest, now, 0.18);
      } else if (sub % 2 === 1) {
        this.bgmTick(this.ctx, dest, now, 0.045);
      }

      this.bgmStep++;
    }, stepMs);
  }

  public setMusicMuted(muted: boolean): void {
    this.bgmMuted = muted;
    this.syncBgmVolume();
  }

  public setMusicDuck(duck: number): void {
    this.bgmDuck = duck;
    this.syncBgmVolume();
  }

  private syncBgmVolume(): void {
    if (!this.bgmGain || !this.ctx) return;
    const target = this.bgmMuted ? 0 : 0.13 * this.bgmDuck;
    this.bgmGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.08);
  }

  private bgmNote(
    ctx: AudioContext,
    dest: AudioNode,
    start: number,
    wave: OscillatorType,
    freq: number,
    dur: number,
    vol: number,
  ): void {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = wave;
    osc.frequency.setValueAtTime(freq, start);
    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(vol, start + 0.018);
    g.gain.exponentialRampToValueAtTime(0.0008, start + dur);
    osc.connect(g);
    g.connect(dest);
    osc.start(start);
    osc.stop(start + dur + 0.02);
  }

  private bgmKick(ctx: AudioContext, dest: AudioNode, start: number, vol: number): void {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(115, start);
    osc.frequency.exponentialRampToValueAtTime(42, start + 0.11);
    g.gain.setValueAtTime(vol, start);
    g.gain.exponentialRampToValueAtTime(0.001, start + 0.12);
    osc.connect(g);
    g.connect(dest);
    osc.start(start);
    osc.stop(start + 0.14);
  }

  private bgmTick(ctx: AudioContext, dest: AudioNode, start: number, vol: number): void {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(2400, start);
    osc.frequency.exponentialRampToValueAtTime(900, start + 0.03);
    g.gain.setValueAtTime(vol, start);
    g.gain.exponentialRampToValueAtTime(0.0008, start + 0.035);
    osc.connect(g);
    g.connect(dest);
    osc.start(start);
    osc.stop(start + 0.045);
  }

  public play(type: SimEventType, koCause?: KoCause): void {
    if (this.muted) return;
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;

    switch (type) {
      case 'kick':
        this.tone(ctx, now, 'triangle', 190, 75, 0.11, 0.22);
        break;
      case 'pass':
        this.tone(ctx, now, 'sine', 340, 190, 0.08, 0.16);
        break;
      case 'slide':
        this.tone(ctx, now, 'sawtooth', 140, 68, 0.16, 0.14);
        break;
      case 'punch':
        this.tone(ctx, now, 'square', 220, 72, 0.11, 0.24);
        break;
      case 'glove':
        this.tone(ctx, now, 'sawtooth', 260, 60, 0.18, 0.26);
        this.tone(ctx, now + 0.04, 'triangle', 460, 140, 0.14, 0.18);
        break;
      case 'laser':
        this.tone(ctx, now, 'sawtooth', 1200, 320, 0.12, 0.18);
        break;
      case 'rocket':
        this.tone(ctx, now, 'sawtooth', 180, 48, 0.28, 0.26);
        this.tone(ctx, now + 0.04, 'triangle', 320, 80, 0.24, 0.2);
        break;
      case 'boomerang':
        this.tone(ctx, now, 'triangle', 440, 880, 0.14, 0.2);
        this.tone(ctx, now + 0.1, 'sine', 880, 420, 0.18, 0.18);
        break;
      case 'freeze':
        this.tone(ctx, now, 'sine', 1320, 1760, 0.16, 0.2);
        this.tone(ctx, now + 0.06, 'triangle', 980, 1560, 0.22, 0.16);
        break;
      case 'meteor':
        this.tone(ctx, now, 'sawtooth', 150, 32, 0.48, 0.32);
        this.tone(ctx, now + 0.05, 'square', 220, 46, 0.38, 0.22);
        break;
      case 'telegraph':
        // Rising danger charge-up alert whine so opponents HEAR the Special Attack coming!
        this.tone(ctx, now, 'sine', 340, 1180, 0.65, 0.2);
        this.tone(ctx, now + 0.12, 'triangle', 510, 1480, 0.52, 0.12);
        break;
      case 'beam':
        // Massive Hyper Energy Beam blast!
        this.tone(ctx, now, 'sawtooth', 520, 110, 0.42, 0.28);
        this.tone(ctx, now + 0.02, 'square', 880, 210, 0.36, 0.2);
        break;
      case 'barrel_crack':
        this.tone(ctx, now, 'square', 680, 440, 0.14, 0.18);
        this.tone(ctx, now + 0.14, 'square', 880, 620, 0.12, 0.16);
        break;
      case 'barrel_boom':
        this.tone(ctx, now, 'sawtooth', 130, 34, 0.45, 0.32);
        this.tone(ctx, now + 0.04, 'square', 240, 52, 0.35, 0.24);
        break;
      case 'pickup':
        this.tone(ctx, now, 'triangle', 520, 780, 0.1, 0.18);
        this.tone(ctx, now + 0.07, 'sine', 780, 1120, 0.14, 0.18);
        break;
      case 'hammer':
        this.tone(ctx, now, 'square', 150, 48, 0.22, 0.28);
        this.tone(ctx, now + 0.04, 'sawtooth', 380, 90, 0.2, 0.22);
        break;
      case 'magnet':
        this.tone(ctx, now, 'sine', 320, 920, 0.24, 0.2);
        this.tone(ctx, now + 0.06, 'triangle', 640, 1180, 0.18, 0.14);
        break;
      case 'slip':
        // Classic cartoon banana slip whistle!
        this.tone(ctx, now, 'sine', 420, 1280, 0.15, 0.22);
        this.tone(ctx, now + 0.14, 'sine', 1200, 260, 0.22, 0.2);
        break;
      case 'bank':
        this.tone(ctx, now, 'sine', 520, 780, 0.12, 0.18);
        break;
      case 'bumper':
        this.tone(ctx, now, 'sine', 260, 640, 0.18, 0.24);
        this.tone(ctx, now + 0.04, 'triangle', 480, 880, 0.14, 0.14);
        break;
      case 'shove':
        this.tone(ctx, now, 'sawtooth', 160, 62, 0.13, 0.18);
        break;
      case 'brawl':
        this.tone(ctx, now, 'square', 300, 140, 0.16, 0.15);
        break;
      case 'parry':
        this.tone(ctx, now, 'sine', 700, 1300, 0.2, 0.22);
        break;
      case 'special':
        this.tone(ctx, now, 'sawtooth', 260, 820, 0.28, 0.22);
        this.tone(ctx, now + 0.05, 'triangle', 520, 1040, 0.24, 0.18);
        break;
      case 'ko':
        if (koCause === 'ice') {
          // Crystalline glass-shatter cascade!
          this.tone(ctx, now, 'triangle', 2200, 920, 0.12, 0.22);
          this.tone(ctx, now + 0.03, 'sine', 2950, 1400, 0.14, 0.18);
          this.tone(ctx, now + 0.07, 'triangle', 1750, 620, 0.16, 0.18);
        } else if (koCause === 'launch') {
          // Smash Bros launch boom -> sky whistle -> cartoon "PING!" star chime!
          this.tone(ctx, now, 'square', 200, 64, 0.14, 0.26);
          this.tone(ctx, now + 0.06, 'sine', 380, 1240, 0.42, 0.16);
          this.tone(ctx, now + 0.68, 'sine', 1760, 2637, 0.24, 0.24);
        } else if (koCause === 'beam') {
          // High-voltage electric zap-crackle KO!
          this.tone(ctx, now, 'sawtooth', 920, 240, 0.22, 0.22);
          this.tone(ctx, now + 0.05, 'square', 640, 180, 0.24, 0.18);
        } else if (koCause === 'slash') {
          // Crisp anime crescent slice KO!
          this.tone(ctx, now, 'triangle', 1480, 420, 0.16, 0.24);
          this.tone(ctx, now + 0.05, 'sine', 1960, 1180, 0.18, 0.16);
        } else {
          // Heavy cartoon blast KO!
          this.tone(ctx, now, 'sawtooth', 165, 38, 0.26, 0.28);
          this.tone(ctx, now + 0.06, 'sine', 720, 220, 0.28, 0.2);
        }
        break;
      case 'goal':
      case 'team_wipe':
      case 'round_win':
        this.tone(ctx, now, 'triangle', 523.25, 523.25, 0.14, 0.22);
        this.tone(ctx, now + 0.1, 'triangle', 659.25, 659.25, 0.14, 0.22);
        this.tone(ctx, now + 0.2, 'triangle', 783.99, 1046.5, 0.34, 0.26);
        break;
      case 'ping':
        this.tone(ctx, now, 'sine', 660, 880, 0.09, 0.12);
        break;
    }
  }

  private tone(
    ctx: AudioContext,
    start: number,
    wave: OscillatorType,
    f0: number,
    f1: number,
    dur: number,
    vol: number,
  ): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = wave;
    osc.frequency.setValueAtTime(f0, start);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), start + dur);
    gain.gain.setValueAtTime(vol, start);
    gain.gain.exponentialRampToValueAtTime(0.001, start + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + dur + 0.02);
  }
}
