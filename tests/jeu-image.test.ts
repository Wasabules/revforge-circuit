// Les réglages de l'image et la cadence, sans écran : préréglages, réglages gardés, limite d'images, échelle qui tient la cadence.
import { expect, test } from 'vitest';
import { ANTIALIAS, PRESET, PRESETS, graphicsOf, modestGpu, presetOf, samplesOf, sanitized } from '../src/game/render/graphics.ts';
import { DynamicScale, RateLimit } from '../src/game/render/pacer.ts';

test('chaque préréglage se reconnaît, et un réglage changé n’est plus un préréglage', () => {
  for (const p of PRESETS) {
    const g = graphicsOf(p);
    expect(presetOf(g, PRESET[p].scenery)).toBe(p);
    expect(presetOf({ ...g, fps: 30, counter: true }, PRESET[p].scenery)).toBe(p);
    expect(presetOf({ ...g, aa: 'msaa8' }, PRESET[p].scenery)).toBe(null);
  }
  expect(presetOf(graphicsOf('low'), 'high')).toBe(null);
});

test('des réglages gardés abîmés reviennent à ce qui existe', () => {
  const base = graphicsOf('medium');
  expect(sanitized(null, base)).toEqual(base);
  expect(sanitized({ aa: 'magie', scale: 7, sharpness: 4, shadows: 3, anisotropy: 5, fps: 12, car: '', dynamic: 'oui', counter: 1 }, base)).toEqual(base);
  expect(sanitized({ aa: 'smaa', scale: 1.5, sharpness: 0, fps: 30, dynamic: false, counter: true }, base)).toEqual({ ...base, aa: 'smaa', scale: 1.5, sharpness: 0, fps: 30, dynamic: false, counter: true });
  expect(ANTIALIAS.map(samplesOf)).toEqual([0, 0, 0, 2, 4, 8, 0, 0]);
});

test('une puce intégrée part du préréglage bas', () => {
  for (const n of ['Intel(R) HD Graphics 400, or similar', 'Mesa Intel(R) UHD Graphics 630 (CFL GT2)', 'Mali-G78', 'llvmpipe (LLVM 19.1.1, 256 bits)']) expect(modestGpu(n), n).toBe(true);
  for (const n of ['NVIDIA GeForce GTX 1660 Ti/PCIe/SSE2', 'GeForce GTX 980, or similar', 'Radeon R9 200 Series, or similar', 'Intel(R) Arc(TM) A770 Graphics', '']) expect(modestGpu(n), n).toBe(false);
});

test('la limite d’images : une image sur deux à 60 Hz pour 30, toutes sans limite, et sans dériver', () => {
  const count = (fps: number, hz: number, seconds: number): { n: number; gaps: number[] } => {
    const r = new RateLimit(), gaps: number[] = [];
    let n = 0, last = NaN;
    for (let k = 0; k < hz * seconds; k++) {
      // L'horloge de l'écran tremble d'un demi-millième.
      const now = 5000 + (1000 * k) / hz + 0.5 * Math.sin(k * 1.7);
      if (!r.due(now, fps)) continue;
      n++;
      if (Number.isFinite(last)) gaps.push(now - last);
      last = now;
    }
    return { n, gaps };
  };
  expect(count(0, 60, 2).n).toBe(120);
  const half = count(30, 60, 4);
  expect(half.n).toBeGreaterThanOrEqual(119);
  expect(half.n).toBeLessThanOrEqual(121);
  expect(Math.max(...half.gaps)).toBeLessThan(35);
  expect(Math.min(...half.gaps)).toBeGreaterThan(31);
  const fast = count(60, 144, 4);
  expect(fast.n / 4).toBeGreaterThan(55);
  expect(fast.n / 4).toBeLessThan(75);
});

/** Une carte qui met `fixed` ms plus `pixels` ms par image pleine ; l'écran bat à 60 Hz. Rend les changements, et la part d'images en retard. */
function drive(d: DynamicScale, fixed: number, pixels: number, frames: number, budget = 1000 / 60, floor = 0.5): { shares: number[]; late: number } {
  const shares: number[] = [];
  let late = 0;
  for (let k = 0; k < frames; k++) {
    const gpu = fixed + pixels * d.share ** 2;
    const interval = Math.ceil(Math.max(gpu, 0.5) / (1000 / 60) - 0.02) * (1000 / 60);
    if (interval > 1.1 * budget) late++;
    if (d.frame(interval, gpu, budget, floor)) shares.push(d.share);
  }
  return { shares, late: late / frames };
}

test('l’échelle baisse jusqu’à tenir la cadence, sans battre, et remonte quand la charge retombe', () => {
  const d = new DynamicScale();
  const first = drive(d, 5, 22, 240);
  // En moins de quatre secondes ; et pas plus bas qu'il ne faut (0,73 tient juste).
  expect(Math.min(...first.shares)).toBeLessThan(0.73);
  expect(Math.min(...first.shares)).toBeGreaterThan(0.62);
  // Tenue deux minutes : les essais de remontée se font rares, et peu d'images sont en retard.
  const later = drive(d, 5, 22, 60 * 120);
  expect(later.late).toBeLessThan(0.08);
  expect(later.shares.length).toBeLessThan(40);
  drive(d, 3, 6, 60 * 120);
  expect(d.share).toBe(1);
});

test('l’échelle ne descend pas sous son plancher, et ne baisse pas quand ce n’est pas la carte qui traîne', () => {
  const slow = new DynamicScale();
  drive(slow, 30, 40, 2000);
  expect(slow.share).toBe(0.5);
  const busy = new DynamicScale();
  for (let k = 0; k < 900; k++) busy.frame(33.3, 6, 1000 / 60, 0.5);
  expect(busy.share).toBe(1);
});

test('la cadence voulue à 30 laisse l’échelle où 60 la baisserait', () => {
  const d = new DynamicScale();
  drive(d, 5, 22, 900, 1000 / 30);
  expect(d.share).toBe(1);
});
