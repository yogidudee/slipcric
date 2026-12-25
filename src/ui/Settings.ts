import { DELIVERY_LABEL, DELIVERY_TYPES } from '../physics/DeliveryGenerator';
import type { Settings } from '../systems/Storage';
import { $, onTap, show } from './dom';

type Field =
  | { group: string }
  | { key: keyof Settings; label: string; hint?: string; type: 'toggle' }
  | { key: keyof Settings; label: string; hint?: string; type: 'range'; min: number; max: number; step: number; fmt?: (v: number) => string }
  | { key: keyof Settings; label: string; hint?: string; type: 'select'; options: [string, string][] };

const FIELDS: Field[] = [
  { group: 'Controls' },
  { key: 'control', label: 'Control method', type: 'select', options: [['auto', 'Automatic'], ['motion', 'Motion (tilt)'], ['touch', 'Touch drag'], ['mouse', 'Mouse / keys']] },
  { key: 'sensitivity', label: 'Bat sensitivity', hint: 'Higher = less tilt needed', type: 'range', min: 0.5, max: 2, step: 0.05, fmt: (v) => `${v.toFixed(2)}×` },
  { key: 'deadZone', label: 'Dead zone', hint: 'Ignored tilt around neutral', type: 'range', min: 0, max: 3, step: 0.25, fmt: (v) => `${v.toFixed(2)}°` },
  { key: 'invertY', label: 'Invert vertical', type: 'toggle' },
  { key: 'leftHanded', label: 'Left-handed batting', type: 'toggle' },
  { key: 'swingToHit', label: 'Swing the phone to hit', type: 'toggle' },
  { key: 'flipSwing', label: 'Flip swing direction', type: 'toggle' },
  { group: 'Gameplay' },
  { key: 'assist', label: 'Beginner assist', hint: 'Sweet spot 25% larger (shown on the bat diagram)', type: 'toggle' },
  { key: 'challengeLevel', label: 'Challenge bowling', type: 'select', options: [['easy', 'Easy 80–100 km/h'], ['medium', 'Medium 100–120'], ['hard', 'Hard 120–140']] },
  { key: 'gameSpeed', label: 'Game speed', hint: 'Slows time without changing physics', type: 'range', min: 0.5, max: 1, step: 0.05, fmt: (v) => `${Math.round(v * 100)}%` },
  { key: 'quickPlay', label: 'Quick play', hint: 'Less waiting between balls', type: 'toggle' },
  { key: 'batDiagram', label: 'Bat impact diagram', type: 'toggle' },
  { group: 'Practice' },
  { key: 'practiceSpeed', label: 'Bowling speed', type: 'range', min: 60, max: 145, step: 1, fmt: (v) => `${v}` },
  { key: 'practiceType', label: 'Delivery', type: 'select', options: [['random', 'Mixed'], ...DELIVERY_TYPES.map((t) => [t, DELIVERY_LABEL[t]] as [string, string])] },
  { key: 'showSweet', label: 'Show sweet spot on bat', type: 'toggle' },
  { key: 'showTrajectory', label: 'Show ball landing marker', type: 'toggle' },
  { group: 'Sound & display' },
  { key: 'sound', label: 'Sound', type: 'toggle' },
  { key: 'volume', label: 'Volume', type: 'range', min: 0, max: 1, step: 0.05, fmt: (v) => `${Math.round(v * 100)}%` },
  { key: 'haptics', label: 'Vibration', hint: 'Where the browser supports it', type: 'toggle' },
  { key: 'quality', label: 'Graphics quality', hint: 'Shadow/crowd changes apply on reload', type: 'select', options: [['low', 'Low'], ['medium', 'Medium'], ['high', 'High']] },
];

export class SettingsScreen {
  private onClose: (() => void) | null = null;

  constructor(private settings: Settings, private onChange: (key: keyof Settings) => void) {
    this.build();
    onTap($('settings-close'), () => this.close());
  }

  private build() {
    const body = $('settings-body');
    body.innerHTML = '';
    for (const f of FIELDS) {
      if ('group' in f) {
        const g = document.createElement('div');
        g.className = 'set-group';
        g.textContent = f.group;
        body.appendChild(g);
        continue;
      }
      const row = document.createElement('div');
      row.className = 'set';
      row.innerHTML = `<label>${f.label}${f.hint ? `<small>${f.hint}</small>` : ''}</label><div class="ctl"></div>`;
      const ctl = row.querySelector('.ctl') as HTMLElement;
      const s = this.settings as any;
      if (f.type === 'toggle') {
        const b = document.createElement('button');
        b.className = `switch ${s[f.key] ? 'on' : ''}`;
        b.setAttribute('role', 'switch');
        b.setAttribute('aria-label', f.label);
        onTap(b, () => {
          s[f.key] = !s[f.key];
          b.classList.toggle('on', s[f.key]);
          this.onChange(f.key);
        });
        ctl.appendChild(b);
      } else if (f.type === 'range') {
        const i = document.createElement('input');
        i.type = 'range';
        i.min = String(f.min);
        i.max = String(f.max);
        i.step = String(f.step);
        i.value = String(s[f.key]);
        const o = document.createElement('output');
        const fmt = f.fmt ?? ((v: number) => String(v));
        o.textContent = fmt(Number(s[f.key]));
        i.addEventListener('input', () => {
          s[f.key] = Number(i.value);
          o.textContent = fmt(Number(i.value));
          this.onChange(f.key);
        });
        ctl.append(i, o);
      } else {
        const sel = document.createElement('select');
        for (const [v, l] of f.options) sel.add(new Option(l, v, false, String(s[f.key]) === v));
        sel.addEventListener('change', () => {
          s[f.key] = sel.value;
          this.onChange(f.key);
        });
        ctl.appendChild(sel);
      }
      body.appendChild(row);
    }
  }

  open(onClose?: () => void) {
    this.onClose = onClose ?? null;
    this.build();
    show($('settings'), true);
  }

  close() {
    show($('settings'), false);
    const c = this.onClose;
    this.onClose = null;
    c?.();
  }

  get isOpen() {
    return !$('settings').classList.contains('hidden');
  }
}
