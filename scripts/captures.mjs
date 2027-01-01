// Les captures du showroom, sans écran ni son : node scripts/captures.mjs dossier [voiture…]
// Le serveur (npm run dev, ou npm run preview) doit tourner sur le port 4195 ; REVFORGE_CIRCUIT_URL en choisit un autre.
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';

const out = process.argv[2] ?? 'captures';
const only = process.argv.slice(3);
const url = process.env.REVFORGE_CIRCUIT_URL ?? 'http://127.0.0.1:4195/';
const W = Number(process.env.W ?? 1920), H = Number(process.env.H ?? 1080);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ headless: true, args: ['--use-angle=gl', '--ignore-gpu-blocklist', '--mute-audio'] });
const page = await browser.newPage({ viewport: { width: W, height: H } });
page.on('pageerror', (e) => console.error('page :', e.message));
page.on('console', (m) => m.type() === 'error' && console.error('console :', m.text()));
await page.goto(`${url}?shot=1&bare=1&ratio=1&lang=fr`);
await page.waitForFunction(() => globalThis.showroom?.ready, null, { timeout: 120000 });
const cars = only.length ? only : ['city', 'compact', 'coupe', 'supercar', 'van', 'retro', 'sedan'];
const shot = async (name) => {
  await page.evaluate(() => globalThis.showroom.step(0.05));
  await page.locator('#stage').screenshot({ path: `${out}/${name}.png` });
};
for (const car of cars) {
  await page.evaluate((c) => globalThis.showroom.setCar(c, 0), car);
  await page.waitForFunction((c) => globalThis.showroom.ready && globalThis.showroom.car === c, car, { timeout: 120000 });
  for (const [view, name] of [['threeQuarter', '1-trois-quarts-avant'], ['rear', '2-trois-quarts-arriere'], ['side', '3-profil'], ['top', '4-dessus'], ['wheel', '5-roue']]) {
    await page.evaluate((v) => globalThis.showroom.view(v), view);
    await shot(`${car}-${name}`);
  }
  await page.evaluate(() => { const s = globalThis.showroom; s.hand.steer = 0.45; s.shell('ghost'); s.view('frontAxle'); });
  await shot(`${car}-6-train-avant`);
  await page.evaluate(() => { const s = globalThis.showroom; s.hand.steer = 0; s.view('rearAxle'); });
  await shot(`${car}-7-train-arriere`);
  await page.evaluate(() => { const s = globalThis.showroom; s.shell('ghost'); s.view('threeQuarter'); });
  await shot(`${car}-8-transparente`);
  await page.evaluate(() => { const s = globalThis.showroom; s.shell('exploded'); const p = s.model().physics; s.camera(38, 12, 11.6 * p.length / 4.4 + 0.6, [0, 0, 1.1 * (0.6 + 0.4 * p.height) + 0.1], 28); });
  await shot(`${car}-9-eclate`);
  await page.evaluate(() => globalThis.showroom.shell('solid'));
}
await browser.close();
