import type { WebGLRenderer } from 'three';

export type Quality = 'low' | 'medium' | 'high';

export interface QualityLevel {
  /** cap on device pixels per CSS pixel */
  maxPixelRatio: number;
  /** shadow-map size of the sun (0 = no shadow maps, blob shadows only) */
  shadow: number;
  /** instanced crowd: rows of detailed people, rows of simple people, tiers filled (null = painted crowd) */
  crowd: { rows0: number; rows1: number; tiers: number } | null;
  antialias: boolean;
}

export const QUALITY: Record<Quality, QualityLevel> = {
  low: { maxPixelRatio: 1.25, shadow: 0, crowd: null, antialias: false },
  medium: { maxPixelRatio: 1.75, shadow: 1024, crowd: { rows0: 1, rows1: 2, tiers: 1 }, antialias: true },
  high: { maxPixelRatio: 2.5, shadow: 2048, crowd: { rows0: 2, rows1: 4, tiers: 3 }, antialias: true },
};

/**
 * Measures real frame time and adapts the render resolution to hold the target frame rate
 * (dynamic resolution scaling). Also exposes the numbers the developer panel shows.
 */
export class PerformanceManager {
  fps = 60;
  frameMs = 16.7;
  scale = 1;
  adaptive = true;
  private acc = 0;
  private frames = 0;
  private slow = 0;
  private fast = 0;
  private basePR = 1;

  constructor(private renderer: WebGLRenderer, public quality: Quality) {
    this.applyBase();
  }

  applyBase() {
    this.basePR = Math.min(window.devicePixelRatio || 1, QUALITY[this.quality].maxPixelRatio);
    this.renderer.setPixelRatio(this.basePR * this.scale);
  }

  setQuality(q: Quality) {
    this.quality = q;
    this.scale = 1;
    this.applyBase();
  }

  /** @param dt real frame delta in seconds */
  frame(dt: number) {
    this.acc += dt;
    this.frames++;
    if (this.acc < 0.5) return;
    this.frameMs = (this.acc / this.frames) * 1000;
    this.fps = 1000 / this.frameMs;
    this.acc = 0;
    this.frames = 0;
    if (!this.adaptive || document.hidden) return;
    // drop resolution quickly when slow, creep back up cautiously when there is headroom
    if (this.frameMs > 19.5) {
      this.slow++;
      this.fast = 0;
    } else if (this.frameMs < 17.2) {
      this.fast++;
      this.slow = 0;
    } else this.slow = this.fast = 0;
    let next = this.scale;
    if (this.slow >= 2) {
      next = Math.max(0.55, this.scale * (this.frameMs > 26 ? 0.82 : 0.92));
      this.slow = 0;
    } else if (this.fast >= 8 && this.scale < 1) {
      next = Math.min(1, this.scale * 1.06);
      this.fast = 0;
    }
    if (next !== this.scale) {
      this.scale = next;
      this.renderer.setPixelRatio(this.basePR * this.scale);
    }
  }

  get drawCalls() {
    return this.renderer.info.render.calls;
  }
  get triangles() {
    return this.renderer.info.render.triangles;
  }
}
