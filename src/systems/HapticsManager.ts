/** Vibration feedback where the browser supports it (Android Chrome). iOS Safari has no Vibration API - calls are no-ops. */
export class HapticsManager {
  enabled = true;
  readonly supported = typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';

  private label: HTMLLabelElement | null = null;

  /**
   * iPhone Safari has no Vibration API. Toggling a native switch control does fire the
   * system haptic on iOS 17.4+, so a hidden one is clicked instead: one tick per pulse.
   */
  private iosTick(times: number) {
    if (typeof document === 'undefined') return;
    if (!this.label) {
      const l = document.createElement('label');
      l.style.cssText = 'position:fixed;left:-99px;top:0;opacity:0;pointer-events:none';
      const i = document.createElement('input');
      i.type = 'checkbox';
      i.setAttribute('switch', '');
      l.appendChild(i);
      document.body.appendChild(l);
      this.label = l;
    }
    for (let k = 0; k < times; k++) setTimeout(() => this.label!.click(), k * 45);
  }

  private buzz(pattern: number | number[]) {
    if (!this.enabled) return;
    if (!this.supported) {
      const total = typeof pattern === 'number' ? pattern : pattern.reduce((a, b) => a + b, 0);
      this.iosTick(Math.max(1, Math.min(6, Math.round(total / 30))));
      return;
    }
    try {
      navigator.vibrate(pattern);
    } catch {
      /* ignore */
    }
  }
  /** the faintest touch: lets you feel you nicked it */
  feather() {
    this.buzz(45);
  }
  edge() {
    this.buzz([70, 30, 70]);
  }
  weak() {
    this.buzz(22);
  }
  good() {
    this.buzz(35);
  }
  middle() {
    this.buzz([55, 30, 25]);
  }
  wicket() {
    this.buzz([90, 60, 140]);
  }
  tap() {
    this.buzz(6);
  }
}
