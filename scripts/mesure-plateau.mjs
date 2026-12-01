// Mesure le plateau : node scripts/mesure-plateau.mjs [voitures] ; le temps d'une image finie (la carte graphique attendue), appels de dessin
// et triangles, ombres comprises, en 1920 × 1080, sans écran ni son.
import { chromium } from 'playwright';

const n = process.argv[2] ?? '8';
const url = process.env.REVFORGE_CIRCUIT_URL ?? 'http://127.0.0.1:4190/';
const browser = await chromium.launch({ headless: true, args: ['--use-angle=gl', '--ignore-gpu-blocklist', '--mute-audio', '--disable-frame-rate-limit', '--disable-gpu-vsync'] });
for (const vue of ['poursuite', 'tribune']) {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  await page.goto(`${url}plateau.html?voitures=${n}&vue=${vue}&shot=1&sync=1`);
  await page.waitForFunction(() => globalThis.plateau?.frames.length > 60, null, { timeout: 180000 });
  await page.waitForTimeout(6000);
  const r = await page.evaluate(() => {
    const p = globalThis.plateau;
    const f = p.full.slice(-240).sort((a, b) => a - b);
    const gl = document.createElement('canvas').getContext('webgl2');
    const e = gl.getExtension('WEBGL_debug_renderer_info');
    return { gpu: gl.getParameter(e.UNMASKED_RENDERER_WEBGL), median: f[f.length >> 1], p95: f[Math.floor(f.length * 0.95)], calls: p.calls, triangles: p.triangles, lods: p.lods.join(' ') };
  });
  console.log(`${vue} : ${(1000 / r.median).toFixed(0)} images/s (image finie : médiane ${r.median.toFixed(1)} ms, 95 % ${r.p95.toFixed(1)} ms, ombres et calcul compris), ${r.calls} appels, ${(r.triangles / 1000).toFixed(0)} k triangles, niveaux ${r.lods} — ${r.gpu}`);
  if (process.env.SHOT) await page.locator('#stage').screenshot({ path: `${process.env.SHOT}-${vue}.png` });
  await page.close();
}
await browser.close();
