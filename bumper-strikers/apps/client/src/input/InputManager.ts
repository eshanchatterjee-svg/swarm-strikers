import type { PlayerInput } from '@bumper/shared';

/**
 * Hybrid Football + Twin-Stick Mouse Weapon Control Scheme:
 * - WASD / Arrows / Left Stick: Move & dribble smoothly
 * - Mouse Cursor / Right Stick: Aim weapons (Zap Blaster, Boom Bazooka, Hammer, Glove) & Q Super-Attacks!
 * - J / LMB (hold & release) / A: Charge Shoot soccer ball (full charge at 100% fires Super!)
 * - K / RMB / B: Smart Pass to highlighted teammate (or quick intercept step off-ball)
 * - Space / X: Context Tackle (Close = Punch, Far = Slide Tackle — uses Tackle Meter)
 * - E / Y: Fire/Use Held Power-Up Weapon/Gadget (aimed at Mouse!) or Hero Skill
 * - Q / RB: Cast Telegraphed Lethal Super-Attack (aimed & steered with Mouse!)
 */
export class InputManager {
  private keys = new Set<string>();
  private mouseDownLeft = false;
  private mouseClickStartedOnWeapon = false;
  private holdingAimWeapon = false;
  private mouseNdc: { x: number; y: number } | null = null;
  private mouseActive = false;

  // 130ms input buffer timestamps so actions feel ultra snappy!
  private bufKick = 0;
  private bufMouseFire = 0;
  private bufPass = 0;
  private bufSlide = 0;
  private bufPowerUp = 0;
  private bufSpecial = 0;
  private prevGpButtons: boolean[] = [];

  public onPing?: (text: string) => void;

  constructor(canvas: HTMLCanvasElement) {
    window.addEventListener('keydown', (e) => {
      if (document.activeElement?.tagName === 'INPUT') return;
      this.keys.add(e.code);
      if (e.code === 'KeyJ') this.bufKick = 0.13;
      if (e.code === 'KeyK') this.bufPass = 0.13;
      if (e.code === 'Space') {
        e.preventDefault();
        this.bufSlide = 0.13;
      }
      if (e.code === 'KeyE') this.bufPowerUp = 0.13;
      if (e.code === 'KeyQ' || e.code === 'KeyF') this.bufSpecial = 0.13;

      if (e.code === 'Digit1') this.onPing?.('PASS!');
      if (e.code === 'Digit2') this.onPing?.('SHOOT!');
      if (e.code === 'Digit3') this.onPing?.('KO THEM!');
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    const updateMousePos = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      this.mouseNdc = {
        x: ((e.clientX - rect.left) / rect.width) * 2 - 1,
        y: -((e.clientY - rect.top) / rect.height) * 2 + 1,
      };
      this.mouseActive = true;
    };

    window.addEventListener('mousemove', updateMousePos);

    canvas.addEventListener('mousedown', (e) => {
      updateMousePos(e);
      if (e.button === 0) {
        this.mouseDownLeft = true;
        if (this.holdingAimWeapon) {
          this.mouseClickStartedOnWeapon = true;
          this.bufMouseFire = 0.13;
        } else {
          this.mouseClickStartedOnWeapon = false;
          this.bufKick = 0.13;
        }
      } else if (e.button === 2) {
        this.bufPass = 0.13;
      }
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) {
        this.mouseDownLeft = false;
        this.mouseClickStartedOnWeapon = false;
      }
    });

    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  public setWeaponInHand(holding: boolean): void {
    this.holdingAimWeapon = holding;
  }

  public getMouseNdc(): { x: number; y: number } | null {
    return this.mouseActive ? this.mouseNdc : null;
  }

  public sample(
    dt: number,
    currentAim: number,
    playerPos?: { x: number; z: number },
    mouseWorld?: { x: number; z: number } | null,
  ): PlayerInput {
    this.bufKick = Math.max(0, this.bufKick - dt);
    this.bufMouseFire = Math.max(0, this.bufMouseFire - dt);
    this.bufPass = Math.max(0, this.bufPass - dt);
    this.bufSlide = Math.max(0, this.bufSlide - dt);
    this.bufPowerUp = Math.max(0, this.bufPowerUp - dt);
    this.bufSpecial = Math.max(0, this.bufSpecial - dt);

    let mx = 0;
    let mz = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) mz -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) mz += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) mx -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) mx += 1;

    let kickHeld = (this.mouseDownLeft && !this.mouseClickStartedOnWeapon) || this.keys.has('KeyJ');
    const sprintHeld = false; // Sprint is power-up only!

    let weaponAimAngle: number | undefined;
    let aimTargetX: number | undefined;
    let aimTargetZ: number | undefined;

    // Plug-and-play Xbox / DualSense Gamepad support (Right Stick aims weapons!)
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const gp = pads[0];
    if (gp) {
      if (Math.abs(gp.axes[0]) > 0.18) mx = gp.axes[0];
      if (Math.abs(gp.axes[1]) > 0.18) mz = gp.axes[1];
      if (gp.axes.length >= 4 && Math.hypot(gp.axes[2], gp.axes[3]) > 0.25) {
        this.mouseActive = false;
        weaponAimAngle = Math.atan2(gp.axes[3], gp.axes[2]);
        if (playerPos) {
          aimTargetX = playerPos.x + Math.cos(weaponAimAngle) * 14;
          aimTargetZ = playerPos.z + Math.sin(weaponAimAngle) * 14;
        }
      }
      const pressed = (idx: number) => Boolean(gp.buttons[idx]?.pressed);
      const rising = (idx: number) => pressed(idx) && !this.prevGpButtons[idx];
      if (rising(0) || rising(7)) this.bufKick = 0.13;   // A / RT = Shoot
      if (pressed(0) || pressed(7)) kickHeld = true;
      if (rising(1)) this.bufPass = 0.13;                // B = Smart Pass
      if (rising(2)) this.bufSlide = 0.13;               // X = Context Tackle
      if (rising(3)) this.bufPowerUp = 0.13;             // Y = Power-Up / Skill
      if (rising(5)) this.bufSpecial = 0.13;             // RB = Special Beam
      this.prevGpButtons = gp.buttons.map((b) => b.pressed);
    }

    // Mouse World Raycast Aiming for Weapons & Telegraphed Super-Attacks!
    if (this.mouseActive && mouseWorld && playerPos) {
      const dx = mouseWorld.x - playerPos.x;
      const dz = mouseWorld.z - playerPos.z;
      if (Math.hypot(dx, dz) > 0.35) {
        weaponAimAngle = Math.atan2(dz, dx);
      } else {
        weaponAimAngle = currentAim;
      }
      aimTargetX = mouseWorld.x;
      aimTargetZ = mouseWorld.z;
    }

    // Movement-Direction Aim for natural dribbling (mouse aim only activates when holding a weapon or casting Q!)
    const aimAngle = Math.hypot(mx, mz) > 0.15 ? Math.atan2(mz, mx) : currentAim;

    const input: PlayerInput = {
      moveX: mx,
      moveZ: mz,
      aimAngle: Number.isNaN(aimAngle) ? 0 : aimAngle,
      weaponAimAngle,
      aimTargetX,
      aimTargetZ,
      mouseFirePressed: this.bufMouseFire > 0,
      kickPressed: this.bufKick > 0,
      kickHeld,
      passPressed: this.bufPass > 0,
      sprintHeld,
      dashPressed: this.bufSlide > 0,
      brawlPressed: this.bufPowerUp > 0,
      specialPressed: this.bufSpecial > 0,
    };

    this.bufKick = 0;
    this.bufMouseFire = 0;
    this.bufPass = 0;
    this.bufSlide = 0;
    this.bufPowerUp = 0;
    this.bufSpecial = 0;
    return input;
  }
}
