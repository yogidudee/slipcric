import { EquirectangularReflectionMapping, Texture, Vector3 } from 'three';
import { canvasTexture, makeCanvas, prand } from '../core/TextureUtils';

/** late-afternoon sun: low, warm, behind the batsman's right shoulder so the bowler is front-lit */
// matches the sun in public/textures/sky_1k.hdr (48 degrees up)
export const SUN_DIR = new Vector3(0.553, 0.743, 0.376).normalize();

/** Painted equirectangular sky: blue zenith, warm horizon, sun glow and soft evening cloud. */
export function createSkyTexture(): Texture {
  const W = 2048;
  const H = 1024;
  const [c, g] = makeCanvas(W, H);
  const grd = g.createLinearGradient(0, 0, 0, H);
  grd.addColorStop(0.0, '#2f5fa8');
  grd.addColorStop(0.28, '#5f8fcb');
  grd.addColorStop(0.42, '#a9c3df');
  grd.addColorStop(0.485, '#f0d9b8');
  grd.addColorStop(0.5, '#f4cfa0');
  grd.addColorStop(0.52, '#c9b79a');
  grd.addColorStop(1, '#6d6a5c');
  g.fillStyle = grd;
  g.fillRect(0, 0, W, H);

  // sun position in equirect space (matches three's direction -> uv mapping)
  const u = Math.atan2(SUN_DIR.z, SUN_DIR.x) / (Math.PI * 2) + 0.5;
  const v = 0.5 - Math.asin(SUN_DIR.y) / Math.PI;
  for (const dx of [-W, 0, W]) {
    const sx = u * W + dx;
    const sy = v * H;
    const glow = g.createRadialGradient(sx, sy, 0, sx, sy, 520);
    glow.addColorStop(0, 'rgba(255,244,214,1)');
    glow.addColorStop(0.03, 'rgba(255,236,190,0.95)');
    glow.addColorStop(0.12, 'rgba(255,214,150,0.4)');
    glow.addColorStop(0.5, 'rgba(255,200,140,0.1)');
    glow.addColorStop(1, 'rgba(255,200,140,0)');
    g.fillStyle = glow;
    g.fillRect(sx - 520, sy - 520, 1040, 1040);
  }

  // high streaky cloud, lit warm from below
  const rnd = prand(21);
  for (let i = 0; i < 70; i++) {
    const cx = rnd() * W;
    const cy = H * (0.2 + rnd() * 0.25);
    const rw = 90 + rnd() * 260;
    const rh = 8 + rnd() * 22;
    for (let k = 0; k < 6; k++) {
      const ox = cx + (rnd() - 0.5) * rw;
      const oy = cy + (rnd() - 0.5) * rh;
      const r = rw * (0.25 + rnd() * 0.35);
      const cg = g.createRadialGradient(ox, oy, 0, ox, oy, r);
      const warm = cy / H > 0.36;
      cg.addColorStop(0, warm ? 'rgba(255,232,205,0.16)' : 'rgba(255,255,255,0.13)');
      cg.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = cg;
      g.save();
      g.translate(ox, oy);
      g.scale(1, rh / rw + 0.08);
      g.fillRect(-r, -r, r * 2, r * 2);
      g.restore();
    }
  }
  const t = canvasTexture(c, false, 1);
  t.mapping = EquirectangularReflectionMapping;
  return t;
}
