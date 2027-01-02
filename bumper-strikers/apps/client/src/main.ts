import './styles.css';
import GUI from 'lil-gui';
import {
  DEFAULT_TUNING,
  DRAFT_CARDS,
  HEROES,
  HERO_LIST,
  SUPER_ATTACK_META,
  type BiomeId,
  type HatId,
  type HeroId,
  type SimSnapshot,
  type Team,
} from '@bumper/shared';
import { DioramaRenderer } from './render/DioramaRenderer';
import { HeroShowcaseRenderer } from './render/HeroShowcaseRenderer';
import { getPortrait } from './render/PortraitBaker';
import { bakeWeapon3dAssets } from './render/WeaponAssetBaker';
import type { QualityMode } from './render/Quality';
import { InputManager } from './input/InputManager';
import { SoundEngine } from './audio/SoundEngine';
import { SessionController, type LobbyInfo } from './net/SessionController';

const canvasRoot = document.getElementById('canvas-root')!;
const koFlashEl = document.getElementById('ko-flash')!;
const labelLayer = document.getElementById('label-layer')!;
const popupLayer = document.getElementById('popup-layer')!;
const nameTags = new Map<string, HTMLDivElement>();
const hudEl = document.getElementById('hud')!;
const menuOverlay = document.getElementById('menu-overlay')!;
const heroSelectOverlay = document.getElementById('hero-select-overlay')!;
const lobbyOverlay = document.getElementById('lobby-overlay')!;
const draftOverlay = document.getElementById('draft-overlay')!;
const gameOverOverlay = document.getElementById('gameover-overlay')!;

const renderer = new DioramaRenderer(canvasRoot);
const showcase = new HeroShowcaseRenderer(document.getElementById('hero-stage-host')!);
const input = new InputManager(renderer.canvas);
const sound = new SoundEngine();
const session = new SessionController();
const weaponAssets = bakeWeapon3dAssets();

let selectedHero: HeroId = 'blaze';
let selectedHat: HatId = 'default';
let selectedBiome: BiomeId = 'meadow';
let selectedSize = 3;
let previewTeam: Team = 0;
let pendingLaunchMode: 'solo' | 'sandbox' | 'menu' = 'solo';
let hitstopTimer = 0;
let lastDraftRound = -1;
let currentRoomCode = '';

const HERO_NUMS: Record<HeroId, string> = {
  blaze: '#07',
  bouldo: '#99',
  zappy: '#10',
  finley: '#01',
};

// Expose clean studio portrait capture helper for Character Sheet generation & visual QA
(window as unknown as Record<string, unknown>).__exportHeroSheet = () => {
  const out: Record<string, string> = {};
  for (const hid of HERO_LIST) {
    out[`${hid}_blue_front`] = showcase.renderPortraitDataUrl(hid, 0, 'default', { width: 420, height: 460, yaw: 0.44, showPodium: true });
    out[`${hid}_coral_front`] = showcase.renderPortraitDataUrl(hid, 1, 'default', { width: 420, height: 460, yaw: -0.44, showPodium: true });
    out[`${hid}_blue_back`] = showcase.renderPortraitDataUrl(hid, 0, 'default', { width: 340, height: 380, yaw: Math.PI + 0.38, showPodium: true });
  }
  return out;
};

// =========================================================
// VISUAL 3D HERO PICKER (TITLE + HERO SELECT + ONLINE LOBBY)
// =========================================================
const heroPicker = document.getElementById('hero-picker')!;
const heroSelectGrid = document.getElementById('hero-select-grid')!;
const lobbyHeroPicker = document.getElementById('lobby-hero-picker')!;

function renderAllHeroPickers(): void {
  heroPicker.innerHTML = '';
  heroSelectGrid.innerHTML = '';
  lobbyHeroPicker.innerHTML = '';

  for (const hid of HERO_LIST) {
    const h = HEROES[hid];
    const thumbUrl = showcase.renderPortraitDataUrl(hid, previewTeam, selectedHat, { width: 180, height: 200, yaw: 0.42, showPodium: false });
    const blueThumbUrl = showcase.renderPortraitDataUrl(hid, 0, selectedHat, { width: 160, height: 180, yaw: 0.42, showPodium: false });

    // 1. Title Screen Visual Portrait Strip
    const titleBtn = document.createElement('button');
    titleBtn.className = 'hero-opt' + (hid === selectedHero ? ' on' : '');
    titleBtn.dataset.hero = hid;
    titleBtn.innerHTML = `<img class="hero-thumb" src="${blueThumbUrl}" alt="${h.name}" /><div><b>${h.name}</b><small>${h.role}</small></div>`;
    titleBtn.addEventListener('click', () => selectHero(hid));
    heroPicker.appendChild(titleBtn);

    // 2. Full Pre-Game Hero Select Roster Grid Card
    const cardBtn = document.createElement('button');
    cardBtn.className = 'hs-card' + (hid === selectedHero ? ' on' : '');
    cardBtn.dataset.hero = hid;
    cardBtn.innerHTML = `<img class="hs-card-img" src="${thumbUrl}" alt="${h.name}" /><div class="hs-card-meta"><span class="hs-card-name">${h.name}</span><span class="hs-card-role">${h.role}</span></div>`;
    cardBtn.addEventListener('click', () => selectHero(hid));
    heroSelectGrid.appendChild(cardBtn);

    // 3. Online Lobby Compact Visual Hero Switcher
    const lobBtn = document.createElement('button');
    lobBtn.className = 'lobby-hero-btn' + (hid === selectedHero ? ' on' : '');
    lobBtn.dataset.hero = hid;
    lobBtn.innerHTML = `<img src="${blueThumbUrl}" alt="${h.name}" /><b>${h.name}</b>`;
    lobBtn.addEventListener('click', () => {
      selectHero(hid);
      session.sendSeatUpdate({ hero: hid });
    });
    lobbyHeroPicker.appendChild(lobBtn);
  }
}

function updateHeroShowcasePanel(): void {
  const h = HEROES[selectedHero];
  showcase.setHero(selectedHero, previewTeam, selectedHat);

  const nameEl = document.getElementById('hs-hero-name');
  if (nameEl) nameEl.textContent = h.name;
  const roleEl = document.getElementById('hs-hero-role');
  if (roleEl) roleEl.textContent = h.role;
  const specNameEl = document.getElementById('hs-spec-name');
  if (specNameEl) specNameEl.textContent = h.specialName;
  const specDescEl = document.getElementById('hs-spec-desc');
  if (specDescEl) specDescEl.textContent = h.specialDesc;

  document.querySelectorAll<HTMLElement>('[data-hero]').forEach((el) => {
    el.classList.toggle('on', el.dataset.hero === selectedHero);
  });
}

function selectHero(hid: HeroId): void {
  selectedHero = hid;
  labState.hero = hid;
  updateHeroShowcasePanel();
}

function syncSegGroup(ids: string[], val: string): void {
  for (const id of ids) {
    const el = document.getElementById(id);
    if (!el) continue;
    el.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.val === val));
  }
}

function wireSeg(id: string, cb: (val: string) => void): void {
  const el = document.getElementById(id);
  if (!el) return;
  el.querySelectorAll('button').forEach((btn) => {
    btn.addEventListener('click', () => {
      el.querySelectorAll('button').forEach((b) => b.classList.remove('on'));
      btn.classList.add('on');
      cb(btn.dataset.val || '');
    });
  });
}

const setTeamSize = (v: string) => {
  selectedSize = Number(v) || 3;
  syncSegGroup(['seg-size', 'hs-size-seg'], String(selectedSize));
  renderer.setTeamSize(selectedSize);
};
const setKitStyle = (v: string) => {
  selectedHat = v as HatId;
  syncSegGroup(['seg-hat', 'hs-kit-seg', 'lobby-kit-seg'], selectedHat);
  renderAllHeroPickers();
  updateHeroShowcasePanel();
  if (session.mode === 'online') session.sendSeatUpdate({ hat: selectedHat });
};
const setPitchBiome = (v: string) => {
  selectedBiome = v as BiomeId;
  syncSegGroup(['seg-biome', 'hs-biome-seg'], selectedBiome);
  renderer.setBiome(selectedBiome);
  if (session.mode === 'demo') session.startMenuDemo(selectedBiome);
  if (!heroSelectOverlay.classList.contains('hidden')) {
    renderer.render(lastSnap, session.localPlayerId, 0, true);
  }
};

wireSeg('seg-size', setTeamSize);
wireSeg('hs-size-seg', setTeamSize);
wireSeg('seg-hat', setKitStyle);
wireSeg('hs-kit-seg', setKitStyle);
wireSeg('lobby-kit-seg', setKitStyle);
wireSeg('seg-biome', setPitchBiome);
wireSeg('hs-biome-seg', setPitchBiome);
wireSeg('hs-team-seg', (v) => {
  previewTeam = (Number(v) === 1 ? 1 : 0) as Team;
  renderAllHeroPickers();
  updateHeroShowcasePanel();
});

const nameInput = document.getElementById('inp-name') as HTMLInputElement;
const codeInput = document.getElementById('inp-code') as HTMLInputElement;
const netError = document.getElementById('net-error')!;

function showScreen(screen: 'menu' | 'hero-select' | 'lobby' | 'play'): void {
  menuOverlay.classList.toggle('hidden', screen !== 'menu');
  heroSelectOverlay.classList.toggle('hidden', screen !== 'hero-select');
  lobbyOverlay.classList.toggle('hidden', screen !== 'lobby');
  hudEl.classList.toggle('hidden', screen !== 'play');
  showcase.setActive(screen === 'hero-select');
  if (screen === 'hero-select') {
    updateHeroShowcasePanel();
    requestAnimationFrame(() => showcase.resizeStage());
  }
  if (screen !== 'play') {
    draftOverlay.classList.add('hidden');
    gameOverOverlay.classList.add('hidden');
    guiOpen = false;
    gui.hide();
  }
}

function openHeroSelect(mode: 'solo' | 'sandbox' | 'menu'): void {
  pendingLaunchMode = mode;
  const pill = document.getElementById('hs-mode-pill');
  const confirmBtn = document.getElementById('btn-hs-confirm');
  if (mode === 'sandbox') {
    if (pill) pill.textContent = 'Dev Lab · Bots Frozen';
    if (confirmBtn) confirmBtn.textContent = 'Launch Dev Lab';
  } else if (mode === 'solo') {
    if (pill) pill.textContent = `${selectedSize}v${selectedSize} Solo`;
    if (confirmBtn) confirmBtn.textContent = 'Play Match';
  } else {
    if (pill) pill.textContent = 'Hero Roster';
    if (confirmBtn) confirmBtn.textContent = 'Play Solo';
  }
  showScreen('hero-select');
}

function launchSoloMatch(): void {
  sound.startMusic();
  sound.setMusicDuck(1.0);
  netError.textContent = '';
  lastDraftRound = -1;
  tuneState.freezeBots = false;
  tuneState.sandboxInfiniteMeter = false;
  session.startOfflineMatch({
    name: nameInput.value.trim() || 'Player',
    hero: selectedHero,
    hat: selectedHat,
    teamSize: selectedSize,
    biome: selectedBiome,
  });
  syncTuning();
  gui.controllersRecursive().forEach((c) => c.updateDisplay());
  showScreen('play');
}

function launchDevSandbox(): void {
  sound.startMusic();
  sound.setMusicDuck(0.7);
  netError.textContent = '';
  lastDraftRound = -1;
  session.startOfflineMatch({
    name: nameInput.value.trim() || 'Dev',
    hero: selectedHero,
    hat: selectedHat,
    teamSize: selectedSize,
    biome: selectedBiome,
  });
  session.sim.devEnterSandbox(session.localPlayerId);
  tuneState.freezeBots = true;
  tuneState.sandboxInfiniteMeter = true;
  labState.hero = selectedHero;
  gui.controllersRecursive().forEach((c) => c.updateDisplay());
  guiOpen = true;
  gui.show();
  showScreen('play');
}

document.getElementById('btn-choose-hero')!.addEventListener('click', () => openHeroSelect('menu'));
document.getElementById('btn-play-solo')!.addEventListener('click', () => openHeroSelect('solo'));
document.getElementById('btn-dev-sandbox')!.addEventListener('click', () => openHeroSelect('sandbox'));
document.getElementById('btn-hs-back')!.addEventListener('click', () => showScreen('menu'));
document.getElementById('btn-hs-confirm')!.addEventListener('click', () => {
  if (pendingLaunchMode === 'sandbox') launchDevSandbox();
  else launchSoloMatch();
});

document.getElementById('btn-create-room')!.addEventListener('click', async () => {
  sound.startMusic();
  sound.setMusicDuck(0.55);
  netError.textContent = 'Connecting to Colyseus server...';
  try {
    await session.createOnlineRoom({
      name: nameInput.value.trim() || 'Host',
      hero: selectedHero,
      hat: selectedHat,
      teamSize: selectedSize,
      biome: selectedBiome,
    });
    netError.textContent = '';
    showScreen('lobby');
  } catch {
    netError.textContent = 'Server offline at ws://localhost:2567 — run "pnpm dev" or Play Solo.';
  }
});

document.getElementById('btn-join-room')!.addEventListener('click', async () => {
  const code = codeInput.value.trim().toUpperCase();
  if (code.length < 4) {
    netError.textContent = 'Enter a 4-letter room code first.';
    return;
  }
  netError.textContent = `Joining room ${code}...`;
  try {
    await session.joinOnlineRoom(code, {
      name: nameInput.value.trim() || 'Guest',
      hero: selectedHero,
      hat: selectedHat,
    });
    netError.textContent = '';
    showScreen('lobby');
  } catch {
    netError.textContent = `Room "${code}" not found or server offline.`;
  }
});

const urlRoom = new URLSearchParams(location.search).get('room');
if (urlRoom) codeInput.value = urlRoom.toUpperCase().slice(0, 4);

session.onLobbyUpdate = (lobby: LobbyInfo, myId: string) => {
  currentRoomCode = lobby.code;
  document.getElementById('lobby-code')!.textContent = lobby.code;
  const blueEl = document.getElementById('lobby-blue')!;
  const coralEl = document.getElementById('lobby-coral')!;
  blueEl.innerHTML = '';
  coralEl.innerHTML = '';

  let amHost = false;
  for (const m of lobby.members) {
    if (m.id === myId && m.isHost) amHost = true;
    const row = document.createElement('div');
    row.className = 'lobby-member';
    row.innerHTML = `<span>${m.name}${m.isHost ? ' ★' : ''}</span><span>${HEROES[m.hero].name}</span>`;
    (m.team === 0 ? blueEl : coralEl).appendChild(row);
  }
  const startBtn = document.getElementById('btn-lobby-start') as HTMLButtonElement;
  startBtn.disabled = !amHost;
  startBtn.textContent = amHost ? `START ${lobby.teamSize}v${lobby.teamSize} MATCH` : 'WAITING FOR HOST...';

  if (lobby.started) {
    lastDraftRound = -1;
    showScreen('play');
  }
};

session.onDisconnect = (msg) => {
  netError.textContent = msg;
  session.startMenuDemo(selectedBiome);
  showScreen('menu');
};

document.getElementById('btn-copy-link')!.addEventListener('click', () => {
  const url = `${location.origin}${location.pathname}?room=${currentRoomCode}`;
  navigator.clipboard?.writeText(url).catch(() => {});
  const btn = document.getElementById('btn-copy-link')!;
  btn.textContent = 'COPIED!';
  setTimeout(() => (btn.textContent = 'COPY INVITE LINK'), 1500);
});
document.getElementById('btn-join-blue')!.addEventListener('click', () => session.sendSeatUpdate({ team: 0 }));
document.getElementById('btn-join-coral')!.addEventListener('click', () => session.sendSeatUpdate({ team: 1 }));
document.getElementById('btn-lobby-start')!.addEventListener('click', () => session.startOnlineMatch());
document.getElementById('btn-lobby-leave')!.addEventListener('click', () => {
  session.startMenuDemo(selectedBiome);
  showScreen('menu');
});

document.getElementById('btn-menu')!.addEventListener('click', () => {
  sound.setMusicDuck(0.5);
  session.startMenuDemo(selectedBiome);
  showScreen('menu');
});
document.getElementById('btn-bgm')!.addEventListener('click', (e) => {
  sound.startMusic();
  sound.setMusicMuted(!sound.bgmMuted);
  (e.currentTarget as HTMLButtonElement).textContent = sound.bgmMuted ? 'BGM Off' : 'BGM';
});
document.getElementById('btn-mute')!.addEventListener('click', (e) => {
  sound.muted = !sound.muted;
  (e.currentTarget as HTMLButtonElement).textContent = sound.muted ? 'Muted' : 'SFX';
});
document.getElementById('btn-demo-ko')!.addEventListener('click', () => {
  if (session.mode === 'offline') session.sim.triggerDemoRagdollKO();
});
document.getElementById('btn-sandbox')!.addEventListener('click', () => {
  if (session.mode !== 'offline') return;
  const entering = !tuneState.freezeBots;
  if (entering) {
    session.sim.devEnterSandbox(session.localPlayerId);
    tuneState.freezeBots = true;
    tuneState.sandboxInfiniteMeter = true;
    guiOpen = true;
    gui.show();
  } else {
    tuneState.freezeBots = false;
    tuneState.sandboxInfiniteMeter = false;
    syncTuning();
  }
  gui.controllersRecursive().forEach((c) => c.updateDisplay());
});

input.onPing = (text) => session.sendPing(text);

document.getElementById('btn-rematch')!.addEventListener('click', () => {
  lastDraftRound = -1;
  gameOverOverlay.classList.add('hidden');
  session.requestRematch();
});
document.getElementById('btn-back-menu')!.addEventListener('click', () => {
  session.startMenuDemo(selectedBiome);
  showScreen('menu');
});

// =========================================================
// EXPANDED LIVE DESIGNER DEV PANEL (lil-gui)
// =========================================================
const gui = new GUI({ title: 'Designer Dev Panel', width: 280 });
gui.domElement.style.top = '52px';
gui.domElement.style.right = '16px';
gui.domElement.style.maxHeight = 'calc(100vh - 72px)';
gui.domElement.style.overflowY = 'auto';
gui.hide();

const tuneState = {
  ...DEFAULT_TUNING,
  biome: selectedBiome,
  quality: renderer.quality.mode as QualityMode,
  tiltShift: true,
  atmosphere: true,
  cameraHeight: renderer.cameraHeight,
  cameraDist: renderer.cameraDist,
  cameraFov: renderer.camera.fov,
  bloomStrength: 0.2,
};

const syncTuning = () => {
  session.applyTuning({
    playerSpeed: tuneState.playerSpeed,
    playerAccel: tuneState.playerAccel,
    sprintSpeedMult: tuneState.sprintSpeedMult,
    sprintPowerupSeconds: tuneState.sprintPowerupSeconds,
    kickSpeed: tuneState.kickSpeed,
    chargedKickMult: tuneState.chargedKickMult,
    passSpeed: tuneState.passSpeed,
    ballFriction: tuneState.ballFriction,
    wallRestitution: tuneState.wallRestitution,
    bankSpeedBoost: tuneState.bankSpeedBoost,
    punchRange: tuneState.punchRange,
    dashSpeed: tuneState.dashSpeed,
    tackleMeterRegen: tuneState.tackleMeterRegen,
    punchCost: tuneState.punchCost,
    slideCost: tuneState.slideCost,
    stumbleSeconds: tuneState.stumbleSeconds,
    basePoiseDamage: tuneState.basePoiseDamage,
    specialWindupSeconds: tuneState.specialWindupSeconds,
    specialBeamWidth: tuneState.specialBeamWidth,
    specialBeamRange: tuneState.specialBeamRange,
    specialChargeRate: tuneState.specialChargeRate,
    barrelBlastRadius: tuneState.barrelBlastRadius,
    barrelFuseSeconds: tuneState.barrelFuseSeconds,
    pickupSpawnSeconds: tuneState.pickupSpawnSeconds,
    koRespawnSeconds: tuneState.koRespawnSeconds,
    freezeBots: tuneState.freezeBots,
    sandboxInfiniteMeter: tuneState.sandboxInfiniteMeter,
  });
};

// TOP FOLDER: DEV SANDBOX / TRAINING LAB (Freeze Bots + Test All Heroes & Abilities!)
const fLab = gui.addFolder('Dev Sandbox Lab (Bots Frozen)');
fLab.add(tuneState, 'freezeBots').name('Freeze All Bots').onChange(syncTuning);
fLab.add(tuneState, 'sandboxInfiniteMeter').name('Infinite Meters & Pause Clock').onChange(syncTuning);
const labState = {
  hero: selectedHero as HeroId,
  lineUp: () => session.sim.devLineUpDummies(session.localPlayerId),
  summonBall: () => session.sim.devSummonBall(session.localPlayerId),
  spawnAll: () => session.sim.devSpawnAllPickups(),
  testGoalFx: () => renderer.comicVfx.spawnGoalConfetti(34, 0),
};
fLab
  .add(labState, 'hero', { 'NEVA (Aviator)': 'blaze', 'BRAM (Dino)': 'bouldo', 'RUEDA (Frog)': 'zappy', 'KAZ (Hard-Hat)': 'finley' })
  .name('Swap Hero Live')
  .onChange((h: HeroId) => session.sim.devSwapHero(session.localPlayerId, h));
fLab.add(labState, 'lineUp').name('Line Up Target Dummies');
fLab.add(labState, 'summonBall').name('Summon Ball To Me');
fLab.add(labState, 'spawnAll').name('Spawn All 7 Hovering Items');
fLab.add(labState, 'testGoalFx').name('Test Goal Confetti Cannon');

const fSuperTest = gui.addFolder('Equip Lethal Q Super-Attack');
const superActions = {
  openDraft: () => session.sim.devOpenDraft(),
  eqBeam: () => session.sim.devEquipSuper(session.localPlayerId, 'hyper_beam'),
  eqBlasters: () => session.sim.devEquipSuper(session.localPlayerId, 'twin_blasters'),
  eqBoomerang: () => session.sim.devEquipSuper(session.localPlayerId, 'boomerang_disc'),
  eqFreeze: () => session.sim.devEquipSuper(session.localPlayerId, 'freeze_cannon'),
  eqMeteor: () => session.sim.devEquipSuper(session.localPlayerId, 'meteor_volley'),
  eqHammer: () => session.sim.devEquipSuper(session.localPlayerId, 'gravity_hammer'),
  eqUppercut: () => session.sim.devEquipSuper(session.localPlayerId, 'spring_uppercut'),
};
fSuperTest.add(superActions, 'openDraft').name('Open Hero Attack Draft UI');
fSuperTest.add(superActions, 'eqBeam').name('Q: Hyper-Beam ⚡');
fSuperTest.add(superActions, 'eqBlasters').name('Q: Twin Blasters 🔫');
fSuperTest.add(superActions, 'eqBoomerang').name('Q: Boomerang Disc 🪃');
fSuperTest.add(superActions, 'eqFreeze').name('Q: Freeze Cannon ❄️');
fSuperTest.add(superActions, 'eqMeteor').name('Q: Meteor Volley ☄️');
fSuperTest.add(superActions, 'eqHammer').name('Q: Gravity Hammer 🔨');
fSuperTest.add(superActions, 'eqUppercut').name('Q: Spring Uppercut 🥊');

const fTest = gui.addFolder('Equip Floor Power-Up (E)');
const devActions = {
  fillSpecial: () => session.sim.devFillSpecial(session.localPlayerId),
  spawnItem: () => session.sim.devSpawnPickup(),
  giveBlaster: () => session.sim.devGivePlayerPickup(session.localPlayerId, 'zap_blaster'),
  giveBazooka: () => session.sim.devGivePlayerPickup(session.localPlayerId, 'rocket_launcher'),
  giveHammer: () => session.sim.devGivePlayerPickup(session.localPlayerId, 'bonk_hammer'),
  giveGlove: () => session.sim.devGivePlayerPickup(session.localPlayerId, 'power_glove'),
  giveSprint: () => session.sim.devGivePlayerPickup(session.localPlayerId, 'turbo_sprint'),
  giveMagnet: () => session.sim.devGivePlayerPickup(session.localPlayerId, 'magnet_ball'),
  giveBanana: () => session.sim.devGivePlayerPickup(session.localPlayerId, 'banana_trap'),
};
fTest.add(devActions, 'giveBlaster').name('E: Zap Blaster 🔫');
fTest.add(devActions, 'giveBazooka').name('E: Boom Bazooka 🚀');
fTest.add(devActions, 'giveHammer').name('E: Bonk Hammer 🔨');
fTest.add(devActions, 'giveGlove').name('E: Mega Glove 🥊');
fTest.add(devActions, 'giveSprint').name('E: Turbo Sprint 👟');
fTest.add(devActions, 'giveMagnet').name('E: Magnet Ball 🧲');
fTest.add(devActions, 'giveBanana').name('E: Banana Trap 🍌');
fTest.add(devActions, 'fillSpecial').name('Fill Special 100%');
fTest.add(devActions, 'spawnItem').name('Spawn Random Item');

const fMove = gui.addFolder('Movement & Sprint Power-Up');
fMove.add(tuneState, 'playerSpeed', 6, 18, 0.4).name('Move Speed').onChange(syncTuning);
fMove.add(tuneState, 'playerAccel', 16, 60, 1).name('Accel Snappiness').onChange(syncTuning);
fMove.add(tuneState, 'sprintSpeedMult', 1.15, 2.0, 0.04).name('Sprint Power-Up Mult').onChange(syncTuning);
fMove.add(tuneState, 'sprintPowerupSeconds', 2.0, 12.0, 0.5).name('Sprint Duration (s)').onChange(syncTuning);
fMove.close();

const fBall = gui.addFolder('Ball & Shooting');
fBall.add(tuneState, 'kickSpeed', 14, 36, 0.5).name('Kick Power').onChange(syncTuning);
fBall.add(tuneState, 'chargedKickMult', 1.1, 2.2, 0.05).name('Charge Mult').onChange(syncTuning);
fBall.add(tuneState, 'passSpeed', 14, 34, 0.5).name('Pass Speed').onChange(syncTuning);
fBall.add(tuneState, 'ballFriction', 0.975, 0.998, 0.001).name('Turf Roll Grip').onChange(syncTuning);
fBall.add(tuneState, 'wallRestitution', 0.6, 1.25, 0.02).name('Wall Bounce').onChange(syncTuning);
fBall.close();

const fTackle = gui.addFolder('Tackle & Melee');
fTackle.add(tuneState, 'punchRange', 1.8, 6.5, 0.2).name('Close Punch Range').onChange(syncTuning);
fTackle.add(tuneState, 'dashSpeed', 14, 32, 0.5).name('Slide Speed').onChange(syncTuning);
fTackle.add(tuneState, 'tackleMeterRegen', 10, 60, 2).name('Tackle Meter Regen').onChange(syncTuning);
fTackle.add(tuneState, 'punchCost', 15, 60, 5).name('Punch Meter Cost').onChange(syncTuning);
fTackle.add(tuneState, 'slideCost', 25, 80, 5).name('Slide Meter Cost').onChange(syncTuning);
fTackle.add(tuneState, 'stumbleSeconds', 0.4, 2.4, 0.1).name('Stumble Secs').onChange(syncTuning);
fTackle.add(tuneState, 'basePoiseDamage', 10, 60, 2).name('Tackle Poise Dmg').onChange(syncTuning);
fTackle.close();

const fSpec = gui.addFolder('Specials & Super-Attacks');
fSpec.add(tuneState, 'specialWindupSeconds', 0.25, 1.8, 0.05).name('Dodge Window (s)').onChange(syncTuning);
fSpec.add(tuneState, 'specialBeamWidth', 0.8, 3.6, 0.1).name('Beam Width').onChange(syncTuning);
fSpec.add(tuneState, 'specialBeamRange', 18, 56, 1).name('Beam Range').onChange(syncTuning);
fSpec.add(tuneState, 'specialChargeRate', 1, 15, 0.5).name('Special Charge/s').onChange(syncTuning);
fSpec.add(tuneState, 'pickupSpawnSeconds', 2.0, 18.0, 0.5).name('Item Spawn (s)').onChange(syncTuning);
fSpec.add(tuneState, 'koRespawnSeconds', 3, 15, 0.5).name('KO Bench Secs').onChange(syncTuning);
fSpec.close();

const fVis = gui.addFolder('Camera & Visuals');
const gfxCtrl = fVis
  .add(tuneState, 'quality', { 'Auto (60 FPS)': 'auto', High: 'high', Medium: 'medium', Low: 'low' })
  .name('Graphics Preset')
  .onChange((v: QualityMode) => {
    renderer.setQualityMode(v);
    syncGfxButtons();
  });
fVis
  .add(tuneState, 'tiltShift')
  .name('Tilt-Shift Lens')
  .onChange((v: boolean) => renderer.setTiltShiftEnabled(v));
fVis
  .add(tuneState, 'atmosphere')
  .name('Light Shafts & Motes')
  .onChange((v: boolean) => renderer.setAtmosphereEnabled(v));
fVis
  .add(tuneState, 'biome', { 'Sunlit Turf': 'meadow', 'Ice Arena': 'peak', 'Sunset Beach': 'canyon' })
  .name('Stadium Pitch')
  .onChange((v: BiomeId) => {
    selectedBiome = v;
    session.sim.biome = v;
    renderer.setBiome(v);
  });
fVis.add(tuneState, 'cameraHeight', 16, 36, 0.5).name('Cam Height').onChange((v: number) => (renderer.cameraHeight = v));
fVis.add(tuneState, 'cameraDist', 20, 44, 0.5).name('Cam Distance').onChange((v: number) => (renderer.cameraDist = v));
fVis.add(tuneState, 'cameraFov', 26, 48, 1).name('Cam FOV').onChange((v: number) => renderer.setCameraFov(v));
fVis.add(tuneState, 'bloomStrength', 0, 0.8, 0.02).name('Bloom Glow').onChange((v: number) => renderer.setBloomStrength(v));
fVis.close();

// Sync HUD + Title-Screen Graphics Quality Toggle Buttons (Auto / High / Medium / Low)
const btnGfxHud = document.getElementById('btn-gfx');
const btnGfxMenu = document.getElementById('btn-gfx-menu');
function syncGfxButtons(): void {
  const fullLbl = renderer.getQualityLabel();
  const shortLbl = renderer.quality.shortLabel();
  if (btnGfxHud) {
    btnGfxHud.textContent = `GFX: ${shortLbl}`;
    btnGfxHud.title = `Graphics quality: ${fullLbl} (click to cycle)`;
  }
  if (btnGfxMenu) {
    btnGfxMenu.textContent = fullLbl;
    btnGfxMenu.title = 'Cycle Graphics Preset (Auto / High / Medium / Low)';
  }
  tuneState.quality = renderer.quality.mode;
  gfxCtrl.updateDisplay();
}
btnGfxHud?.addEventListener('click', () => {
  renderer.cycleQuality();
  syncGfxButtons();
});
btnGfxMenu?.addEventListener('click', () => {
  renderer.cycleQuality();
  syncGfxButtons();
});
renderer.quality.onChange(() => syncGfxButtons());
syncGfxButtons();

let guiOpen = false;
document.getElementById('btn-tune')!.addEventListener('click', () => {
  guiOpen = !guiOpen;
  if (guiOpen) gui.show();
  else gui.hide();
});

// =========================================================
// WORLD POPUPS & TARGET A / TARGET C UI UPDATES
// =========================================================
function spawnWorldPopup(text: string, x: number, z: number, color = '#ffe45e'): void {
  const pos = renderer.projectToScreen(x, 2.3, z);
  const el = document.createElement('div');
  el.className = 'world-pop';
  el.textContent = text;
  el.style.left = `${pos.x}px`;
  el.style.top = `${pos.y}px`;
  el.style.color = color;
  popupLayer.appendChild(el);
  setTimeout(() => el.remove(), 920);
}

const hudRosterKeys: [string, string] = ['', ''];
let hudPortraitKey = '';
let hudSuperIconKey = '';
let hudPickupIconKey = '';

function updateHUD(snap: SimSnapshot): void {
  if (session.mode === 'demo') return;

  document.getElementById('blue-goals')!.textContent = String(snap.goals[0]);
  document.getElementById('coral-goals')!.textContent = String(snap.goals[1]);

  const makeCrowns = (won: number) =>
    Array.from({ length: 3 }, (_, i) => `<span class="${i < won ? '' : 'dim'}">👑</span>`).join('');
  document.getElementById('blue-crowns')!.innerHTML = makeCrowns(snap.roundWins[0]);
  document.getElementById('coral-crowns')!.innerHTML = makeCrowns(snap.roundWins[1]);

  const sec = Math.max(0, Math.ceil(snap.roundClock));
  const mm = String(Math.floor(sec / 60)).padStart(2, '0');
  const ss = String(sec % 60).padStart(2, '0');
  document.getElementById('clock-val')!.textContent = tuneState.sandboxInfiniteMeter ? 'DEV LAB' : snap.overtime ? 'OT' : `${mm}:${ss}`;
  document.getElementById('clock-sub')!.textContent = tuneState.freezeBots ? 'FROZEN' : snap.overtime ? 'ZAP' : `R${snap.round}`;
  document.getElementById('btn-sandbox')!.textContent = tuneState.freezeBots ? 'Lab: ON' : 'Dev Lab';

  const renderRosterStrip = (team: 0 | 1, elId: string) => {
    const members = snap.players.filter((p) => p.team === team);
    // Only rebuild the strip when hero/kit/KO state changes (portraits are cached data URLs).
    const rosterKey = members.map((m) => `${m.hero}:${m.hat}:${m.koTimer > 0 ? Math.ceil(m.koTimer) : ''}`).join('|');
    if (hudRosterKeys[team] !== rosterKey) {
      hudRosterKeys[team] = rosterKey;
      document.getElementById(elId)!.innerHTML = members
        .map((m) => {
          const portrait = getPortrait(m.hero, m.team, m.hat);
          const ko = m.koTimer > 0;
          if (portrait) {
            return `<span class="r-chip has-portrait${ko ? ' ko' : ''}"><img src="${portrait}" alt="" />${ko ? `<b>${Math.ceil(m.koTimer)}</b>` : ''}</span>`;
          }
          return ko
            ? `<span class="r-chip ko">${Math.ceil(m.koTimer)}</span>`
            : `<span class="r-chip">${HEROES[m.hero].name.slice(0, 2)}</span>`;
        })
        .join('');
    }
    return members.filter((m) => m.koTimer <= 0).length;
  };
  const aliveBlue = renderRosterStrip(0, 'blue-roster');
  const aliveCoral = renderRosterStrip(1, 'coral-roster');

  const banner = document.getElementById('center-banner')!;
  if (snap.phase === 'countdown') {
    banner.textContent = snap.phaseTimer > 0.6 ? `ROUND ${snap.round} — READY!` : 'KICK OFF!!';
    banner.className = 'center-banner';
  } else if (snap.phase === 'round_over') {
    banner.textContent = snap.lastWinReason || 'ROUND COMPLETE!';
    banner.className = 'center-banner';
  } else if (snap.phase === 'playing' && snap.teamSize >= 2 && (aliveBlue === 1 || aliveCoral === 1)) {
    banner.textContent = `LAST STAND — 1 ${aliveBlue === 1 ? 'BLUE' : 'CORAL'} LEFT!`;
    banner.className = 'center-banner danger';
  } else if (snap.overtime && snap.phase === 'playing') {
    banner.textContent = 'OVERTIME — NEXT GOAL OR KO WINS!';
    banner.className = 'center-banner danger';
  } else {
    banner.className = 'center-banner hidden';
  }

  const me = snap.players.find((p) => p.id === session.localPlayerId);
  if (me) {
    const hDef = HEROES[me.hero];
    const supMeta = SUPER_ATTACK_META[me.equippedSuper] ?? SUPER_ATTACK_META.hyper_beam;
    const portraitKey = `${me.hero}:${me.team}:${me.hat}`;
    if (hudPortraitKey !== portraitKey) {
      hudPortraitKey = portraitKey;
      const badge = document.getElementById('hud-hero-portrait');
      if (badge) {
        const url = getPortrait(me.hero, me.team, me.hat);
        badge.className = `hero-portrait ${me.team === 0 ? 'team-blue' : 'team-coral'}${url ? '' : ' no-art'}`;
        badge.innerHTML = url ? `<img src="${url}" alt="" />` : `<span>${hDef.name.slice(0, 2)}</span>`;
      }
    }
    const heroNumEl = document.getElementById('hud-hero-num');
    if (heroNumEl) heroNumEl.textContent = HERO_NUMS[me.hero] ?? '#07';

    document.getElementById('hud-hero-name')!.textContent =
      me.koTimer > 0
        ? `${hDef.name} (KO ${Math.ceil(me.koTimer)}s)`
        : me.frozenTimer > 0
          ? `${hDef.name} (FROZEN!!)`
          : me.specialWindupTimer > 0
            ? `${hDef.name} — ${supMeta.name.toUpperCase()}!`
            : me.stumbleTimer > 0
              ? `${hDef.name} (STUMBLED!)`
              : `${hDef.name} • Q: ${supMeta.name}`;
    const poisePct = Math.max(0, Math.min(100, (me.poise / Math.max(1, me.maxPoise)) * 100));
    const tacklePct = Math.max(0, Math.min(100, me.tackleMeter));
    document.getElementById('poise-fill')!.style.width = `${poisePct}%`;
    document.getElementById('tackle-fill')!.style.width = `${tacklePct}%`;
    const poiseValEl = document.getElementById('poise-val');
    if (poiseValEl) poiseValEl.textContent = `${Math.ceil(me.poise)}/${Math.ceil(me.maxPoise)}`;
    const tackleValEl = document.getElementById('tackle-val');
    if (tackleValEl) tackleValEl.textContent = `${Math.round(tacklePct)}%`;

    const specEl = document.getElementById('sk-special')!;
    const specPct = Math.max(0, Math.min(100, me.specialMeter));
    const superArt = weaponAssets[me.equippedSuper];
    specEl.classList.toggle('ready', specPct >= 100);
    specEl.classList.toggle('custom-super-icon', Boolean(superArt));
    const specRingEl = document.getElementById('special-ring');
    if (specRingEl) specRingEl.style.setProperty('--special-pct', `${specPct}%`);
    if (hudSuperIconKey !== me.equippedSuper) {
      hudSuperIconKey = me.equippedSuper;
      const specIconEl = document.getElementById('special-icon')!;
      specIconEl.innerHTML = superArt
        ? `<img class="medallion-3d-img" src="${superArt}" alt="${supMeta.name}" />`
        : '';
    }
    document.getElementById('sk-special-name')!.textContent = specPct >= 100 ? 'Q · FIRE!' : `${Math.floor(specPct)}%`;

    // Reflect Tackle/Melee Meter directly on the SPACE medallion too!
    const tackleMissingPct = Math.max(0, Math.min(100, 100 - me.tackleMeter));
    document.getElementById('cd-dash')!.style.height = `${tackleMissingPct}%`;

    // Show held Hovering Power-Up 3D weapon render + ammo count inside the E medallion!
    const brawlEl = document.getElementById('sk-brawl')!;
    const iconEl = document.getElementById('pickup-icon')!;
    const keyEl = document.getElementById('sk-brawl-key')!;
    const nextPickupKey = me.heldPickup ?? '';
    if (hudPickupIconKey !== nextPickupKey) {
      hudPickupIconKey = nextPickupKey;
      if (me.heldPickup) {
        const pickupArt = weaponAssets[me.heldPickup];
        iconEl.innerHTML = pickupArt
          ? `<img class="medallion-3d-img" src="${pickupArt}" alt="${me.heldPickup}" />`
          : '';
      } else {
        iconEl.innerHTML = '';
      }
    }
    if (me.heldPickup) {
      brawlEl.classList.remove('empty-slot');
      brawlEl.classList.add('has-pickup');
      const isAimable =
        me.heldPickup === 'zap_blaster' ||
        me.heldPickup === 'rocket_launcher' ||
        me.heldPickup === 'bonk_hammer' ||
        me.heldPickup === 'power_glove';
      keyEl.textContent = isAimable
        ? me.pickupAmmo > 1
          ? `LMB ×${me.pickupAmmo}`
          : 'LMB · FIRE'
        : me.pickupAmmo > 1
          ? `E ×${me.pickupAmmo}`
          : 'E · USE';
      document.getElementById('cd-brawl')!.style.height = '0%';
    } else {
      brawlEl.classList.remove('has-pickup');
      brawlEl.classList.add('empty-slot');
      keyEl.textContent = 'PICKUP · E';
      document.getElementById('cd-brawl')!.style.height = '0%';
    }

    document.getElementById('hud-cards')!.innerHTML = me.cards
      .map((cid) => {
        const c = DRAFT_CARDS.find((x) => x.id === cid);
        return c ? `<span class="tiny-card">${c.name}</span>` : '';
      })
      .join('');
  }

  // Target C Illustrated Metallic Power-Up Draft Screen (3D PBR Baked Weapon Renders)
  if (snap.phase === 'draft' && session.localPlayerId) {
    sound.setMusicDuck(0.55);
    draftOverlay.classList.remove('hidden');
    document.getElementById('draft-clock')!.textContent = `${Math.max(0, Math.ceil(snap.phaseTimer))}`;
    document.getElementById('draft-score-badge')!.textContent = `Blue ${snap.roundWins[0]} – ${snap.roundWins[1]} Coral`;

    if (lastDraftRound !== snap.round) {
      lastDraftRound = snap.round;
      const myOpts = snap.draftOptions[session.localPlayerId] || [];
      const wrap = document.getElementById('draft-cards')!;
      wrap.innerHTML = '';
      for (const cid of myOpts) {
        const card = DRAFT_CARDS.find((c) => c.id === cid);
        if (!card) continue;
        const artUrl = weaponAssets[card.id] || '';
        const btn = document.createElement('button');
        btn.className = `targetc-card ${card.rarity}`;
        btn.innerHTML = `
          <span class="tc-rarity">${card.rarity}</span>
          <div class="tc-art-frame">${artUrl ? `<img src="${artUrl}" alt="${card.name}" />` : ''}</div>
          <div class="tc-title">${card.name}</div>
          <div class="tc-stat">${card.statLabel}</div>
          <div class="tc-desc">${card.desc}</div>
        `;
        btn.addEventListener('click', () => {
          wrap.querySelectorAll('.targetc-card').forEach((b) => b.classList.remove('picked'));
          btn.classList.add('picked');
          session.pickDraft(card.id);
        });
        wrap.appendChild(btn);
      }

      const ownedWrap = document.getElementById('draft-owned-tray')!;
      ownedWrap.innerHTML = (me?.cards ?? [])
        .map((cid) => {
          const c = DRAFT_CARDS.find((x) => x.id === cid);
          if (!c) return '';
          const artUrl = weaponAssets[c.id] || '';
          return `<div class="owned-thumb" title="${c.name}">${artUrl ? `<img src="${artUrl}" alt="${c.name}" />` : ''}</div>`;
        })
        .join('');
    }
  } else {
    sound.setMusicDuck(1.0);
    draftOverlay.classList.add('hidden');
  }

  if (snap.phase === 'match_over') {
    gameOverOverlay.classList.remove('hidden');
    const blueWon = snap.roundWins[0] > snap.roundWins[1];
    document.getElementById('winner-title')!.textContent = blueWon ? 'Blue Team Wins' : 'Coral Team Wins';
    document.getElementById('winner-sub')!.textContent = `${snap.roundWins[0]} – ${snap.roundWins[1]} Rounds`;
  } else {
    gameOverOverlay.classList.add('hidden');
  }
}

// =========================================================
// MAIN 60–144 FPS GAME LOOP
// =========================================================
let lastNow = performance.now();
let lastSnap: SimSnapshot | null = null;

function frame(now: number): void {
  const dt = Math.min(0.05, (now - lastNow) / 1000);
  lastNow = now;

  if (hitstopTimer > 0) {
    hitstopTimer -= dt;
    renderer.render(lastSnap, session.localPlayerId, dt * 0.15, session.mode === 'demo');
    requestAnimationFrame(frame);
    return;
  }

  if (session.mode !== 'demo' && lastSnap && session.localPlayerId) {
    const me = lastSnap.players.find((p) => p.id === session.localPlayerId);
    if (me) {
      const hasAimWeapon =
        me.koTimer <= 0 &&
        (me.heldPickup === 'zap_blaster' ||
          me.heldPickup === 'rocket_launcher' ||
          me.heldPickup === 'bonk_hammer' ||
          me.heldPickup === 'power_glove');
      input.setWeaponInHand(hasAimWeapon);
      const ndc = input.getMouseNdc();
      const mouseWorld = ndc ? renderer.getGroundPointFromMouse(ndc) : null;
      const sampled = input.sample(dt, me.aim, { x: me.x, z: me.z }, mouseWorld);
      session.sendInput(sampled);
      const weaponAiming = renderer.updateMouseAimReticle(me, lastSnap.phase === 'playing' ? mouseWorld : null);
      renderer.canvas.classList.toggle('weapon-aim', weaponAiming);
    } else {
      input.setWeaponInHand(false);
      renderer.updateMouseAimReticle(undefined, null);
      renderer.canvas.classList.remove('weapon-aim');
    }
  } else {
    input.setWeaponInHand(false);
    renderer.updateMouseAimReticle(undefined, null);
    renderer.canvas.classList.remove('weapon-aim');
  }

  const { snap, events } = session.stepAndGetSnapshot(dt);
  if (snap) lastSnap = snap;

  for (const ev of events) {
    renderer.handleEvent(ev);
    if (session.mode !== 'demo') {
      sound.play(ev.type, ev.koCause);
      if (ev.text) spawnWorldPopup(ev.text, ev.x, ev.z, ev.color);
      if (ev.type === 'ko') {
        hitstopTimer = 0.092;
        koFlashEl.classList.remove('pop');
        void koFlashEl.offsetWidth;
        koFlashEl.classList.add('pop');
      } else if (ev.type === 'special' || ev.type === 'parry' || ev.type === 'hammer' || ev.type === 'beam' || ev.type === 'barrel_boom' || ev.type === 'meteor') {
        hitstopTimer = 0.048;
      }
    }
  }

  if (lastSnap) {
    updateHUD(lastSnap);
    // Sync crisp overhead player name tags (hide cleanly once KO'd hero pops into Sky Star / KO Soul!)
    const showNames = session.mode !== 'demo' && lastSnap.phase !== 'draft' && lastSnap.phase !== 'match_over';
    const seenIds = new Set<string>();
    if (showNames) {
      for (const p of lastSnap.players) {
        if (p.koTimer > 0 && (p.koCause === 'ice' || p.koAge > 0.72)) continue;
        seenIds.add(p.id);
        let tag = nameTags.get(p.id);
        if (!tag) {
          tag = document.createElement('div');
          tag.className = 'player-name-tag';
          labelLayer.appendChild(tag);
          nameTags.set(p.id, tag);
        }
        const isLocal = p.id === session.localPlayerId;
        tag.className = isLocal ? 'player-name-tag local' : 'player-name-tag';
        tag.innerHTML = isLocal
          ? `P1 ${p.name}`
          : p.isBot
            ? `${p.name} <small>(CPU)</small>`
            : p.name;
        const pt = renderer.projectToScreen(p.x, p.y + 2.85, p.z);
        const onScreen = pt.x > -40 && pt.x < window.innerWidth + 40 && pt.y > 40 && pt.y < window.innerHeight - 20;
        tag.style.display = onScreen ? 'block' : 'none';
        tag.style.left = `${pt.x}px`;
        tag.style.top = `${pt.y}px`;
      }
    }
    for (const [id, tag] of nameTags) {
      if (!seenIds.has(id)) {
        tag.remove();
        nameTags.delete(id);
      }
    }
  }
  const heroSelectOpen = !heroSelectOverlay.classList.contains('hidden');
  if (!heroSelectOpen) {
    renderer.render(lastSnap, session.localPlayerId, dt, session.mode === 'demo');
  }
  showcase.tick(dt);
  requestAnimationFrame(frame);
}

renderAllHeroPickers();
updateHeroShowcasePanel();
requestAnimationFrame(frame);
