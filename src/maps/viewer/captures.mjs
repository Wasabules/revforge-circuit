// Les captures des cartes, sans écran ni son : node src/maps/viewer/captures.mjs dossier [carte…]
// Le serveur doit tourner (npx vite --port 4231 --strictPort) ; REVFORGE_CARTES_URL en choisit un autre.
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';

const out = process.argv[2] ?? 'captures';
const only = process.argv.slice(3);
const url = process.env.REVFORGE_CARTES_URL ?? 'http://127.0.0.1:4231/';
/** Par carte : la voiture posée là, et des vues de joueur (abscisse du tracé, réglages de l'œil), ou une place. */
const VIEWS = {
  circuit: ['supercar', ['depart', 3420, {}], ['peupliers', 840, { side: 2 }], ['epingle', 1592, { back: 6.5, up: 1.7 }]],
  col: ['coupe', ['lacet-foret', 960, {}], ['balcon', 2610, { back: 7.5, up: 2.8, side: 1 }], ['alpage', 5200, {}]],
  aerodrome: ['compact', ['seuil', 3900, { up: 2.2 }], ['chicane', 720, { up: 2.4 }], ['tarmac', 2330, { up: 2.6 }]],
  essais: ['coupe', ['anneau', 420, { up: 2.4 }], ['paves', null, { at: [-204, 100, 0], back: 7, up: 2.2 }], ['rampes', null, { at: [-34, -62, 0], back: 9, up: 3.2, side: 2 }]],
  carriere: ['compact', ['banquette', 540, {}], ['descente', 1570, {}], ['fond', null, { at: [-20, -84, 1.9], back: 9, up: 2.4 }]],
  lac: ['coupe', ['depart', 2, { back: 7.5 }], ['miroir', 1835, {}], ['sapins', 900, {}], ['cercle', null, { at: [150, -23, 0], back: 9, up: 2.6 }]],
  corniche: ['coupe', ['pinede', 250, {}], ['balcon', 2240, { side: -1.6 }], ['galerie', 2910, { back: 7, up: 1.8, side: -1.2 }], ['viaduc', 4330, { up: 2.6 }], ['village', 5255, {}], ['fourche', 5790, { up: 2.4 }]],
  foret: ['compact', ['depart', 12, {}], ['gue', 1915, {}], ['sous-bois', 1180, {}]],
  ville: ['coupe', ['boulevard', 60, { back: 7, up: 2.2 }], ['paves', 650, { back: 7, up: 2.2 }], ['verriers', 1560, { back: 7, up: 2 }], ['place', null, { at: [403, 397, -1.55], back: 7, up: 2.8 }], ['tunnel', 1660, { back: 7, up: 2 }], ['quai', 2350, { back: 7, up: 2 }], ['horloge', 1420, { back: 7, up: 2.2 }]],
  bac: ['supercar', ['place', null, { at: [0, 36, 1.5708], back: 9, up: 3 }]],
  record: ['supercar', ['depart', 2, { back: 8, up: 2.2 }], ['milieu', 2480, { back: 8, up: 2.2 }], ['zone', 3880, { back: 9, up: 2.4 }], ['freinage', 4960, { back: 8, up: 2.2 }], ['boucle', 6240, { back: 8, up: 2.6 }], ['retour', 6700, { back: 8, up: 2.2 }]],
  port: ['supercar', ['depart', 20, { back: 8, up: 2.4 }], ['conteneurs', 190, { back: 8, up: 2.4 }], ['tremplin', 555, { back: 9, up: 2.6 }], ['hangar', 1085, { back: 9, up: 2.4 }], ['quai', 1500, { back: 9, up: 2.4 }]],
};
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ headless: true, args: ['--use-angle=gl', '--ignore-gpu-blocklist', '--mute-audio'] });
for (const [map, [car, ...views]] of Object.entries(VIEWS)) {
  if (only.length && !only.includes(map)) continue;
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  page.on('pageerror', (e) => console.error('page :', e.message));
  page.on('console', (m) => m.type() === 'error' && console.error('console :', m.text()));
  await page.goto(`${url}cartes.html?carte=${map}&bare=1&ratio=1&qualite=high&voiture=${car}`);
  await page.waitForFunction(() => globalThis.cartes?.ready, null, { timeout: 180000 });
  // Les voitures garées prennent leur finesse de près un peu après le reste.
  await page.waitForFunction(() => { const g = globalThis.cartes.scene.getObjectByName('garees'); globalThis.cartes.step(1, 1); return !g || g.userData.fine; }, null, { timeout: 60000 });
  const shot = async (name) => {
    await page.evaluate(() => globalThis.cartes.step(4, 3));
    await page.screenshot({ path: `${out}/${map}-${name}.jpg`, quality: 90, type: 'jpeg' });
  };
  await page.evaluate(() => { const c = globalThis.cartes; c.setMode('plane'); c.plane(); });
  await shot('1-avion');
  let k = 2;
  for (const [name, s, o] of views) {
    await page.evaluate(([s, o]) => {
      const c = globalThis.cartes;
      c.setMode('free');
      if (s !== null) c.player(s, o);
      else {
        const [x, y, h] = o.at, z = c.map.ground(x, y, { height: 0, normal: [0, 0, 1], surface: 'grass', grip: 1 }).height;
        c.placeCar(x, y, h);
        c.look([x - Math.cos(h) * o.back, y - Math.sin(h) * o.back + (o.side ?? 0), z + o.up], [x + Math.cos(h) * 14, y + Math.sin(h) * 14, z + 0.6]);
        c.focus([x, y, z]);
      }
    }, [s, o]);
    await shot(`${k++}-${name}`);
  }
  await page.evaluate(() => globalThis.cartes.setMode('surfaces'));
  await page.locator('#plan').screenshot({ path: `${out}/${map}-${k}-revetements.png` });
  console.log(map);
  await page.close();
}
await browser.close();
