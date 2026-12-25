/** Vibration feedback where the browser supports it (Android Chrome). iOS Safari has no Vibration API - calls are no-ops. */
export class HapticsManager {
  enabled = true;
  readonly supported = typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';

  private buzz(pattern: number | number[]) {
    if (!this.enabled || !this.supported) return;
    try {
      navigator.vibrate(pattern);
    } catch {
      /* ignore */
    }
  }
  /** the faintest touch: lets you feel you nicked it */
  feather() {
    this.buzz(8);
  }
  edge() {
    this.buzz(16);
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
