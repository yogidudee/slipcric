import type { InputManager } from '../input/InputManager';
import { $, onTap, show } from './dom';

/**
 * Motion onboarding: tap to grant permission -> detect sensors -> hold neutral -> sample ->
 * play. Falls back to touch / mouse with a clear message if motion is denied or missing.
 */
export class CalibrationScreen {
  private raf = 0;
  private done: ((usedMotion: boolean) => void) | null = null;
  private busy = false;

  constructor(private input: InputManager) {
    onTap($('calib-go'), () => this.go());
    onTap($('calib-skip'), () => this.finish(false));
  }

  open(done: (usedMotion: boolean) => void) {
    this.done = done;
    this.busy = false;
    const st = this.input.motion.status;
    $('calib-title').textContent = 'Motion controls';
    $('calib-text').textContent = 'Your phone is the bat. Tilt it to line the bat up with the ball, then swing the phone through the ball to play your shot: swing across to the off side for a cover drive, across the line for the leg side. No swing is a dead-bat block.';
    $('calib-go').querySelector('b')!.textContent = st === 'active' ? 'Calibrate' : 'Tap to Enable Motion';
    show($('calib-go'), true);
    show($('calib-progress'), false);
    show($('calib-test'), false);
    show($('calib-anim'), true);
    if (st === 'unsupported') this.explain('Motion sensors not available', window.isSecureContext ? 'This device or browser does not expose motion sensors. You can play with touch-and-drag or the mouse instead.' : 'Motion sensors need a secure (https) page. Open the https link, or play with touch-and-drag.');
    show($('calib'), true);
  }

  private explain(title: string, text: string) {
    $('calib-title').textContent = title;
    $('calib-text').textContent = text;
    show($('calib-go'), false);
    show($('calib-anim'), false);
  }

  private async go() {
    if (this.busy) return;
    this.busy = true;
    const m = this.input.motion;
    if (m.status !== 'active') {
      $('calib-text').textContent = 'Checking sensors…';
      const st = await m.enable();
      if (st === 'denied') {
        this.busy = false;
        this.explain('Motion permission denied', 'To use tilt controls on iPhone: close this tab, reopen the page and tap Allow when asked (or Settings › Safari › Motion & Orientation Access). For now you can play with touch-and-drag.');
        show($('calib-go'), true);
        $('calib-go').querySelector('b')!.textContent = 'Try again';
        return;
      }
      if (st !== 'active') {
        this.busy = false;
        this.explain('Motion sensors not available', 'No motion data is arriving from this device. You can play with touch-and-drag or the mouse instead.');
        return;
      }
    }
    // neutral pose capture
    $('calib-title').textContent = 'Hold still…';
    $('calib-text').textContent = 'Hold your phone comfortably in both hands, the way you want to play. That position becomes the neutral guard.';
    show($('calib-go'), false);
    show($('calib-progress'), true);
    show($('calib-anim'), false);
    const bar = $('calib-progress').querySelector('i') as HTMLElement;
    await new Promise((r) => setTimeout(r, 650));
    let finished = false;
    m.calibrate(() => (finished = true));
    const tick = () => {
      bar.style.width = `${Math.round(m.calibration.progress * 100)}%`;
      if (!finished) this.raf = requestAnimationFrame(tick);
      else this.learn();
    };
    tick();
  }

  /** two sample swings - right, then left - so direction is the player's own, not a guess */
  private learn(retry = false) {
    const m = this.input.motion;
    if (!m.hasGyro) return this.test();
    show($('calib-progress'), false);
    show($('calib-go'), false);
    const ask = (title: string, text: string) =>
      new Promise<[number, number, number]>((res) => {
        $('calib-title').textContent = title;
        $('calib-text').textContent = text;
        m.learnSwing(res);
      });
    const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
    (async () => {
      const right = await ask(
        'Swing to the RIGHT',
        (retry ? 'Those two looked the same - try again. ' : '') + 'Hold the phone like your bat and play one proper shot to your RIGHT.',
      );
      $('calib-title').textContent = 'Got it';
      await pause(700);
      const left = await ask('Now swing to the LEFT', 'Same again, but play the shot to your LEFT.');
      if (!m.setSwingSamples(right, left)) return this.learn(true);
      $('calib-title').textContent = 'Got it';
      await pause(500);
      this.test();
    })();
  }

  /** short live test so the player can feel the mapping before the first ball */
  private test() {
    const m = this.input.motion;
    $('calib-title').textContent = 'Calibrated';
    $('calib-text').textContent = m.hasGyro ? 'Try a few swings: the word below is how the game reads each one. If it shows the wrong side, tap Redo swings.' : 'Tilt gently: the dot is your bat. You can recalibrate any time from the corner of the screen.';
    show($('calib-progress'), false);
    show($('calib-test'), true);
    show($('calib-go'), true);
    $('calib-go').querySelector('b')!.textContent = 'Start batting';
    const dot = $('calib-dot');
    const read = $('calib-read');
    const redo = $('calib-redo');
    show(read, m.hasGyro);
    show(redo, m.hasGyro);
    read.textContent = '—';
    const loop = () => {
      if (performance.now() - m.swing.t < 900) read.textContent = m.describeSwing();
      dot.style.transform = `translate(${m.u * 52}px, ${-m.v * 26}px)`;
      this.raf = requestAnimationFrame(loop);
    };
    loop();
    this.busy = false;
    // the primary button now starts the game
    const go = $('calib-go');
    const start = (e: Event) => {
      e.stopImmediatePropagation();
      go.removeEventListener('click', start, true);
      this.finish(true);
    };
    go.addEventListener('click', start, true);
    redo.onclick = () => {
      go.removeEventListener('click', start, true);
      cancelAnimationFrame(this.raf);
      show($('calib-test'), false);
      show(read, false);
      show(redo, false);
      this.learn();
    };
  }

  private finish(usedMotion: boolean) {
    cancelAnimationFrame(this.raf);
    this.input.motion.cancelLearn();
    show($('calib-read'), false);
    show($('calib-redo'), false);
    show($('calib'), false);
    const d = this.done;
    this.done = null;
    d?.(usedMotion);
  }
}
