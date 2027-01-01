import { ContactShadows } from '../environment/ContactShadows';
/** tone-mapping exposure per time of day (ACES filmic) */
const EXPOSURE = { day: 0.74, night: 0.9 };
import { FIELD_BOX } from '../systems/CatchingSystem';
import { TURF, TurfArena, createTurfLighting } from '../environment/TurfArena';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import { syncPlayerModels } from '../animation/PlayerModel';
import { ACESFilmicToneMapping, Color, EquirectangularReflectionMapping, PCFSoftShadowMap, PMREMGenerator, SRGBColorSpace, Scene, Vector3, WebGLRenderer, Mesh, Frustum, Matrix4, Sphere } from 'three';
import { CFG, Hand } from './Config';
import { DeliverySim, Outcome, SimEvent } from './DeliverySim';
import { AppState, DeliveryState } from './GameState';
import { clamp, damp, smoothstep } from './Rng';
import { CameraManager } from '../camera/CameraManager';
import { InputManager } from '../input/InputManager';
import { CricketBat } from '../entities/CricketBat';
import { CricketBall } from '../entities/CricketBall';
import { Stumps } from '../entities/Stumps';
import { Bowler } from '../entities/Bowler';
import { Fielder, blobShadow } from '../entities/Fielder';
import { NonStriker, Striker, Umpire } from '../entities/Officials';
import { Stadium } from '../environment/Stadium';
import { createSkyTexture } from '../environment/Sky';
import { LightRig, createLighting } from '../environment/Lighting';
import { DeliverySpec, generateDelivery } from '../physics/DeliveryGenerator';
import type { CharacterRig } from '../animation/CharacterRig';
import { PHYS } from '../physics/PhysicsSettings';
import { createStumps } from '../physics/WicketPhysics';
import { AudioManager } from '../systems/AudioManager';
import { HapticsManager } from '../systems/HapticsManager';
import { PerformanceManager, QUALITY, Quality } from '../systems/PerformanceManager';
import { ReplaySystem } from '../systems/ReplaySystem';
import { ScoringSystem } from '../systems/ScoringSystem';
import { Bests, Settings, loadBests, loadSettings, save } from '../systems/Storage';
import { DeliveryPlan } from '../systems/DifficultySystem';
import { GameMode, MODES, ModeId, resetDifficulty } from '../modes/Modes';
import { Scoreboard } from '../ui/Scoreboard';
import { MainMenu } from '../ui/MainMenu';
import { CalibrationScreen } from '../ui/CalibrationScreen';
import { SettingsScreen } from '../ui/Settings';
import { ResultsScreen } from '../ui/ResultsScreen';
import { $, onTap, show } from '../ui/dom';
import { DebugPanel } from '../debug/DebugPanel';
import { createArrivalMarker } from '../debug/PhysicsVisualizer';

const H = 1 / CFG.timing.physicsHz;
const _v = new Vector3();
const _frustum = new Frustum();
const _pm = new Matrix4();
const _sphere = new Sphere(new Vector3(), 1.6);
const _aim = { x: 0, y: 0 };

export class Game {
  renderer: WebGLRenderer;
  scene = new Scene();
  cams = new CameraManager();
  input: InputManager;
  sim: DeliverySim;
  score = new ScoringSystem();
  settings: Settings = loadSettings();
  bests: Bests = loadBests();
  audio = new AudioManager();
  haptics = new HapticsManager();
  perf: PerformanceManager;
  stadium: Stadium | TurfArena;
  turf = false;
  night = false;
  private contact!: ContactShadows;
  lights: LightRig;
  bat = new CricketBat();
  ball = new CricketBall();
  stumpsNear = new Stumps(0);
  stumpsFar = new Stumps(-CFG.world.pitchLength);
  private farState = createStumps(-CFG.world.pitchLength);
  bowler = new Bowler();
  bowlerShadow = blobShadow(1.2);
  fielders: Fielder[] = [];
  umpire = new Umpire();
  nonStriker: NonStriker;
  striker: Striker;
  private grip = new Vector3();
  private gripTop = new Vector3();
  private gripAxis = new Vector3();
  private liftVis = 0;
  private rollVis = 0;
  replay = new ReplaySystem();
  marker = createArrivalMarker();
  hud = new Scoreboard();
  menu: MainMenu;
  calib: CalibrationScreen;
  settingsUi: SettingsScreen;
  results: ResultsScreen;
  dev: DebugPanel;

  state: AppState = 'menu';
  dstate: DeliveryState = 'between';
  mode: GameMode = MODES.practice;
  hand: Hand = 1;
  swing = 0;
  arrival = { x: 0, y: 0, t: 0 };
  private plan: DeliveryPlan | null = null;
  private spec: DeliverySpec | null = null;
  private timer = 0;
  private acc = 0;
  private evIdx = 0;
  private postReal = 0;
  private followT = 0;
  private slowValue = 1;
  private slowTimer = 0;
  private shownHeadline = '';
  private appealCamT = -1;
  private skipping = false;
  private twist = 0;
  private bounceCount = 0;
  private allRigs: CharacterRig[] = [];
  private stepPhase = 0;
  private stepAcc = 0;
  private ducked = false;
  private pausedFrom: AppState = 'play';
  private time = 0;

  constructor(canvas: HTMLCanvasElement) {
    const params = new URLSearchParams(location.search);
    const pitchParam = params.get('pitch');
    if (pitchParam === 'hard' || pitchParam === 'green' || pitchParam === 'dusty') PHYS.defaultPitch = pitchParam;
    const q = params.get('quality') as Quality | null;
    if (q && QUALITY[q]) this.settings.quality = q;
    const quality = this.settings.quality;

    this.renderer = new WebGLRenderer({ canvas, antialias: QUALITY[quality].antialias, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.92;
    this.renderer.shadowMap.enabled = QUALITY[quality].shadow > 0;
    this.renderer.shadowMap.type = PCFSoftShadowMap;
    this.perf = new PerformanceManager(this.renderer, quality);

    this.turf = params.get('venue') === 'turf';
    this.night = !this.turf && params.get('time') === 'night';
    // sky doubles as background and image-based lighting
    const sky = createSkyTexture();
    this.scene.background = sky;
    const pmrem = new PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromEquirectangular(sky).texture;
    // by day the HDRI sky is the only fill light; at night it is little more than a dark backdrop
    (this.scene as any).environmentIntensity = this.night ? 0.08 : 0.6;
    // photographed sky (Poly Haven, CC0) replaces the painted one as soon as it has loaded
    new RGBELoader().load(this.turf || this.night ? './textures/night_1k.hdr' : './textures/sky_1k.hdr', (hdr) => {
      hdr.mapping = EquirectangularReflectionMapping;
      this.scene.background = hdr;
      const old = this.scene.environment;
      this.scene.environment = pmrem.fromEquirectangular(hdr).texture;
      old?.dispose();
      pmrem.dispose();
    });

    FIELD_BOX.on = this.turf;
    if (this.turf) {
      // night under LED floodlights: the photographed surroundings are only a dim backdrop beyond the nets
      this.scene.background = new Color(0x05070a);
      (this.scene as any).environmentIntensity = 0.5;
      (this.scene as any).backgroundIntensity = 0.3;
      (this.scene as any).backgroundBlurriness = 0.04;
      this.renderer.toneMappingExposure = 1.0;
      this.lights = createTurfLighting(this.scene);
      this.stadium = new TurfArena(this.scene);
    } else {
      const stadium = new Stadium(this.scene, { renderer: this.renderer, crowd: QUALITY[quality].crowd });
      this.stadium = stadium;
      this.lights = createLighting(this.scene, stadium.towers);
      this.lights.setTime!(this.night ? 'night' : 'day');
      stadium.setNight(this.night);
      stadium.bakeStatic();
      if (this.night) {
        this.scene.background = new Color(0x04060a);
        (this.scene as any).backgroundIntensity = 0.35;
      }
      // exposure is set so mown grass sits in the middle of the range and white kit keeps its folds
      this.renderer.toneMappingExposure = this.night ? EXPOSURE.night : EXPOSURE.day;
    }
    this.lights.setShadows(QUALITY[quality].shadow);

    const seed = Number(params.get('seed') ?? NaN);
    this.sim = new DeliverySim(Number.isFinite(seed) ? seed : (Date.now() ^ (Math.random() * 1e9)) >>> 0);

    this.scene.add(this.bat.root, this.bat.arms, this.ball.group, this.stumpsNear.group, this.stumpsFar.group, this.replay.line, this.marker);
    this.scene.add(this.bowler.rig.root, this.bowlerShadow, this.umpire.rig.root, this.umpire.shadow);
    this.nonStriker = new NonStriker(1);
    this.scene.add(this.nonStriker.rig.root, this.nonStriker.shadow);
    this.striker = new Striker(1);
    this.scene.add(this.striker.rig.root, this.striker.shadow);
    this.sim.fielders.forEach((f, i) => {
      if (f.role === 'bowler') return;
      const v = new Fielder(f, i);
      this.fielders.push(v);
      this.scene.add(v.rig.root, v.shadow);
    });
    this.cams.blockers = [this.bowler, this.umpire, this.nonStriker, this.striker, ...this.fielders].map((p) => p.rig.root);
    this.allRigs = [this.bowler, this.umpire, this.nonStriker, this.striker, ...this.fielders].map((p) => p.rig);
    this.contact = new ContactShadows(this.allRigs);
    this.scene.add(this.contact.mesh);
    this.stumpsFar.sync(this.farState);

    this.input = new InputManager(canvas);
    this.menu = new MainMenu((m) => this.requestPlay(m), () => this.settingsUi.open());
    this.calib = new CalibrationScreen(this.input);
    this.settingsUi = new SettingsScreen(this.settings, (k) => this.applySetting(k));
    this.results = new ResultsScreen(() => this.startMode(this.mode.id), () => this.toMenu());
    this.dev = new DebugPanel(this);
    if (params.get('dev')) this.dev.toggle(true);
    this.bindUi(canvas);
    this.applyAllSettings();
    this.resize();
    window.addEventListener('resize', () => this.resize());
    window.addEventListener('orientationchange', () => setTimeout(() => this.resize(), 250));
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.state === 'play') this.pause();
    });
    this.toMenu();
  }

  // ---------------------------------------------------------------- settings

  private resolveScheme() {
    const s = this.settings.control;
    const m = this.input.motion;
    const coarse = window.matchMedia?.('(pointer: coarse)').matches;
    if ((s === 'motion' || s === 'auto') && m.status === 'active' && m.calibration.calibrated) this.input.scheme = 'motion';
    else if (s === 'mouse') this.input.scheme = 'mouse';
    else if (s === 'touch') this.input.scheme = 'touch';
    else this.input.scheme = coarse ? 'touch' : 'mouse';
    $('calib-label').textContent = this.input.scheme === 'motion' ? 'Recalibrate' : coarse ? 'Motion' : 'Centre bat';
  }

  private controlLabel() {
    return this.input.scheme === 'motion' ? 'Motion controls' : this.input.scheme === 'touch' ? 'Touch-drag controls' : 'Mouse / keyboard controls';
  }

  applyAllSettings() {
    for (const k of ['leftHanded', 'sensitivity', 'sound', 'haptics', 'assist', 'control'] as (keyof Settings)[]) this.applySetting(k, false);
  }

  applySetting(key: keyof Settings, persist = true) {
    const s = this.settings;
    switch (key) {
      case 'leftHanded': {
        this.hand = s.leftHanded ? -1 : 1;
        this.sim.setHand(this.hand);
        this.cams.setHand(this.hand);
        this.input.hand = this.hand;
        this.input.recenter();
        this.nonStriker.place(this.hand);
        this.striker.place(this.hand);
        if (this.sim.phase === 'idle' || this.sim.phase === 'dead') this.sim.prepare(this.plan?.speedKmh ?? 90);
        break;
      }
      case 'sensitivity':
      case 'deadZone':
      case 'invertY':
      case 'flipSwing':
        this.input.motion.settings.sensitivity = s.sensitivity;
        this.input.motion.settings.deadZone = s.deadZone;
        this.input.motion.settings.invertY = s.invertY;
        this.input.motion.settings.flipSwing = s.flipSwing;
        this.input.touchSensitivity = s.sensitivity;
        break;
      case 'sound':
      case 'volume':
        this.audio.setVolume(s.volume, s.sound);
        break;
      case 'haptics':
        this.haptics.enabled = s.haptics;
        break;
      case 'assist':
        this.sim.assist = s.assist ? CFG.bat.assistScale : 1;
        break;
      case 'control':
        this.resolveScheme();
        break;
      case 'quality':
        this.perf.setQuality(s.quality);
        this.lights.setShadows(QUALITY[s.quality].shadow);
        this.renderer.shadowMap.enabled = QUALITY[s.quality].shadow > 0;
        break;
    }
    if (persist) save(this.settings, this.bests);
  }

  // ---------------------------------------------------------------- ui wiring

  private bindUi(canvas: HTMLCanvasElement) {
    onTap($('btn-pause'), () => this.pause());
    onTap($('btn-settings'), () => {
      this.pause(true);
      this.settingsUi.open(() => this.resume());
    });
    onTap($('pause-resume'), () => this.resume());
    onTap($('pause-restart'), () => {
      show($('pause'), false);
      this.audio.suspend(false);
      this.startMode(this.mode.id);
    });
    onTap($('btn-drs'), () => this.startDrs());
    onTap($('pause-settings'), () => {
      show($('pause'), false);
      this.settingsUi.open(() => show($('pause'), true));
    });
    onTap($('pause-quit'), () => {
      show($('pause'), false);
      this.audio.suspend(false);
      this.finishOrMenu();
    });
    onTap($('btn-calibrate'), () => this.recalibrate());
    canvas.addEventListener('click', () => this.onTapScreen());
    window.addEventListener('keydown', (e) => {
      if (e.key === ' ' || e.key === 'Enter') this.onTapScreen();
      if (e.key === 'Escape') {
        if (this.settingsUi.isOpen) this.settingsUi.close();
        else if (this.state === 'play') this.pause();
        else if (this.state === 'paused') this.resume();
      }
    });
  }

  private onTapScreen() {
    if (this.state !== 'play' || this.drsActive) return;
    if (this.dstate === 'live' && (this.sim.contact || this.sim.missed) && this.postReal > 0.45) {
      this.skipping = true;
      this.sim.fastForward();
    } else if (this.dstate === 'hold' && this.timer < this.holdTime() - 0.35) this.timer = 0;
  }

  private recalibrate() {
    const m = this.input.motion;
    this.haptics.tap();
    if (this.input.scheme === 'motion') {
      this.hud.toast('Hold still…', 1);
      m.calibrate(() => this.hud.toast('Calibrated'));
      return;
    }
    const coarse = window.matchMedia?.('(pointer: coarse)').matches;
    if (coarse && m.status !== 'unsupported') {
      // permission recovery / first-time enable from inside a game
      const from = this.state;
      if (from === 'play') this.pause(true);
      this.calib.open(() => {
        this.resolveScheme();
        if (from === 'play') this.resume();
      });
      return;
    }
    this.input.recenter();
    this.hud.toast('Bat centred');
  }

  // ---------------------------------------------------------------- flow

  toMenu() {
    this.state = 'menu';
    this.hud.showHud(false);
    this.hud.hideCard();
    this.results.hide();
    this.resolveScheme();
    this.menu.show(true, this.bests, this.controlLabel());
    this.cams.set('menu', { duration: 1.2 });
    this.bowler.toMark();
    this.sim.prepare(90);
    this.input.override = null;
    this.input.recenter();
    this.stadium.setScreen('SWEET SPOT', 'MATCH DAY', `BEST ${Math.max(this.bests.challenge, this.bests.survivalRuns)}`);
    this.audio.setCrowdLevel(0.18);
  }

  private requestPlay(id: ModeId) {
    this.audio.unlock();
    this.audio.play('ui', 0.6);
    const coarse = window.matchMedia?.('(pointer: coarse)').matches;
    if (coarse) this.goImmersive();
    const m = this.input.motion;
    const want = this.settings.control === 'motion' || (this.settings.control === 'auto' && coarse && m.status !== 'unsupported' && m.status !== 'denied');
    const ready = m.status === 'active' && m.calibration.calibrated;
    if (want && !ready) {
      this.state = 'calibrate';
      this.menu.show(false);
      this.calib.open(() => {
        this.resolveScheme();
        this.startMode(id);
      });
      return;
    }
    this.startMode(id);
  }

  private goImmersive() {
    try {
      const el = document.documentElement as any;
      const p = el.requestFullscreen?.() ?? el.webkitRequestFullscreen?.();
      // plays in whichever way the phone is held: no orientation lock
      Promise.resolve(p).catch(() => {});
    } catch {
      /* fullscreen not supported (iPhone Safari) */
    }
  }

  startMode(id: ModeId) {
    this.mode = MODES[id];
    this.state = 'play';
    this.menu.show(false);
    this.results.hide();
    show($('pause'), false);
    this.score.reset(this.mode.maxBalls, this.mode.maxWickets);
    this.reviews = 1;
    this.endDrs();
    resetDifficulty();
    this.resolveScheme();
    this.input.recenter();
    this.hud.showHud(true);
    this.hud.hideCard();
    this.hud.update(this.score, this.mode);
    this.hud.speed(0, null);
    this.cams.set('first', { duration: 0.9 });
    this.updateScreen();
    this.beginBetween(1.1);
    const hint = this.input.scheme === 'motion' ? 'Tilt your phone to move the bat' : this.input.scheme === 'touch' ? 'Drag anywhere to move the bat' : 'Move the mouse to position the bat';
    this.hud.toast(hint, 3);
  }

  private finishOrMenu() {
    if (this.score.balls > 0 && this.mode.id === 'practice') this.endGame();
    else this.toMenu();
  }

  pause(silent = false) {
    if (this.state !== 'play') return;
    this.pausedFrom = this.state;
    this.state = 'paused';
    this.audio.suspend(true);
    if (!silent) show($('pause'), true);
  }

  resume() {
    if (this.state !== 'paused') return;
    show($('pause'), false);
    this.state = 'play';
    this.audio.suspend(false);
  }

  private holdTime() {
    return this.settings.quickPlay ? CFG.timing.quickResultHold : CFG.timing.resultHold;
  }

  private beginBetween(t: number) {
    this.dstate = 'between';
    this.timer = t;
    const dev = this.dev;
    if (dev.seed != null) this.sim.rng.setSeed(dev.seed);
    const plan = this.mode.next(this.sim.rng, this.score, this.settings);
    if (dev.forceType) plan.type = dev.forceType as any;
    if (dev.forceSpeed) plan.speedKmh = dev.forceSpeed;
    this.plan = plan;
    this.sim.prepare(plan.speedKmh);
    this.bowler.toMark();
    this.ball.resetSeam();
    this.replay.clear();
    this.evIdx = 0;
    this.postReal = 0;
    this.followT = 0;
    this.shownHeadline = '';
    this.appealCamT = -1;
    this.skipping = false;
    this.slowTimer = 0;
    this.bounceCount = 0;
    this.umpire.signal = 'none';
    this.cams.set('first', { duration: 0.55 });
    this.hud.skipHint(false);
    this.audio.setCrowdLevel(0.2);
    this.stadium.setMoodBase(0.12);
    this.ducked = false;
  }

  /** developer: throw the current ball away and bowl it again */
  resetDelivery() {
    if (this.state !== 'play') return;
    this.beginBetween(0.3);
  }

  private startRunup() {
    this.dstate = 'runup';
    this.deliveryId++;
    this.hud.hideCard();
    this.hud.hideBanner();
    this.bowler.startRunup(this.settings.quickPlay ? 2.0 : CFG.timing.runupDuration);
    this.audio.setCrowdLevel(0.3);
    this.stepAcc = 0;
  }

  private release() {
    const plan = this.plan!;
    const hand = this.bowler.getHand(_v);
    const spec = generateDelivery({ type: plan.type, speedKmh: plan.speedKmh, hand: this.hand, rng: this.sim.rng, release: hand, seam: plan.seam, swingScale: plan.swingScale });
    this.spec = spec;
    this.sim.release(spec);
    this.audio.playAt('cloth', 0.8, hand);
    this.dstate = 'live';
    this.acc = 0;
    this.hud.speed(spec.speedKmh, spec.type);
  }

  private endGame() {
    this.state = 'results';
    this.hud.showHud(false);
    let best = 0;
    let isNew = false;
    if (this.mode.id === 'challenge') {
      isNew = this.score.runs > this.bests.challenge;
      this.bests.challenge = Math.max(this.bests.challenge, this.score.runs);
      best = this.bests.challenge;
    } else if (this.mode.id === 'survival') {
      isNew = this.score.runs > this.bests.survivalRuns;
      this.bests.survivalRuns = Math.max(this.bests.survivalRuns, this.score.runs);
      this.bests.survivalBalls = Math.max(this.bests.survivalBalls, this.score.balls);
      best = this.bests.survivalRuns;
    }
    save(this.settings, this.bests);
    this.results.open(this.score, this.mode, best, isNew && this.score.runs > 0);
    this.cams.set('menu', { duration: 1.5 });
    if (isNew && this.score.runs > 0) {
      this.audio.play('roar', 0.7);
      this.stadium.cheer(1);
    }
  }

  private updateScreen() {
    const s = this.score;
    this.stadium.setScreen(this.mode.title.toUpperCase(), `${s.runs}/${s.wickets}`, `${s.balls} BALLS  ·  ${s.sixes}×6  ${s.fours}×4`);
  }

  // ---------------------------------------------------------------- events

  private setSlow(v: number, realSeconds: number) {
    this.slowValue = v;
    this.slowTimer = realSeconds;
  }

  private handleEvents() {
    const evs = this.sim.events;
    for (; this.evIdx < evs.length; this.evIdx++) {
      const e = evs[this.evIdx];
      if (this.skipping && e.type !== 'dead') continue;
      this.onEvent(e);
    }
  }

  private onEvent(e: SimEvent) {
    const sim = this.sim;
    const b = sim.ball;
    const pan = clamp(b.pos.x * 0.25, -1, 1);
    switch (e.type) {
      case 'bounce':
        if (this.bounceCount++ < 4) this.audio.playAt('bounce', clamp(e.speed / 30, 0.15, 0.9) * (e.pitch ? 1 : 0.6), b.pos);
        break;
      case 'contact': {
        this.followT = 0;
        if (e.edge) {
          this.audio.playAt('edge', e.feather ? 0.45 : 0.9, b.pos, e.feather ? 1.2 : 1);
          if (e.feather) this.haptics.feather();
          else this.haptics.edge();
          this.cams.addShake(e.feather ? 0.012 : 0.03);
          const name = e.feather ? 'FAINT EDGE' : `${e.edge.toUpperCase()} EDGE`;
          this.hud.banner(name, '', 'white', true, 1.1);
          this.shownHeadline = name;
        } else if (e.kind === 'toe' || e.region === 'toe') {
          this.audio.playAt('bat_toe', 0.9, b.pos);
          this.haptics.weak();
        } else if (sim.swingIntent === null && e.kind === 'weak') {
          this.audio.playAt('bat_weak', 0.7, b.pos);
          this.haptics.weak?.();
          this.hud.banner('BLOCKED', 'Swing the phone to play a shot', 'white', true, 1.2);
          this.shownHeadline = 'BLOCKED';
        } else if (sim.swingIntent && sim.swingIntent.scoop) {
          this.audio.playAt('bat_good', 0.9, b.pos);
          this.haptics.good();
          this.hud.banner('SCOOP', '', 'lime', true, 1.0);
          this.shownHeadline = 'SCOOP';
        } else if (e.quality >= CFG.contact.six) {
          this.audio.playAt('bat_middle', 1, b.pos);
          this.haptics.middle();
          this.setSlow(0.06, 0.07);
          this.hud.banner('PERFECT MIDDLE', '', 'lime', true, 1.0);
        } else if (e.quality >= CFG.contact.four) {
          this.audio.playAt('bat_middle', 0.8, b.pos, 1.12);
          this.haptics.good();
        } else if (e.quality >= CFG.contact.good) {
          this.audio.playAt('bat_good', 0.85, b.pos);
          this.haptics.good();
        } else {
          this.audio.playAt('bat_weak', 0.8, b.pos);
          this.haptics.weak();
        }
        const kind = e.kind;
        // stay behind the batsman so the stroke is seen; only a big hit gets a follow camera,
        // and only once the bat has come through
        if (kind === 'six' || kind === 'four' || kind === 'good' || kind === 'popup') {
          const k = kind === 'six' ? 0.2 : kind === 'popup' ? 0.05 : 0.45;
          const id = this.deliveryId;
          setTimeout(() => {
            if (id !== this.deliveryId || this.dstate !== 'live' || this.cams.mode !== 'first') return;
            _v.set(-1.3 * this.hand, 2.6, 3.4);
            this.cams.set('follow', { duration: 0.7, anchor: _v, followK: k, ball: b.pos });
          }, 380);
        }
        break;
      }
      case 'miss':
        // beaten by a whisker: the whole ground draws breath
        if (sim.closeMiss) {
          this.stadium.gasp();
          this.audio.play('gasp', 0.8);
        }
        break;
      case 'pad':
        this.audio.playAt('pad', 0.9, b.pos);
        break;
      case 'catchPlanned': {
        const p = e.plan;
        if (b.vel.z > 0) {
          const kz = sim.keeper.pos.z;
          _v.set(-2.7 * this.hand, 1.7, kz + 4.4);
          this.cams.set('slips', { duration: 0.28, anchor: _v, focus: p.point, ball: b.pos });
        }
        break;
      }
      case 'keeperTake':
        this.audio.playAt('glove', 0.7, b.pos);
        break;
      case 'caught':
        this.audio.playAt('glove', 1, b.pos);
        this.setSlow(0.3, 0.45);
        if (!(sim.feather && e.fielder.role === 'keeper')) {
          this.audio.play('catch', 0.8);
          this.haptics.wicket();
          this.hud.banner('CAUGHT', e.dive ? 'What a catch!' : e.fielder.name, 'red', false, 2.2);
          this.shownHeadline = 'CAUGHT';
          this.umpire.show('out');
          this.stadium.cheer(0.7);
        }
        break;
      case 'dropped':
        this.audio.playAt('glove', 0.8, b.pos);
        this.audio.play('drop', 0.8);
        this.setSlow(0.3, 0.5);
        this.hud.banner('DROPPED', `${e.fielder.name} puts it down`, 'lime', false, 1.8);
        this.shownHeadline = 'DROPPED';
        this.stadium.cheer(0.5);
        break;
      case 'appeal':
        this.audio.play('appeal', 1);
        this.hud.banner('HOWZAT?!', 'The bowler appeals…', 'white', false, 1.6);
        this.shownHeadline = 'HOWZAT?!';
        this.appealCamT = 0.55;
        break;
      case 'decision':
        this.umpire.show(e.out ? 'out' : 'notout');
        if (e.out) {
          this.audio.play('catch', 0.8);
          this.haptics.wicket();
          this.hud.banner('OUT', 'The finger goes up', 'red', false, 2);
          this.shownHeadline = 'OUT';
        } else {
          this.audio.play('cheer', 0.7);
          this.hud.banner('NOT OUT', 'The umpire shakes his head', 'lime', false, 2);
          this.shownHeadline = 'NOT OUT';
        }
        break;
      case 'stumps':
        this.audio.play('stumps', 1);
        this.audio.play('bails', 0.8);
        this.audio.play('groan', 0.7);
        this.haptics.wicket();
        this.setSlow(0.16, 0.95);
        _v.set(2.1 * this.hand, 0.62, -1.9);
        this.cams.set('stumps', { duration: 0.16, anchor: _v, focus: new Vector3(0, 0.42, 0.15) });
        this.hud.banner('BOWLED', e.playedOn ? 'Played on' : 'Through the gate', 'red', false, 2.2);
        this.shownHeadline = 'BOWLED';
        this.umpire.show('out');
        break;
      case 'boundary':
        if (e.runs === 6) {
          this.audio.play('roar', 1);
          this.stadium.cheer(1);
          // the jump starts where the ball comes down and runs round the ground
          this.stadium.wave(b.pos.x + b.vel.x * 0.8, b.pos.z + b.vel.z * 0.8);
          this.hud.banner('SIX', sim.quality >= CFG.contact.six ? 'Perfect middle' : '', 'lime', false, 2.4);
          this.shownHeadline = 'SIX';
          this.umpire.show('six');
        } else {
          this.audio.play('cheer', 0.9);
          this.stadium.cheer(0.75);
          this.hud.banner('FOUR', sim.edge ? 'Edged, and it runs away' : '', 'white', false, 2);
          this.shownHeadline = 'FOUR';
          this.umpire.show('four');
        }
        break;
      case 'crowdCatch':
        break;
      case 'fielded':
        this.audio.playAt('glove', 0.35, b.pos);
        break;
      case 'dead':
        this.onDead(e.outcome);
        break;
    }
  }

  private onDead(o: Outcome) {
    this.score.record(o);
    this.hud.update(this.score, this.mode);
    this.hud.card(o, this.settings.batDiagram, this.sim.assist);
    this.hud.skipHint(false);
    this.updateScreen();
    if (o.headline !== this.shownHeadline || this.skipping) {
      const tone = o.wicket ? 'red' : o.runs >= 4 || o.type === 'notout' ? 'lime' : 'white';
      const small = o.runs < 4 && !o.wicket && o.type !== 'notout';
      this.hud.banner(o.headline, o.detail, tone as any, small, this.holdTime());
      if (this.skipping) {
        if (o.type === 'six') this.audio.play('roar', 0.8);
        else if (o.type === 'four') this.audio.play('cheer', 0.8);
        else if (o.wicket) this.audio.play('groan', 0.7);
      }
    }
    if (o.appeal === 'out' && this.reviews > 0) {
      // given out caught behind: the batsman may send it upstairs
      this.drsOutcome = o;
      $('drs-left').textContent = `${this.reviews} left`;
      show($('btn-drs'), true);
      this.drsOffer = true;
    }
    if (o.wicket && this.mode.id === 'practice') this.hud.toast('Out - but practice never ends', 1.6);
    this.dstate = 'hold';
    this.timer = this.drsOffer ? 4.5 : this.holdTime();
    this.slowTimer = 0;
    this.audio.setCrowdLevel(0.22);
  }

  // ---------------------------------------------------------------- frame

  /** with motion controls the player has to swing the phone; other schemes stroke automatically */
  private swingIntent(): { dir: number; power: number; scoop?: boolean } | null | undefined {
    const m = this.input.motion;
    if (this.input.override || this.input.scheme !== 'motion' || !this.settings.swingToHit || !m.hasGyro) return undefined;
    if (this.sweep) return { dir: m.swing.dir * this.hand, power: m.swing.power, scoop: m.swing.scoop };
    if (performance.now() - m.swing.t > CFG.motion.swingWindow * 1000) return null;
    return { dir: m.swing.dir * this.hand, power: m.swing.power, scoop: m.swing.scoop };
  }

  private reviews = 1;
  private drsOffer = false;
  private drsActive = false;
  private drsOutcome: Outcome | null = null;
  private drsRaf = 0;
  private drsTimers: number[] = [];

  private endDrs() {
    this.drsOffer = this.drsActive = false;
    this.drsOutcome = null;
    cancelAnimationFrame(this.drsRaf);
    for (const t of this.drsTimers) clearTimeout(t);
    this.drsTimers.length = 0;
    show($('btn-drs'), false);
    show($('drs'), false);
  }

  /** the batsman reviews: UltraEdge shows whether the ball really touched the bat */
  private startDrs() {
    const o = this.drsOutcome;
    if (!o || !this.drsOffer || this.dstate !== 'hold') return;
    this.drsOffer = false;
    this.drsActive = true;
    show($('btn-drs'), false);
    show($('drs'), true);
    this.timer = 99;
    this.audio.play('ui', 0.6);
    const verdict = $('drs-verdict');
    verdict.className = 'drs-verdict';
    verdict.textContent = 'Decision pending…';
    const cv = $('drs-wave') as HTMLCanvasElement;
    const g = cv.getContext('2d')!;
    const W = cv.width;
    const H = cv.height;
    const t0 = performance.now();
    const DUR = 2600;
    const noise = Array.from({ length: W }, (_, i) => Math.sin(i * 0.7) * 1.2 + Math.sin(i * 0.23 + 1) * 1.6 + (Math.random() - 0.5) * 2.4);
    const draw = () => {
      const k = Math.min(1, (performance.now() - t0) / DUR);
      g.clearRect(0, 0, W, H);
      g.strokeStyle = 'rgba(255,255,255,0.08)';
      g.lineWidth = 1;
      for (let x = 0; x < W; x += 40) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }
      // the frame where the ball passes the bat
      const bx = W * 0.62;
      g.fillStyle = 'rgba(200,243,29,0.12)';
      g.fillRect(bx - 14, 0, 28, H);
      g.fillStyle = 'rgba(255,255,255,0.5)';
      g.font = '700 10px system-ui, sans-serif';
      g.fillText('BALL PASSES BAT', bx - 44, 14);
      g.strokeStyle = '#c8f31d';
      g.lineWidth = 2;
      g.beginPath();
      const end = Math.floor(W * k);
      for (let x = 0; x < end; x++) {
        let y = noise[x];
        if (o.edgeReal) {
          const d = x - bx;
          y += Math.exp(-(d * d) / 60) * Math.sin(d * 1.3) * 52;
        }
        if (x === 0) g.moveTo(x, H / 2 + y);
        else g.lineTo(x, H / 2 + y);
      }
      g.stroke();
      if (k < 1) this.drsRaf = requestAnimationFrame(draw);
    };
    draw();
    this.drsTimers.push(
      window.setTimeout(() => {
        if (o.edgeReal) {
          verdict.textContent = 'Spike on UltraEdge - OUT. Review lost';
          verdict.className = 'drs-verdict out';
          this.reviews--;
          this.audio.play('groan', 0.7);
          this.haptics.wicket();
        } else {
          verdict.textContent = 'No edge - decision overturned. NOT OUT';
          verdict.className = 'drs-verdict notout';
          this.score.wickets--;
          o.wicket = false;
          o.headline = 'NOT OUT';
          o.detail = 'Overturned on review';
          o.appeal = 'notout';
          this.umpire.show('notout');
          this.audio.play('cheer', 0.9);
          this.hud.update(this.score, this.mode);
          this.hud.banner('NOT OUT', 'Overturned on review', 'lime', false, 2);
        }
      }, DUR + 300),
      window.setTimeout(() => {
        this.endDrs();
        this.timer = 0.6;
      }, DUR + 2300),
    );
  }

  private deliveryId = 0;
  private guardK = 1;
  private tap = 0;
  private tapT = 0;
  private sweep: { dir: number; off: number } | null = null;

  /**
   * A swing of the phone sweeps the bat across to the ball. Where on the blade the ball
   * lands is down to timing: swing on time and it is middled, swing early and the bat is
   * already past it, swing late and it has not arrived - both end up on an edge or a miss.
   */
  private updateSweep(dt: number) {
    const sim = this.sim;
    const m = this.input.motion;
    const on = !this.input.override && this.input.scheme === 'motion' && this.settings.swingToHit && m.hasGyro;
    if (!on || this.dstate === 'between' || this.dstate === 'runup') {
      this.sweep = null;
      this.input.sweeping = false;
      return;
    }
    const flying = this.dstate === 'live' && sim.phase === 'flight' && !sim.missed;
    if (flying && !this.sweep && performance.now() - m.swing.t < 120 && sim.timeToContact < 0.7) {
      const M = CFG.motion;
      const err = sim.timeToContact - M.sweepIdeal;
      const k = err > 0 ? clamp((err - M.sweepGrace) / M.sweepSpan, 0, 1) : -clamp((-err - M.sweepGrace) / M.sweepSpan, 0, 1);
      const dir = this.hand;
      this.sweep = { dir: m.swing.dir, off: dir * k * (CFG.bat.halfWidth + 0.03) };
      this.input.sweeping = true;
    }
    if (flying && this.sweep && sim.predictArrival(this.arrival)) {
      const t = this.input.target;
      t.x = damp(t.x, this.arrival.x + this.sweep.off, 30, dt);
      t.y = damp(t.y, clamp(this.arrival.y, CFG.bat.minY, CFG.bat.maxY), 30, dt);
    }
  }

  private computeSwing(dtScaled: number): number {
    const sim = this.sim;
    const T = CFG.timing;
    const BACK = 0.95;
    if (this.dstate === 'live' && sim.phase === 'flight' && !sim.missed) {
      const tc = sim.timeToContact;
      if (tc > T.swingBackStart) return 0;
      if (tc > T.swingForwardStart) return BACK * smoothstep(T.swingBackStart, T.swingForwardStart, tc);
      const u = clamp(1 - tc / T.swingForwardStart, 0, 1);
      return BACK * (1 - Math.pow(u, 1.7));
    }
    if (sim.contactTime >= 0 && (this.dstate === 'live' || this.dstate === 'hold')) {
      this.followT += dtScaled;
      const kind = sim.shot?.kind ?? 'miss';
      const F = kind === 'six' ? 2.1 : kind === 'four' ? 1.7 : kind === 'good' ? 1.2 : kind === 'edge' ? 0.9 : kind === 'miss' ? 1.1 : 0.22;
      const t = this.followT;
      const out = 1 - Math.exp(-t * 16);
      const back = smoothstep(0.75, 1.5, t);
      const sw = sim.swingIntent;
      this.twist = (kind === 'six' || kind === 'four' ? 0.5 : 0.15) * out * (1 - back) * (sw ? (sw.dir >= 0 ? 1 : -1) * (0.6 + Math.abs(sw.dir)) : this.hand);
      return -F * out * (1 - back);
    }
    this.twist = 0;
    return this.tap * 0.34 * this.guardK;
  }

  private autopilot() {
    const a = this.dev.auto;
    const sim = this.sim;
    if (a === 'off' || this.dstate !== 'live' || sim.phase !== 'flight' || sim.missed) {
      if (a === 'off' || this.dstate === 'between') this.input.override = null;
      return;
    }
    const S = CFG.bat.sweetY;
    const side = (sim.pose.X.x > 0 ? 1 : -1) * this.hand;
    let lx = 0;
    let ly = S;
    if (a === 'four') lx = 0.027;
    else if (a === 'good') lx = 0.041;
    else if (a === 'outside') lx = side * (CFG.bat.halfWidth + 0.02);
    else if (a === 'feather') lx = side * (CFG.bat.halfWidth + 0.0328);
    else if (a === 'inside') lx = -side * (CFG.bat.halfWidth + 0.02);
    else if (a === 'toe') ly = 0.02;
    else if (a === 'miss') lx = side * 0.3;
    if (sim.solveAim(lx, ly, _aim)) this.input.override = { x: _aim.x, y: _aim.y };
  }

  frame(dt: number) {
    this.perf.frame(dt);
    this.time += dt;
    const sim = this.sim;
    const playing = this.state === 'play';
    const dev = this.dev;

    // ---- time scale: accessibility speed x cinematic slow motion x developer slider
    if (this.slowTimer > 0) this.slowTimer -= dt;
    let cine = this.slowTimer > 0 ? this.slowValue : 1;
    const cp = sim.catchPlan;
    if (cine === 1 && cp && !cp.done && !cp.isTake && cp.t - cp.elapsed < 0.42 && !this.skipping) cine = 0.38;
    let scale = this.settings.gameSpeed * cine * dev.slow;
    if (!playing) scale = this.state === 'paused' ? 0 : 1;
    if (dev.pause) scale = 0;
    const sdt = dt * scale;

    if (playing) {
      this.autopilot();
      this.input.update(dt, this.cams.camera);
      this.updateSweep(dt);
      // between balls the batsman just stands in his guard tapping the bat; the player's
      // input only takes the bat once the ball is on its way
      const idle = (this.dstate === 'between' || this.dstate === 'runup') && !this.input.override;
      this.guardK = idle ? 1 : Math.max(0, this.guardK - dt / 0.22);
      if (this.guardK > 0) {
        this.tapT += dt;
        const ph = this.tapT % 1.9;
        this.tap = ph < 0.9 ? Math.pow(Math.max(0, Math.sin(ph * 6.98)), 0.7) : 0;
        // toe grounded just outside the back foot; the tap itself is a little lift from the wrists
        const gx = (CFG.bat.neutralX - 0.1) * this.hand;
        const gy = CFG.bat.minY;
        const k = this.guardK * this.guardK * (3 - 2 * this.guardK);
        sim.setBatTarget(gx * k + this.input.target.x * (1 - k), gy * k + this.input.target.y * (1 - k));
      } else sim.setBatTarget(this.input.target.x, this.input.target.y);

      // ---- delivery state machine
      if (this.dstate === 'between') {
        this.timer -= dt;
        if (this.timer <= 0) this.startRunup();
      } else if (this.dstate === 'hold') {
        this.timer -= dt;
        if (this.timer <= 0) {
          this.endDrs();
          if (this.score.isOver) this.endGame();
          else this.beginBetween(this.settings.quickPlay ? CFG.timing.quickBetweenBalls : CFG.timing.betweenBalls);
        }
      }

      // ---- fixed-step physics
      if (this.dstate === 'live' || this.dstate === 'hold') {
        // the striker's shins (pads) as they stand now, for the ball-v-pad collision
        if (sim.pads.length === 0) sim.pads.push({ a: new Vector3(), b: new Vector3() }, { a: new Vector3(), b: new Vector3() });
        const sj = this.striker.rig.j;
        sim.pads[0].a.setFromMatrixPosition(sj.knL.matrixWorld);
        sim.pads[0].b.setFromMatrixPosition(sj.anL.matrixWorld);
        sim.pads[1].a.setFromMatrixPosition(sj.knR.matrixWorld);
        sim.pads[1].b.setFromMatrixPosition(sj.anR.matrixWorld);
        this.acc += sdt;
        if (dev.stepOnce) {
          this.acc = H;
          dev.stepOnce = false;
        }
        let n = 0;
        while (this.acc >= H && n < PHYS.maxStepsPerFrame) {
          // the bat keeps following the player between steps; the pose is already current
          sim.swingIntent = this.swingIntent();
          sim.step(H);
          this.acc -= H;
          n++;
          if (sim.phase === 'dead') break;
        }
        if (n === 60) this.acc = 0;
        if (this.dstate === 'live') {
          if (sim.contact || sim.missed) {
            this.postReal += dt;
            this.hud.skipHint(this.postReal > 0.8 && sim.phase !== 'dead');
            if (this.postReal > CFG.timing.maxCinematic && sim.phase !== 'dead') {
              this.skipping = true;
              sim.fastForward();
            }
          }
          this.replay.record(sim.ball.pos);
        }
        this.handleEvents();
      }

      if (this.appealCamT >= 0) {
        this.appealCamT -= dt;
        if (this.appealCamT < 0) {
          _v.set(1.4 * this.hand, 1.62, -17.9);
          this.cams.set('umpire', { duration: 0.45, anchor: _v, focus: new Vector3(0, 1.55, -CFG.world.pitchLength - 2.3) });
        }
      }
    } else {
      sim.setBatTarget(this.input.target.x, this.input.target.y);
    }

    // ---- bowler and ball-in-hand
    const bowlerState = sim.fielders[10];
    const fire = this.bowler.update(playing ? sdt : this.state === 'paused' ? 0 : dt, this.dstate === 'live' || this.dstate === 'hold' ? bowlerState : null);
    if (fire && this.dstate === 'runup') this.release();
    if (this.bowler.active && !this.bowler.released && this.dstate === 'runup') {
      // footsteps: the run-up gathers pace, so the steps come quicker and land harder
      const prog = clamp(1 + this.bowler.t / CFG.timing.runupDuration, 0, 1);
      this.stepAcc += sdt * (2.6 + 3.2 * prog);
      const ph = Math.floor(this.stepAcc % 2);
      if (ph !== this.stepPhase) {
        this.stepPhase = ph;
        this.audio.playAt('footstep', 0.5 + 0.9 * prog, this.bowler.rig.root.position);
      }
      // and the crowd rises with him
      this.stadium.setMoodBase(0.14 + 0.36 * prog);
    }
    const b = sim.ball;
    if (b.held) {
      if (this.dstate === 'between' || this.dstate === 'runup' || this.state !== 'play') this.bowler.getHand(b.pos);
      else {
        const holder = sim.catchPlan && sim.catchPlan.done && sim.catchPlan.willCatch ? sim.catchPlan.fielder : sim.chasePlan?.fielder;
        if (holder) {
          if (holder.role === 'bowler') this.bowler.getHand(b.pos);
          else {
            const fv = this.fielders.find((f) => f.state === holder);
            if (fv && (holder.actionT > 0.05 || holder.action === 'holding')) fv.handsWorld(b.pos);
          }
        }
      }
    }
    this.bowlerShadow.position.set(this.bowler.rig.root.position.x, 0.011, this.bowler.rig.root.position.z);

    // ---- characters
    const adt = this.state === 'paused' ? 0 : playing ? sdt : dt;
    const alert = this.dstate === 'runup' ? smoothstep(-1.4, -0.2, this.bowler.t) : this.dstate === 'live' ? 1 : 0;
    for (const f of this.fielders) f.update(adt, playing ? alert : 0);
    this.umpire.update(adt);
    this.nonStriker.update(adt, alert);
    this.stumpsNear.sync(sim.stumps);

    // ---- bat
    this.swing = playing ? this.computeSwing(sdt) : damp(this.swing, 0, 8, dt);
    // with motion controls the bat follows the phone itself: lift the phone and the bat
    // lifts, lean it and the bat leans. That freedom fades out as the ball arrives so the
    // bat that meets the ball is exactly the one the collision code uses.
    let lift = 0;
    let roll = 0;
    const mo = this.input.motion;
    if (playing && !this.input.override && this.input.scheme === 'motion' && mo.status === 'active' && mo.calibration.calibrated) {
      const tc = this.dstate === 'live' && sim.phase === 'flight' && !sim.missed ? sim.timeToContact : sim.contactTime >= 0 && this.dstate !== 'between' && this.dstate !== 'runup' ? 0 : 1;
      const free = smoothstep(0.08, 0.35, tc) * (1 - this.guardK);
      const p = (mo.settings.invertY ? mo.tilt.pitch : -mo.tilt.pitch) * (Math.PI / 180);
      lift = clamp(p * 1.6, -0.35, 1.9) * free;
      roll = clamp(-mo.tilt.roll * (Math.PI / 180) * 0.9, -0.9, 0.9) * free;
    }
    this.liftVis = damp(this.liftVis, lift, 18, dt);
    this.rollVis = damp(this.rollVis, roll, 18, dt);
    this.bat.update(sim.pose, Math.max(this.swing, this.liftVis) + Math.min(0, this.swing), this.twist, this.hand, this.cams.eye, this.rollVis);
    this.striker.update(dt, this.bat.gripWorld(this.grip), this.swing, this.bat.gripTopWorld(this.gripTop), this.bat.handleAxisWorld(this.gripAxis));
    const aids = this.mode.aids && playing;
    this.bat.sweetViz.visible = (aids && this.settings.showSweet) || dev.showSweet;
    this.bat.sweetViz.scale.setScalar(sim.assist);
    this.bat.boxViz.visible = dev.showBox;
    this.replay.line.visible = dev.showTrail;

    // ---- landing marker (practice aid / dev)
    let showMarker = false;
    if (playing && this.dstate === 'live' && sim.phase === 'flight' && !sim.missed) {
      if (sim.predictArrival(this.arrival) && (this.settings.showTrajectory || dev.showTrail)) {
        showMarker = true;
        this.marker.position.set(this.arrival.x, this.arrival.y, CFG.bat.planeZ);
      }
    }
    this.marker.visible = showMarker;

    // ---- ball, world, camera, render
    this.ball.sync(b, this.dstate === 'live' && scale > 0 ? clamp(this.acc / H, 0, 1) : 1, adt, this.cams.camera.position);
    this.stadium.update(adt);
    this.cams.update(dt, this.ball.mesh.position);
    dev.update(dt);
    syncPlayerModels();
    if (this.turf) {
      // preview venue: fielders standing beyond the nets are not drawn
      for (const f of this.fielders) {
        const p = f.rig.root.position;
        f.rig.root.visible = f.shadow.visible = Math.abs(p.x) < TURF.HW - 0.6 && p.z < TURF.Z0 - 0.6 && p.z > TURF.Z1 + 0.6;
      }
    }
    this.contact.update(this.night || this.turf ? 0.62 : 0.5);
    if (!this.turf) {
      // real shadow maps cover the square; beyond it (or with shadows off) the cheap blob stands in
      const maps = this.renderer.shadowMap.enabled;
      const far = (p: Vector3) => !maps || Math.abs(p.x) > 22 || p.z > 19 || p.z < -37;
      for (const f of this.fielders) f.shadow.visible = far(f.rig.root.position);
      // only players the shadow map can reach are drawn into it; nobody outside the picture is drawn at all
      _frustum.setFromProjectionMatrix(_pm.multiplyMatrices(this.cams.camera.projectionMatrix, this.cams.camera.matrixWorldInverse));
      for (const r of this.allRigs) {
        const sk = r.skin;
        if (!sk) continue;
        const p = r.root.position;
        sk.setCasting(!far(p));
        _sphere.center.set(p.x, 1, p.z);
        sk.scene.visible = !far(p) || _frustum.intersectsSphere(_sphere);
      }
      this.umpire.shadow.visible = far(this.umpire.rig.root.position);
      this.nonStriker.shadow.visible = far(this.nonStriker.rig.root.position);
      this.striker.shadow.visible = far(this.striker.rig.root.position);
      this.bowlerShadow.visible = far(this.bowler.rig.root.position);
    }
    // the sound follows the picture: same camera, same crowd mood
    this.audio.setListener(this.cams.camera);
    this.audio.setMood(this.stadium.mood);
    if (!this.ducked && this.dstate === 'live' && sim.timeToContact > 0 && sim.timeToContact < 0.13) {
      this.ducked = true;
      this.audio.duck(0.16);
    }
    this.renderer.render(this.scene, this.cams.camera);
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.cams.resize(w, h);
  }
}
