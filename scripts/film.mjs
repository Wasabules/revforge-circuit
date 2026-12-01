// Filme le banc, image par image, sans écran ni son : node scripts/film.mjs sortie.mp4 [voiture] [mode] [vue] (ffmpeg requis).
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';

const [out = 'banc.mp4', car = 'supercar', mode = 'bumps', view = 'frontAxle'] = process.argv.slice(2);
const url = process.env.REVFORGE_CIRCUIT_URL ?? 'http://127.0.0.1:4190/';
const dir = mkdtempSync(join(tmpdir(), 'film-'));
process.on('exit', () => rmSync(dir, { recursive: true, force: true }));
const browser = await chromium.launch({ headless: true, args: ['--use-angle=gl', '--ignore-gpu-blocklist', '--mute-audio'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.goto(`${url}?shot=1&bare=1&ratio=1&lang=fr&car=${car}`);
await page.waitForFunction(() => globalThis.showroom?.ready, null, { timeout: 120000 });
await page.evaluate(([m, v]) => {
  const s = globalThis.showroom;
  s.bench(true);
  Object.assign(s.rig, { mode: m, amplitude: m === 'bumps' ? 0.03 : 0.045, frequency: 1.3 });
  s.hand.spin = 9;
  s.shell('ghost');
  s.step(2);
  s.view(v);
}, [mode, view]);
for (let k = 0; k < 180; k++) {
  await page.evaluate((i) => {
    const s = globalThis.showroom;
    s.hand.steer = 0.42 * Math.sin((2 * Math.PI * i) / 180);
    s.step(1 / 30);
  }, k);
  await page.locator('#stage').screenshot({ path: `${dir}/${String(k).padStart(4, '0')}.png` });
}
await browser.close();
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '30', '-i', `${dir}/%04d.png`, '-an', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '19', out]);
console.log(out);
