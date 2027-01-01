// Le tunnel de l'accueil : la voiture qu'on y voit s'entend, accélère quand on le lui demande, et laisse sa place à une autre.
import { expect, test, type Page } from '@playwright/test';

interface Global { game: { home: { settled: boolean; parade: { gas: { v: number; lift: number }; blast: { light: number }; actors: { x: number; leaving: boolean; flames: { group: { visible: boolean } }[] }[] } }; sound: { state: string; rms: number } } }
const read = <T>(page: Page, f: (g: Global['game']) => T): Promise<T> => page.evaluate(`(${f.toString()})(globalThis.game)`) as Promise<T>;
const settled = (page: Page): Promise<void> => expect.poll(() => read(page, (g) => g.home.settled), { timeout: 60_000 }).toBe(true);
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
  await page.goto('jeu.html?quality=low');
  await expect(page.locator('.dock .go')).toBeVisible({ timeout: 90_000 });
  expect(await read(page, (g) => g.sound.rms)).toBe(0);
  // Le premier geste ouvre le son.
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
  await expect.poll(() => read(page, (g) => g.home.parade.gas.lift), { timeout: 15_000 }).toBeGreaterThan(0.2);
  await page.mouse.up();
  await expect(gas).toHaveAttribute('data-on', 'false');
  await expect.poll(() => read(page, (g) => g.home.parade.gas.lift + g.home.parade.gas.v), { timeout: 30_000 }).toBeLessThan(0.5);
  await page.keyboard.press('ArrowUp');
  await expect.poll(() => read(page, (g) => g.home.parade.gas.v), { timeout: 10_000 }).toBeGreaterThan(1);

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
  await page.goto('jeu.html?quality=low');
  await expect(page.locator('.dock .go')).toBeVisible({ timeout: 90_000 });
  await page.locator('.to-cars').click();
  await page.locator('[data-car="hot_hatch_na"]').click();
  await page.waitForTimeout(500);
  await settled(page);
  await page.keyboard.down('ArrowUp');
  await expect.poll(() => read(page, (g) => g.home.parade.gas.v), { timeout: 20_000 }).toBeGreaterThan(8);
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
  await expect.poll(() => read(page, (g) => g.home.parade.actors.some((a) => a.leaving)), { timeout: 15_000 }).toBe(true);
  await settled(page);
  const seen: { back: number; gap: number; both: number } = await page.evaluate('globalThis.seen');
  // Elle reculait, et croisait celle qui arrive.
  expect(seen.both).toBeGreaterThan(2);
  expect(seen.back).toBeLessThan(0.5);
  expect(seen.gap).toBeGreaterThan(8);
});

test('les gaz lâchés, un échappement libre pétarade : une flamme à ses sorties, et sa lumière dans le tunnel', async ({ page }) => {
  await page.goto('jeu.html?quality=low');
  await expect(page.locator('.dock .go')).toBeVisible({ timeout: 90_000 });
  await page.locator('.to-cars').click();
  await page.locator('[data-car="v10_open"]').click();
  await page.waitForTimeout(500);
  await settled(page);
  await expect.poll(() => read(page, (g) => g.sound.state), { timeout: 30_000 }).toBe('on');
  // Ce qu'on a vu de plus fort, relevé à chaque image : une flamme ne dure qu'un dixième de seconde.
  await page.evaluate(`(() => {
    const seen = globalThis.seen = { light: 0, flame: false, last: performance.now() };
    const look = () => {
      const p = globalThis.game.home.parade;
      seen.light = Math.max(seen.light, p.blast.light);
      const lit = p.actors.some((a) => a.flames.some((f) => f.group.visible));
      seen.flame ||= lit;
      if (lit || p.blast.light > 0) seen.last = performance.now();
      requestAnimationFrame(look);
    };
    look();
  })()`);
  const seen = (): Promise<{ light: number; flame: boolean }> => page.evaluate('({ light: globalThis.seen.light, flame: globalThis.seen.flame })');
  // En arrivant elle a levé le pied, et pétaradé : on attend qu'elle se taise.
  await expect.poll(() => page.evaluate('performance.now() - globalThis.seen.last'), { timeout: 20_000 }).toBeGreaterThan(2000);
  await page.evaluate('Object.assign(globalThis.seen, { light: 0, flame: false })');
  await page.keyboard.down('ArrowUp');
  await expect.poll(() => read(page, (g) => g.home.parade.gas.v), { timeout: 20_000 }).toBeGreaterThan(8);
  expect(await seen(), 'gaz ouverts, elle ne pétarade pas').toEqual({ light: 0, flame: false });
  await page.keyboard.up('ArrowUp');
  await expect.poll(async () => (await seen()).flame, { timeout: 15_000 }).toBe(true);
  expect((await seen()).light).toBeGreaterThan(0.1);
  // Et elle s'éteint.
  await expect.poll(() => read(page, (g) => g.home.parade.blast.light), { timeout: 15_000 }).toBe(0);
});
