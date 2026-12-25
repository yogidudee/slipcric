import type { Game } from '../core/Game';
import { DELIVERY_LABEL, DELIVERY_TYPES } from '../physics/DeliveryGenerator';
import { $ } from '../ui/dom';

export type AutoAim = 'off' | 'perfect' | 'four' | 'good' | 'outside' | 'feather' | 'inside' | 'toe' | 'miss';

/**
 * Hidden developer panel. Toggle with the ` (backtick) key or F2, or a three-finger tap.
 * Live stats, motion readings, physics controls and the forced test scenarios.
 */
export class DebugPanel {
  open = false;
  pause = false;
  stepOnce = false;
  slow = 1;
  showBox = false;
  showSweet = false;
  showTrail = false;
  forceType: string = '';
  forceSpeed = 0;
  seed: number | null = null;
  auto: AutoAim = 'off';
  private pre!: HTMLPreElement;
  private acc = 0;

  constructor(private game: Game) {
    window.addEventListener('keydown', (e) => {
      if (e.key === '`' || e.key === 'F2') this.toggle();
    });
    window.addEventListener('touchstart', (e) => {
      if (e.touches.length === 3) this.toggle();
    });
    this.build();
  }

  toggle(on = !this.open) {
    this.open = on;
    $('dev').classList.toggle('hidden', !on);
  }

  private build() {
    const el = $('dev');
    el.innerHTML = '';
    this.pre = document.createElement('pre');
    el.appendChild(this.pre);
    const row = (title?: string) => {
      if (title) {
        const h = document.createElement('h4');
        h.textContent = title;
        el.appendChild(h);
      }
      const r = document.createElement('div');
      r.className = 'dr';
      el.appendChild(r);
      return r;
    };
    const btn = (r: HTMLElement, label: string, fn: (b: HTMLButtonElement) => void, toggle?: () => boolean) => {
      const b = document.createElement('button');
      b.textContent = label;
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        fn(b);
        if (toggle) b.classList.toggle('on', toggle());
      });
      r.appendChild(b);
      return b;
    };

    let r = row('DELIVERY');
    const sel = document.createElement('select');
    sel.add(new Option('mode default', ''));
    for (const t of DELIVERY_TYPES) sel.add(new Option(DELIVERY_LABEL[t], t));
    sel.addEventListener('change', () => (this.forceType = sel.value));
    r.appendChild(sel);
    const sp = document.createElement('input');
    sp.type = 'range';
    sp.min = '0';
    sp.max = '160';
    sp.value = '0';
    const spo = document.createElement('span');
    spo.textContent = 'speed: mode';
    sp.addEventListener('input', () => {
      this.forceSpeed = Number(sp.value) < 50 ? 0 : Number(sp.value);
      spo.textContent = this.forceSpeed ? `${this.forceSpeed} km/h` : 'speed: mode';
    });
    r.append(sp, spo);
    r = row();
    const seed = document.createElement('input');
    seed.type = 'number';
    seed.placeholder = 'seed';
    seed.style.width = '70px';
    seed.addEventListener('change', () => (this.seed = seed.value === '' ? null : Number(seed.value)));
    r.appendChild(seed);
    btn(r, 'Reset delivery', () => this.game.resetDelivery());

    r = row('TIME');
    const sl = document.createElement('input');
    sl.type = 'range';
    sl.min = '0.05';
    sl.max = '1';
    sl.step = '0.05';
    sl.value = '1';
    const slo = document.createElement('span');
    slo.textContent = '1.00×';
    sl.addEventListener('input', () => {
      this.slow = Number(sl.value);
      slo.textContent = `${this.slow.toFixed(2)}×`;
    });
    r.append(sl, slo);
    btn(r, 'Pause', () => (this.pause = !this.pause), () => this.pause);
    btn(r, 'Step', () => (this.stepOnce = true));

    r = row('AUTOPILOT / FORCED TESTS');
    const modes: [string, AutoAim][] = [['Off', 'off'], ['Middle', 'perfect'], ['Four', 'four'], ['Good', 'good'], ['Outside edge', 'outside'], ['Feather', 'feather'], ['Inside edge', 'inside'], ['Toe', 'toe'], ['Miss', 'miss']];
    const autoBtns: HTMLButtonElement[] = [];
    for (const [label, m] of modes) {
      const b = btn(r, label, () => {
        this.auto = m;
        autoBtns.forEach((x) => x.classList.remove('on'));
        b.classList.add('on');
      });
      autoBtns.push(b);
    }
    autoBtns[0].classList.add('on');
    r = row();
    btn(r, 'Force straight', () => {
      this.forceType = 'straight';
      sel.value = 'straight';
    });
    btn(r, 'Edge test', () => {
      this.forceType = 'off';
      sel.value = 'off';
      this.auto = 'outside';
      autoBtns.forEach((x, i) => x.classList.toggle('on', i === 4));
      this.game.sim.forceCatch = null;
    });
    btn(r, 'Slip catch', () => {
      this.forceType = 'off';
      sel.value = 'off';
      this.auto = 'outside';
      autoBtns.forEach((x, i) => x.classList.toggle('on', i === 4));
      this.game.sim.forceCatch = 'catch';
    });
    btn(r, 'Dropped catch', () => {
      this.forceType = 'off';
      sel.value = 'off';
      this.auto = 'outside';
      autoBtns.forEach((x, i) => x.classList.toggle('on', i === 4));
      this.game.sim.forceCatch = 'drop';
    });
    btn(r, 'Catch: natural', () => (this.game.sim.forceCatch = null));

    r = row('VISUALISERS');
    btn(r, 'Collision', () => (this.showBox = !this.showBox), () => this.showBox);
    btn(r, 'Sweet spot', () => (this.showSweet = !this.showSweet), () => this.showSweet);
    btn(r, 'Trajectory', () => (this.showTrail = !this.showTrail), () => this.showTrail);
    btn(r, 'Adaptive res', () => (this.game.perf.adaptive = !this.game.perf.adaptive), () => this.game.perf.adaptive).classList.add('on');
  }

  update(dt: number) {
    if (!this.open) return;
    this.acc += dt;
    if (this.acc < 0.2) return;
    this.acc = 0;
    const g = this.game;
    const s = g.sim;
    const m = g.input.motion;
    const b = s.ball;
    const f = (n: number, d = 2) => (Number.isFinite(n) ? n.toFixed(d) : '∞');
    const arr = g.arrival;
    this.pre.textContent =
      `FPS ${f(g.perf.fps, 0)}  ${f(g.perf.frameMs, 1)} ms  res ${f(g.perf.scale)}×\n` +
      `draws ${g.perf.drawCalls}  tris ${(g.perf.triangles / 1000).toFixed(0)}k\n` +
      `state ${g.state}/${g.dstate}  sim ${s.phase}\n` +
      `input ${g.input.scheme}  motion ${m.status} (${m.eventCount} ev)\n` +
      `raw  a ${f(m.raw.alpha, 1)}  b ${f(m.raw.beta, 1)}  g ${f(m.raw.gamma, 1)}\n` +
      `tilt roll ${f(m.tilt.roll, 1)}  pitch ${f(m.tilt.pitch, 1)}  -> u ${f(m.u)} v ${f(m.v)}\n` +
      `neutral roll ${f(m.calibration.neutral.roll, 1)} pitch ${f(m.calibration.neutral.pitch, 1)}\n` +
      `bat  x ${f(s.batX, 3)}  y ${f(s.batY, 3)}  swing ${f(g.swing)}\n` +
      `batY axis ${f(s.pose.Y.x)},${f(s.pose.Y.y)},${f(s.pose.Y.z)}\n` +
      `ball p ${f(b.pos.x)},${f(b.pos.y)},${f(b.pos.z)}\n` +
      `ball v ${f(b.vel.x, 1)},${f(b.vel.y, 1)},${f(b.vel.z, 1)}  ${f(b.vel.length() * 3.6, 0)} km/h\n` +
      `arrive x ${f(arr.x, 3)} y ${f(arr.y, 3)}  ttc ${f(s.timeToContact, 3)}\n` +
      `delivery ${s.spec?.type ?? '-'} ${s.spec?.speedKmh ?? 0} km/h\n` +
      `contact ${s.contact ? `${s.contact.region} lx ${f(s.contact.lx * 100, 1)}cm ly ${f(s.contact.ly * 100, 1)}cm q ${s.quality}` : s.missed ? 'MISS' : '-'}\n` +
      `catch ${s.catchPlan ? `${s.catchPlan.fielder.role} p=${f(s.catchPlan.pCatch)} ${s.catchPlan.dive ? 'dive' : ''} ${s.catchPlan.willCatch ? 'HOLD' : 'DROP'}` : '-'}`;
  }
}
