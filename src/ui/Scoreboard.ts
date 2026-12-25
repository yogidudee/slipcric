import { CFG } from '../core/Config';
import type { Outcome } from '../core/DeliverySim';
import type { GameMode } from '../modes/Modes';
import { DELIVERY_LABEL, DeliveryType } from '../physics/DeliveryGenerator';
import type { ScoringSystem } from '../systems/ScoringSystem';
import { $, show } from './dom';

const REGION_LABEL: Record<string, string> = {
  sweet: 'Sweet spot',
  innerMiddle: 'Middle',
  outerMiddle: 'Off-centre',
  upperBlade: 'High on blade',
  lowerBlade: 'Low on blade',
  toe: 'Toe',
  splice: 'Splice',
  leftEdge: 'Edge',
  rightEdge: 'Edge',
  handle: 'Handle',
  miss: 'Missed',
};

/** In-play HUD: score, balls, outcome banner, and the per-ball feedback card with the bat diagram. */
export class Scoreboard {
  private bannerTimer = 0;
  private toastTimer = 0;

  showHud(on: boolean) {
    show($('hud'), on);
    if (!on) this.hideBanner();
  }

  update(score: ScoringSystem, mode: GameMode) {
    $('hud-runs').textContent = String(score.runs);
    $('hud-wkts').textContent = String(score.wickets);
    $('hud-mode').textContent = mode.title.toUpperCase();
    const pips = $('hud-pips');
    if (mode.id === 'challenge') {
      $('hud-balls').textContent = `${score.ballsLeft} BALL${score.ballsLeft === 1 ? '' : 'S'} LEFT`;
      let h = '';
      for (let i = 0; i < mode.maxBalls; i++) {
        const o = score.history[i];
        const cls = !o ? (i === score.balls ? 'cur' : '') : o.wicket ? 'w' : o.runs >= 4 ? 'b' : o.runs > 0 ? 'r' : 'd';
        h += `<i class="${cls}"></i>`;
      }
      pips.innerHTML = h;
    } else {
      $('hud-balls').textContent = mode.id === 'survival' ? `BALL ${score.balls + 1}` : `BALLS ${score.balls}`;
      pips.innerHTML = '';
    }
  }

  speed(kmh: number, type: DeliveryType | null) {
    show($('hud-speed'), kmh > 0);
    $('hud-kmh').textContent = String(Math.round(kmh));
    $('hud-dtype').textContent = type ? DELIVERY_LABEL[type] : '';
  }

  banner(main: string, sub = '', tone: 'white' | 'lime' | 'red' = 'white', small = false, hold = 1.6) {
    const el = $('banner');
    el.className = `${tone === 'white' ? '' : tone} ${small ? 'small' : ''}`;
    // restart the CSS animation
    void el.offsetWidth;
    $('banner-main').textContent = main;
    $('banner-sub').textContent = sub;
    clearTimeout(this.bannerTimer);
    this.bannerTimer = window.setTimeout(() => this.hideBanner(), hold * 1000);
  }

  hideBanner() {
    clearTimeout(this.bannerTimer);
    const el = $('banner');
    if (el.classList.contains('hidden')) return;
    el.classList.add('out');
    this.bannerTimer = window.setTimeout(() => el.classList.add('hidden'), 280);
  }

  toast(text: string, seconds = 1.8) {
    const el = $('toast');
    el.textContent = text;
    show(el, true);
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => show(el, false), seconds * 1000);
  }

  skipHint(on: boolean) {
    show($('skip'), on);
  }

  hideCard() {
    show($('card'), false);
  }

  /** after each ball: accuracy, contact region, pace, distance and exactly where it hit the blade */
  card(o: Outcome, diagram: boolean, assist: number) {
    $('card-acc').textContent = o.hit ? `${o.quality}%` : '—';
    $('card-contact').textContent = o.hit ? (o.edge ? `${o.edge[0].toUpperCase()}${o.edge.slice(1)} edge` : REGION_LABEL[o.region] ?? o.region) : 'Missed';
    $('card-speed').textContent = `${Math.round(o.speedKmh)} km/h`;
    $('card-dist').textContent = o.hit ? `${Math.round(o.distance)} m` : '—';
    const svg = $('bat-diagram') as unknown as SVGElement;
    (svg as any).style.display = diagram ? '' : 'none';
    if (diagram) svg.innerHTML = batDiagram(o, assist);
    show($('card'), true);
  }
}

/** small top-down picture of the blade with the scoring ellipses and the impact mark */
function batDiagram(o: Outcome, assist: number): string {
  const B = CFG.bat;
  const S = 360; // px per metre
  const hw = B.halfWidth * S;
  const len = B.bladeLength * S;
  const yOf = (ly: number) => len - ly * S;
  const cy = yOf(B.sweetY);
  const ell = (k: number, stroke: string, fill: string) => {
    const rx = B.sweetAx * k * assist * S;
    const up = B.sweetByUp * k * assist * S;
    const dn = B.sweetByDown * k * assist * S;
    return `<path d="M ${-rx} ${cy} A ${rx} ${up} 0 0 1 ${rx} ${cy} A ${rx} ${dn} 0 0 1 ${-rx} ${cy} Z" fill="${fill}" stroke="${stroke}" stroke-width="1"/>`;
  };
  let s = `<rect x="-6" y="-10" width="12" height="16" rx="3" fill="#15233f"/>`;
  s += `<path d="M ${-hw} 14 Q ${-hw} 0 -6 0 L 6 0 Q ${hw} 0 ${hw} 14 L ${hw} ${len - 10} Q ${hw} ${len} 0 ${len + 3} Q ${-hw} ${len} ${-hw} ${len - 10} Z" fill="#e3cf9d" stroke="#8b7343" stroke-width="1.5"/>`;
  s += `<clipPath id="bc"><rect x="${-hw}" y="0" width="${hw * 2}" height="${len + 3}"/></clipPath><g clip-path="url(#bc)">`;
  s += ell(1, 'rgba(10,18,36,0.25)', 'rgba(10,18,36,0.06)');
  s += ell(0.632, 'rgba(10,18,36,0.45)', 'rgba(255,255,255,0.35)');
  s += ell(0.316, '#6f8a00', '#c8f31d');
  s += `</g>`;
  if (o.hit) {
    const x = Math.max(-36, Math.min(36, o.lx * S));
    const y = Math.max(-8, Math.min(len + 8, yOf(o.ly)));
    s += `<circle cx="${x}" cy="${y}" r="${CFG.world.ballRadius * S}" fill="rgba(200,30,40,0.28)" stroke="#c81e28" stroke-width="1.5"/><circle cx="${x}" cy="${y}" r="2.6" fill="#c81e28"/>`;
  } else {
    s += `<text x="0" y="${len / 2}" text-anchor="middle" font-size="13" font-weight="800" fill="#c81e28" transform="rotate(-90 0 ${len / 2})">MISSED</text>`;
  }
  return s;
}
