// Le tunnel de l'accueil : la voiture qu'on y voit s'entend, accélère quand on le lui demande, et laisse sa place à une autre.
import { expect, test, type Page } from '@playwright/test';
import { openGame } from './aide.ts';

interface Global { game: { home: { settled: boolean; parade: { time: number; here: object | null; gas: { v: number; lift: number }; blast: { light: number }; actors: { x: number; leaving: boolean; flames: { group: { visible: boolean } }[] }[] } }; sound: { state: string; rms: number } } }
const read = <T>(page: Page, f: (g: Global['game']) => T): Promise<T> => page.evaluate(`(${f.toString()})(globalThis.game)`) as Promise<T>;

// Sans carte graphique, une image peut prendre une seconde, et la scène n'avance jamais de plus d'un quart de seconde par image : ses délais se comptent
// à son horloge, pas à celle du mur. Quatre fois moins de points la font aller plus vite, sans rien changer à la page.
test.use({ deviceScaleFactor: 0.5 });
const scene = (page: Page): Promise<number> => read(page, (g) => g.home.parade.time);
/** Attend que `ok` soit vrai de ce que `f` lit, en `seconds` secondes de la scène au plus. */
async function within<T>(page: Page, seconds: number, f: (g: Global['game']) => T, ok: (v: T) => boolean): Promise<void> {
  const end = (await scene(page)) + seconds;
  for (let late = false; ; late = (await scene(page)) > end) {
    const v = await read(page, f);
    if (ok(v)) return;
    expect(late, `${f.toString()} vaut ${JSON.stringify(v)} après ${seconds} s de scène`).toBe(false);
    await page.waitForTimeout(100);
  }
}
/** Le dessin de la voiture se prépare (au temps du mur), puis elle arrive à sa place (à celui de la scène). */
const settled = async (page: Page): Promise<void> => {
  await expect.poll(() => read(page, (g) => g.home.parade.here !== null), { timeout: 90_000 }).toBe(true);
  await within(page, 20, (g) => g.home.settled, (v) => v);
};
/** Le plus fort niveau d'une seconde. */
const loudest = async (page: Page): Promise<number> => {
  let most = 0;
  for (let k = 0; k < 10; k++) {
    most = Math.max(most, await read(page, (g) => g.sound.rms));
    await page.waitForTimeout(100);
  }
  return most;
};

test('le moteur du tunnel s\'entend, se coupe, rugit au bouton et au clavier ; une moto lève la roue', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    // « juggler » est l'outil qui pilote Firefox : une page quittée pendant qu'un worker se charge l'y fait protester, pas le jeu.
    if (m.type() === 'error' && !m.text().includes('chrome://juggler/')) errors.push(m.text());
  });
  await openGame(page, 'jeu.html?secours&map=secours&quality=low');
  await expect(page.locator('.dock .go')).toBeVisible({ timeout: 90_000 });
  // Le premier geste ouvre le son ; le silence d'avant, c'est ouverture.spec.ts qui l'essaie.
  await page.locator('.to-cars').click();
  await expect.poll(() => read(page, (g) => g.sound.state), { timeout: 30_000 }).toBe('on');
  await expect.poll(() => read(page, (g) => g.sound.rms), { timeout: 30_000 }).toBeGreaterThan(0.002);

  await page.locator('[data-family="two_wheels"]').click();
  await page.locator('[data-car="bike_four"]').click();
  await page.waitForTimeout(500);
  await settled(page);
  // Tenu, puis lâché : elle part, sa roue se lève, et elle revient à l'allure de la route.
  const gas = page.locator('.gas'), box = (await gas.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await within(page, 10, (g) => g.home.parade.gas.lift, (v) => v > 0.2);
  await page.mouse.up();
  await expect(gas).toHaveAttribute('data-on', 'false');
  await within(page, 20, (g) => g.home.parade.gas.lift + g.home.parade.gas.v, (v) => v < 0.5);
  await page.keyboard.press('ArrowUp');
  await within(page, 8, (g) => g.home.parade.gas.v, (v) => v > 1);

  expect(await loudest(page)).toBeGreaterThan(0.005);
  await page.keyboard.press('Escape');
  await page.locator('.speaker').click();
  await expect(page.locator('.speaker')).toHaveAttribute('data-on', 'false');
  // L'écho finit de s'éteindre.
  await expect.poll(() => read(page, (g) => g.sound.rms), { timeout: 15_000 }).toBeLessThan(1e-4);
  await page.keyboard.press('KeyN');
  await expect.poll(() => read(page, (g) => g.sound.rms), { timeout: 15_000 }).toBeGreaterThan(0.002);
  expect(errors).toEqual([]);
});

test('changer de voiture en plein coup de gaz : l’ancienne file devant, la nouvelle ne la traverse pas', async ({ page }) => {
  await openGame(page, 'jeu.html?secours&map=secours&quality=low');
  await expect(page.locator('.dock .go')).toBeVisible({ timeout: 90_000 });
  await page.locator('.to-cars').click();
  await page.locator('[data-car="hot_hatch_na"]').click();
  await page.waitForTimeout(500);
  await settled(page);
  await page.keyboard.down('ArrowUp');
  await within(page, 15, (g) => g.home.parade.gas.v, (v) => v > 8);
  // Relevé à chaque image, dans la page : d'ici, une machine chargée n'en verrait que quelques-unes.
  await page.evaluate(`(() => {
    const seen = globalThis.seen = { back: 0, gap: Infinity, both: 0 };
    let top = -Infinity;
    const look = () => {
      const cars = globalThis.game.home.parade.actors, gone = cars.find((c) => c.leaving), next = cars.find((c) => !c.leaving);
      if (gone) {
        seen.back = Math.max(seen.back, top - gone.x);
        top = Math.max(top, gone.x);
        if (next) {
          seen.both++;
          seen.gap = Math.min(seen.gap, gone.x - next.x);
        }
      }
      requestAnimationFrame(look);
    };
    look();
  })()`);
  await page.locator('[data-car="hot_hatch_turbo"]').click();
  await page.keyboard.up('ArrowUp');
  await within(page, 10, (g) => g.home.parade.actors.some((a) => a.leaving), (v) => v);
  await settled(page);
  const seen: { back: number; gap: number; both: number } = await page.evaluate('globalThis.seen');
  // Elle reculait, et croisait celle qui arrive.
  expect(seen.both).toBeGreaterThan(2);
  expect(seen.back).toBeLessThan(0.5);
  expect(seen.gap).toBeGreaterThan(8);
});

test('les gaz lâchés, un échappement libre pétarade : une flamme à ses sorties, et sa lumière dans le tunnel', async ({ page }) => {
  await openGame(page, 'jeu.html?secours&map=secours&quality=low');
  await expect(page.locator('.dock .go')).toBeVisible({ timeout: 90_000 });
  await page.locator('.to-cars').click();
  await page.locator('[data-car="v10_open"]').click();
  await page.waitForTimeout(500);
  await settled(page);
  await expect.poll(() => read(page, (g) => g.sound.state), { timeout: 30_000 }).toBe('on');
  // Ce qu'on a vu de plus fort, relevé à chaque image : une flamme ne dure qu'un dixième de seconde.
  await page.evaluate(`(() => {
    const seen = globalThis.seen = { light: 0, flame: false, last: globalThis.game.home.parade.time };
    const look = () => {
      const p = globalThis.game.home.parade;
      seen.light = Math.max(seen.light, p.blast.light);
      const lit = p.actors.some((a) => a.flames.some((f) => f.group.visible));
      seen.flame ||= lit;
      if (lit || p.blast.light > 0) seen.last = p.time;
      requestAnimationFrame(look);
    };
    look();
  })()`);
  const seen = (): Promise<{ light: number; flame: boolean }> => page.evaluate('({ light: globalThis.seen.light, flame: globalThis.seen.flame })');
  // En arrivant elle a levé le pied, et pétaradé : on attend qu'elle se taise.
  await expect.poll(() => page.evaluate('globalThis.game.home.parade.time - globalThis.seen.last'), { timeout: 90_000 }).toBeGreaterThan(2);
  await page.evaluate('Object.assign(globalThis.seen, { light: 0, flame: false })');
  await page.keyboard.down('ArrowUp');
  await within(page, 15, (g) => g.home.parade.gas.v, (v) => v > 8);
  expect(await seen(), 'gaz ouverts, elle ne pétarade pas').toEqual({ light: 0, flame: false });
  await page.keyboard.up('ArrowUp');
  await expect.poll(async () => (await seen()).flame, { timeout: 60_000 }).toBe(true);
  // La flamme naît avec la détonation, sa lumière à l'image d'après.
  await expect.poll(async () => (await seen()).light, { timeout: 60_000 }).toBeGreaterThan(0.1);
  // Et elle s'éteint.
  await within(page, 10, (g) => g.home.parade.blast.light, (v) => v === 0);
});
