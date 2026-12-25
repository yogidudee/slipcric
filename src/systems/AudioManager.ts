/**
 * Modular audio. Every sound has a name; if a file exists at `audio/<name>.mp3` (drop
 * licensed recordings into public/audio) it is used, otherwise an original synthesised
 * stand-in is generated with the Web Audio API. Nothing here can block gameplay: every
 * call is wrapped so a missing file, a suspended context or an old browser is a no-op.
 */
export type SoundName =
  | 'ambience'
  | 'footstep'
  | 'bounce'
  | 'bat_middle'
  | 'bat_good'
  | 'bat_weak'
  | 'edge'
  | 'pad'
  | 'stumps'
  | 'bails'
  | 'glove'
  | 'cheer'
  | 'roar'
  | 'groan'
  | 'catch'
  | 'drop'
  | 'appeal'
  | 'ui';

const FILES: SoundName[] = ['ambience', 'footstep', 'bounce', 'bat_middle', 'bat_good', 'bat_weak', 'edge', 'pad', 'stumps', 'bails', 'glove', 'cheer', 'roar', 'groan', 'catch', 'drop', 'appeal', 'ui'];

export class AudioManager {
  enabled = true;
  volume = 0.8;
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private buffers = new Map<string, AudioBuffer>();
  private noise: AudioBuffer | null = null;
  private ambience: { gain: GainNode } | null = null;
  private crowdLevel = 0.22;

  /** call from a user gesture */
  unlock() {
    try {
      if (!this.ctx) {
        const AC = (window as any).AudioContext || (window as any).webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        this.master = this.ctx!.createGain();
        this.master.gain.value = this.enabled ? this.volume : 0;
        this.master.connect(this.ctx!.destination);
        this.noise = this.makeNoise(2.5);
        this.loadFiles();
      }
      if (this.ctx!.state === 'suspended') this.ctx!.resume();
      this.startAmbience();
    } catch {
      /* audio is optional */
    }
  }

  setVolume(v: number, enabled = this.enabled) {
    this.volume = v;
    this.enabled = enabled;
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(enabled ? v : 0, this.ctx.currentTime, 0.05);
  }

  suspend(on: boolean) {
    try {
      if (!this.ctx) return;
      if (on) this.ctx.suspend();
      else this.ctx.resume();
    } catch {
      /* ignore */
    }
  }

  private async loadFiles() {
    const base = (import.meta as any).env?.BASE_URL ?? './';
    for (const name of FILES) {
      try {
        const res = await fetch(`${base}audio/${name}.mp3`);
        const type = res.headers.get('content-type') || '';
        if (!res.ok || type.includes('text/html')) continue;
        const buf = await this.ctx!.decodeAudioData(await res.arrayBuffer());
        this.buffers.set(name, buf);
      } catch {
        /* no file supplied - the synthesised fallback is used */
      }
    }
  }

  private makeNoise(seconds: number): AudioBuffer {
    const ctx = this.ctx!;
    const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  private startAmbience() {
    if (this.ambience || !this.ctx || !this.master || !this.noise) return;
    const ctx = this.ctx;
    const gain = ctx.createGain();
    gain.gain.value = this.crowdLevel;
    gain.connect(this.master);
    const file = this.buffers.get('ambience');
    if (file) {
      const src = ctx.createBufferSource();
      src.buffer = file;
      src.loop = true;
      src.connect(gain);
      src.start();
    } else {
      // crowd murmur: two bands of slowly breathing filtered noise
      for (const [freq, q, vol, rate] of [[420, 0.6, 0.5, 0.13], [1100, 0.8, 0.22, 0.21]] as const) {
        const src = ctx.createBufferSource();
        src.buffer = this.noise;
        src.loop = true;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = freq;
        bp.Q.value = q;
        const g = ctx.createGain();
        g.gain.value = vol;
        const lfo = ctx.createOscillator();
        lfo.frequency.value = rate;
        const lg = ctx.createGain();
        lg.gain.value = vol * 0.35;
        lfo.connect(lg).connect(g.gain);
        lfo.start();
        src.connect(bp).connect(g).connect(gain);
        src.start(0, Math.random() * 2);
      }
    }
    this.ambience = { gain };
  }

  /** swell the bed of crowd noise (anticipation as the bowler runs in, etc.) */
  setCrowdLevel(level: number) {
    this.crowdLevel = level;
    if (this.ambience && this.ctx) this.ambience.gain.gain.setTargetAtTime(level, this.ctx.currentTime, 0.4);
  }

  /** @param pan -1..1 stereo position  @param gain 0..1 */
  play(name: SoundName, gain = 1, pan = 0, rate = 1) {
    try {
      const ctx = this.ctx;
      if (!ctx || !this.master || !this.enabled || ctx.state !== 'running') return;
      const out = ctx.createGain();
      out.gain.value = gain;
      let node: AudioNode = out;
      if (ctx.createStereoPanner && pan !== 0) {
        const p = ctx.createStereoPanner();
        p.pan.value = Math.max(-1, Math.min(1, pan));
        out.connect(p);
        node = p;
      }
      node.connect(this.master);
      const file = this.buffers.get(name);
      if (file) {
        const src = ctx.createBufferSource();
        src.buffer = file;
        src.playbackRate.value = rate;
        src.connect(out);
        src.start();
        return;
      }
      this.synth(name, out, rate);
    } catch {
      /* never let audio break the game */
    }
  }

  // ---- synthesised fallbacks -------------------------------------------------

  private burst(out: AudioNode, t0: number, dur: number, type: BiquadFilterType, freq: number, q: number, vol: number, attack = 0.001) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f).connect(g).connect(out);
    src.start(t0, Math.random() * 1.5, dur + 0.05);
  }

  private tone(out: AudioNode, t0: number, dur: number, f0: number, f1: number, vol: number, type: OscillatorType = 'sine') {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t0);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(out);
    o.start(t0);
    o.stop(t0 + dur + 0.02);
  }

  private swell(out: AudioNode, t0: number, rise: number, hold: number, fall: number, freq: number, vol: number) {
    const ctx = this.ctx!;
    for (const [f, q, v] of [[freq, 0.5, vol], [freq * 2.6, 0.7, vol * 0.55], [freq * 5.5, 0.9, vol * 0.2]] as const) {
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = f;
      bp.Q.value = q;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(v, t0 + rise);
      g.gain.setValueAtTime(v, t0 + rise + hold);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + rise + hold + fall);
      src.connect(bp).connect(g).connect(out);
      src.start(t0, Math.random() * 2);
      src.stop(t0 + rise + hold + fall + 0.1);
    }
  }

  private synth(name: SoundName, out: AudioNode, rate: number) {
    const t = this.ctx!.currentTime + 0.001;
    switch (name) {
      case 'bat_middle': // crisp, deep willow crack
        this.burst(out, t, 0.05, 'bandpass', 2400, 1.2, 1.4);
        this.burst(out, t, 0.11, 'bandpass', 820, 2.5, 1.2);
        this.tone(out, t, 0.14, 260, 95, 1.0, 'triangle');
        this.tone(out, t, 0.05, 1300, 500, 0.35, 'square');
        break;
      case 'bat_good':
        this.burst(out, t, 0.045, 'bandpass', 1900, 1.4, 1.0);
        this.burst(out, t, 0.09, 'bandpass', 700, 2.2, 0.8);
        this.tone(out, t, 0.1, 220, 110, 0.6, 'triangle');
        break;
      case 'bat_weak': // dull thunk
        this.burst(out, t, 0.06, 'lowpass', 900, 0.8, 0.7);
        this.tone(out, t, 0.08, 170, 90, 0.45, 'triangle');
        break;
      case 'edge': // thin tick
        this.burst(out, t, 0.018, 'highpass', 4200, 0.7, 0.9, 0.0005);
        this.tone(out, t, 0.02, 3400, 2600, 0.16, 'square');
        break;
      case 'bounce':
        this.burst(out, t, 0.05, 'lowpass', 520, 0.9, 0.7);
        this.tone(out, t, 0.07, 150, 70, 0.5);
        break;
      case 'pad':
        this.burst(out, t, 0.07, 'lowpass', 380, 0.8, 0.8);
        break;
      case 'stumps': // rattle of timber
        for (let i = 0; i < 5; i++) {
          const tt = t + i * 0.028 + Math.random() * 0.01;
          this.tone(out, tt, 0.09, 620 + Math.random() * 700, 420, 0.5, 'triangle');
          this.burst(out, tt, 0.03, 'bandpass', 1800 + Math.random() * 900, 3, 0.7);
        }
        break;
      case 'bails':
        for (let i = 0; i < 3; i++) this.tone(out, t + 0.12 + i * 0.09, 0.04, 2100 + i * 300, 1500, 0.2, 'triangle');
        break;
      case 'glove':
        this.burst(out, t, 0.07, 'lowpass', 700, 0.7, 0.9);
        this.tone(out, t, 0.06, 130, 80, 0.3);
        break;
      case 'footstep':
        this.burst(out, t, 0.05, 'lowpass', 300, 0.7, 0.5);
        break;
      case 'cheer':
        this.swell(out, t, 0.25, 0.9, 1.6, 650, 0.5);
        break;
      case 'roar':
        this.swell(out, t, 0.18, 1.8, 2.4, 560, 0.85);
        this.swell(out, t + 0.1, 0.4, 1.2, 2.0, 900, 0.4);
        break;
      case 'catch':
        this.swell(out, t, 0.12, 1.0, 1.8, 700, 0.7);
        break;
      case 'groan': {
        // "ooooh": falling pitch
        this.swell(out, t, 0.12, 0.25, 1.1, 300, 0.6);
        this.tone(out, t, 0.9, 240, 150, 0.08, 'sawtooth');
        break;
      }
      case 'drop':
        this.swell(out, t, 0.08, 0.2, 1.3, 330, 0.65);
        this.tone(out, t, 1.0, 300, 160, 0.07, 'sawtooth');
        break;
      case 'appeal': {
        // a shouted appeal: two voices sliding up, over a burst from the close fielders
        this.tone(out, t, 0.55, 300 * rate, 620 * rate, 0.22, 'sawtooth');
        this.tone(out, t + 0.04, 0.5, 240 * rate, 540 * rate, 0.16, 'sawtooth');
        this.burst(out, t, 0.6, 'bandpass', 1300, 1.2, 0.5, 0.05);
        break;
      }
      case 'ui':
        this.tone(out, t, 0.06, 880, 1320, 0.12, 'triangle');
        break;
      default:
        break;
    }
  }
}
