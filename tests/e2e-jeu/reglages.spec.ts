// L'écran de réglages : ouvrir, régler, lire la fiche, revenir à l'origine, garder d'une visite à l'autre, et conduire la voiture réglée.
import { expect, test, type Page } from '@playwright/test';
import { enter, openGame, racing } from './aide.ts';

interface Game {
  start(): void;
  session: { physics: { preset: { cylinders: number; layout: string }; rimRadius: number[]; outlets: unknown[] }[] } | null;
  tunings: { changes: Record<string, Record<string, unknown>> };
  report(): { rpm: number; speedKmh: number; engine: string; tuned: boolean; frames: number };
  script(f: (() => object) | null): void;
}
type Global = { game: Game };
const PAGE = 'jeu.html?secours&map=secours&car=compact&opponents=0&nopause=1&quality=low';

function watch(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`page : ${e.message}`));
  page.on('console', (m) => {
    // « juggler » est l'outil qui pilote Firefox : une page quittée pendant qu'un worker se charge l'y fait protester, pas le jeu.
    if (m.type() === 'error' && !m.text().includes('chrome://juggler/')) errors.push(`console : ${m.text()}`);
  });
  return errors;
}

const section = (page: Page, id: string): Promise<void> => page.locator(`.tune-nav [data-page="${id}"]`).click();
const row = (page: Page, key: string) => page.locator(`.row[data-setting="${key}"]`);
const pick = (page: Page, key: string, value: string): Promise<void> => row(page, key).locator(`[data-value="${value}"]`).click();
/** La puissance écrite (ch ou hp), une fois mesurée. */
async function power(page: Page): Promise<number> {
  const dd = page.locator('.tune [data-figure="power"] dd');
  await expect(dd).toHaveText(/\d+ (ch|hp)/, { timeout: 30_000 });
  return Number((await dd.textContent())!.replace(/\D/g, ''));
}
const kept = (page: Page): Promise<Record<string, unknown> | undefined> => page.evaluate(() => (globalThis as unknown as Global).game.tunings.changes.hot_hatch_na);

test('régler la voiture, lire sa fiche, revenir à l’origine, la garder, la conduire', async ({ page }) => {
  const errors = watch(page);
  await openGame(page, `${PAGE}&lang=fr`);
  await expect(page.locator('.sheet .facts')).toContainText(' ch', { timeout: 30_000 });
  const before = await page.locator('.sheet .facts').textContent();
  await page.locator('.tune-open').click();
  await expect(page.locator('.tune')).toBeVisible();
  await expect(page.locator('.dock')).toBeHidden();
  await expect(page.locator('.tune-state')).toHaveText('Telle qu’à l’origine');
  const stock = await power(page);

  // Un turbo : ses réglages apparaissent, la fiche suit.
  await section(page, 'charging');
  await expect(row(page, 'boostBar')).toHaveCount(0);
  await pick(page, 'aspiration', 'turbo');
  await expect(row(page, 'boostBar')).toBeVisible();
  await expect.poll(() => power(page), { timeout: 30_000 }).toBeGreaterThan(stock * 1.3);
  await expect(page.locator('.tune-nav [data-page="charging"] .count')).toHaveText('1');

  // Des jantes, deux sorties, six cylindres à plat : ce qui se voit.
  await section(page, 'car');
  await row(page, 'rimInch').locator('input').fill('20');
  await section(page, 'exhaust');
  await pick(page, 'routing', 'dual');
  await section(page, 'block');
  await pick(page, 'cylinders', '6');
  await pick(page, 'layout', 'boxer');
  await expect(page.locator('.tune-state')).toHaveText('5 modifiés');

  // Le clavier tient sa place quand un réglage se pose.
  await section(page, 'car');
  await row(page, 'massKg').locator('input').focus();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  expect(await page.evaluate(() => (document.activeElement as HTMLElement).dataset.f)).toBe('massKg');
  await expect(page.locator('.tune-state')).toHaveText('6 modifiés');
  // Un par un, on revient à l'origine.
  await row(page, 'massKg').locator('.origin').click();
  await expect(row(page, 'massKg').locator('.origin')).toHaveCount(0);
  await section(page, 'mine');
  await expect(page.locator('.changed li')).toHaveCount(5);
  expect(await kept(page)).toEqual({ aspiration: 'turbo', rimInch: 20, routing: 'dual', cylinders: 6, layout: 'boxer' });

  // La garder sous un nom, tout remettre, annuler, la reprendre.
  await page.locator('.save input').fill('Six à plat');
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-saved="Six à plat"]')).toBeVisible();
  await page.locator('.tune-all').click();
  await expect(page.locator('.tune-state')).toHaveText('Telle qu’à l’origine');
  expect(await kept(page)).toBeUndefined();
  await page.locator('.undo button').click();
  await expect(page.locator('.tune-state')).toHaveText('5 modifiés');
  await page.locator('.tune-all').click();
  await page.locator('[data-saved="Six à plat"] .load').click();
  await expect(page.locator('.tune-state')).toHaveText('5 modifiés');

  // Échap rend l'accueil, qui dit la voiture réglée.
  await page.keyboard.press('Escape');
  await expect(page.locator('.tune')).toHaveCount(0);
  await expect(page.locator('.tune-open .count')).toHaveText('5');
  await expect(page.locator('.sheet .facts')).toContainText(' ch', { timeout: 30_000 });
  expect(await page.locator('.sheet .facts').textContent()).not.toBe(before);

  // D'une visite à l'autre.
  await page.reload();
  await enter(page);
  await expect(page.locator('.tune-open .count')).toHaveText('5');
  // Un régime maximal de 3000 tr/min se verra en roulant ; on part des réglages mêmes.
  await page.locator('.tune-open').click();
  await row(page, 'redlineRpm').locator('input').fill('3000');
  await expect.poll(() => kept(page)).toMatchObject({ redlineRpm: 3000 });
  await page.locator('.tune .go').click();
  await racing(page);
  const top = await page.evaluate(async () => {
    const { game } = globalThis as unknown as Global;
    game.script(() => ({ throttle: 1 }));
    let most = 0;
    for (let k = 0; k < 50; k++) {
      await new Promise((r) => setTimeout(r, 80));
      most = Math.max(most, game.report().rpm);
    }
    game.script(null);
    const { preset, rimRadius, outlets } = game.session!.physics[0];
    return { most, speed: game.report().speedKmh, report: game.report(), preset, rim: rimRadius[0], outlets: outlets.length };
  });
  expect(top.report).toMatchObject({ engine: 'hot_hatch_na', tuned: true });
  expect(top.preset).toMatchObject({ cylinders: 6, layout: 'boxer' });
  expect(top.rim * 2).toBeCloseTo(20 * 0.0254, 4);
  expect(top.outlets).toBe(2);
  expect(top.speed).toBeGreaterThan(15);
  expect(top.most).toBeGreaterThan(2000);
  expect(top.most).toBeLessThan(3500);
  // Au retour, les réglages sont encore ouverts.
  await page.keyboard.press('Escape');
  await page.locator('#pause [data-act="changeCar"]').click();
  await expect(page.locator('.tune .tune-state')).toHaveText('6 modifiés');
  expect(errors).toEqual([]);
});

test('un état gardé abîmé n’empêche rien : le jeu démarre, la voiture est d’origine', async ({ page }) => {
  const errors = watch(page);
  const texts = ['{"version":1,"changes":', '{"version":9,"changes":{"hot_hatch_na":{"massKg":900}}}', '{"version":1,"changes":{"hot_hatch_na":{"massKg":"x","layout":7,"cylinders":null}},"saved":[{"name":{}},null]}'];
  await openGame(page, PAGE);
  for (const text of texts) {
    await page.evaluate((s) => localStorage.setItem('revforge-circuit.tuning', s), text);
    await page.reload();
    await enter(page);
    await expect(page.locator('.tune-open')).toBeVisible();
    await expect(page.locator('.tune-open .count')).toHaveCount(0);
  }
  expect(errors).toEqual([]);
});

test('au téléphone et en anglais, rien ne déborde', async ({ page }) => {
  const errors = watch(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await openGame(page, `${PAGE}&engine=hot_hatch_turbo&lang=en`);
  await page.locator('.tune-open').click();
  await expect(page.locator('.tune-state')).toHaveText('As it left the factory');
  for (const id of await page.locator('.tune-nav button').evaluateAll((all) => all.map((b) => (b as HTMLElement).dataset.page!))) {
    await section(page, id);
    if (id === 'gearbox') await pick(page, 'boxFamily', 'custom');
    const out = await page.evaluate(() => [...document.querySelectorAll('.tune-head *, .tune-body, .tune-body *, .tune-sheet *, .tune .go')].filter((e) => {
      const r = e.getBoundingClientRect();
      return r.width > 0 && (r.left < -0.5 || r.right > innerWidth + 0.5);
    }).map((e) => `${e.className} ${e.textContent}`));
    expect(out, id).toEqual([]);
    // Aucune clé de texte à la place d'un texte.
    expect(await page.locator('.tune').textContent(), id).not.toMatch(/tune\.|undefined|NaN/);
  }
  expect(errors).toEqual([]);
});

test('les commandes : une touche changée, une disposition, une pédale, à l’accueil comme dans la pause', async ({ page }) => {
  const errors = watch(page);
  // Un volant que le navigateur ne reconnaît pas : sa pédale est un axe, à −1 au repos.
  await page.addInitScript(() => {
    const pad = { index: 0, id: 'Volant', connected: true, mapping: '', axes: [0, 0, 0, 0, 0, -1], buttons: Array.from({ length: 12 }, () => ({ pressed: false, touched: false, value: 0 })), timestamp: 0 };
    (globalThis as unknown as { pad: unknown }).pad = pad;
    Object.defineProperty(navigator, 'getGamepads', { value: () => [pad] });
  });
  const axis = (i: number, v: number): Promise<void> => page.evaluate(([k, x]) => void ((globalThis as unknown as { pad: { axes: number[] } }).pad.axes[k] = x), [i, v]);
  const press = (i: number, v: number): Promise<void> => page.evaluate(([k, x]) => void ((globalThis as unknown as { pad: { buttons: { value: number }[] } }).pad.buttons[k].value = x), [i, v]);
  const camera = (): Promise<string> => page.evaluate(() => (globalThis as unknown as { game: { report(): { camera: string } } }).game.report().camera);
  await openGame(page, `${PAGE}&lang=fr`);
  await page.locator('[data-open="settings"]').click();
  await page.locator('#home [data-tab="keys"]').first().click();
  const keys = (command: string) => page.locator(`[data-command="${command}"] .key:not(.more)`);
  const choose = (field: string, value: string): Promise<void> => page.locator(`[data-field="controls-${field}"] [data-value="${value}"]`).click();
  // E passe à la caméra, et quitte le rapport supérieur ; Échap n'est jamais pris.
  await keys('camera').first().click();
  await page.keyboard.press('KeyE');
  await expect(keys('camera')).toHaveText(['E']);
  await expect(keys('shiftUp')).toHaveCount(0);
  await expect(page.locator('.says')).toContainText('Rapport supérieur');
  await keys('mute').first().click();
  await page.keyboard.press('Escape');
  await expect(keys('mute')).toHaveText(['N']);
  // Une touche déjà à sa place, la barre d'espace, ne relance pas l'attente en se relâchant.
  await keys('handbrake').first().click();
  await page.keyboard.press('Space');
  await expect(keys('handbrake')).toHaveText(['Espace']);
  // Une disposition toute faite n'efface pas ce qu'on avait changé.
  await choose('preset', 'beamng');
  await expect(keys('shiftUp')).toHaveText(['X']);
  await choose('preset', 'revforge');
  await expect(keys('camera')).toHaveText(['E']);
  // La pédale, d'un bout à l'autre.
  await page.evaluate(() => window.dispatchEvent(Object.assign(new Event('gamepadconnected'), { gamepad: (globalThis as unknown as { pad: unknown }).pad })));
  await choose('device', 'pad');
  await keys('throttle').first().click();
  await axis(5, 1);
  await expect(keys('throttle')).toHaveText(['Axe 6 +']);
  await axis(5, -1);
  // Gardé à la visite suivante.
  await openGame(page, `${PAGE}&lang=fr`);
  await page.evaluate(() => window.dispatchEvent(Object.assign(new Event('gamepadconnected'), { gamepad: (globalThis as unknown as { pad: unknown }).pad })));
  await page.locator('.dock .go').click();
  await racing(page);
  const before = await camera();
  await page.keyboard.press('KeyC');
  await page.waitForTimeout(300);
  expect(await camera()).toBe(before);
  await page.keyboard.press('KeyE');
  await expect.poll(camera).not.toBe(before);
  await axis(5, 1);
  await expect.poll(() => page.evaluate(() => (globalThis as unknown as Global).game.report().speedKmh), { timeout: 30_000 }).toBeGreaterThan(10);
  await axis(5, -1);
  // Dans la pause : le bouton qu'on saisit ne fait pas repartir la course.
  await page.keyboard.press('Escape');
  await page.locator('#pause [data-tab="keys"]').first().click();
  await choose('device', 'pad');
  await keys('camera').first().click();
  await press(9, 1);
  await expect(keys('camera')).toHaveText(['Bouton 10']);
  await press(9, 0);
  await expect(page.locator('#pause')).toBeVisible();
  await page.locator('.keybar > .reset').click();
  await expect(keys('camera')).toHaveText(['Bouton 4']);
  await expect(page.locator('.keybar > .reset')).toHaveCount(0);
  expect(errors).toEqual([]);
});
