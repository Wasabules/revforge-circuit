// L'écran de réglages : ouvrir, régler, lire la fiche, revenir à l'origine, garder d'une visite à l'autre, et conduire la voiture réglée.
import { expect, test, type Page } from '@playwright/test';

interface Game {
  start(): void;
  session: { physics: { preset: { cylinders: number; layout: string }; rimRadius: number[]; outlets: unknown[] }[] } | null;
  tunings: { changes: Record<string, Record<string, unknown>> };
  report(): { rpm: number; speedKmh: number; engine: string; tuned: boolean; frames: number };
  script(f: (() => object) | null): void;
}
type Global = { game: Game };
const PAGE = 'jeu.html?secours&map=secours&car=compact&opponents=0&nopause=1&quality=low';
const ready = (page: Page): Promise<unknown> => page.waitForFunction(() => (globalThis as unknown as Partial<Global>).game, null, { timeout: 90_000 });
const racing = (page: Page): Promise<unknown> => page.waitForFunction(() => {
  const g = (globalThis as unknown as Global).game;
  return g.session && document.getElementById('loading')!.hidden && g.report().frames > 2;
}, null, { timeout: 120_000 });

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
  await page.goto(`${PAGE}&lang=fr`);
  await ready(page);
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
  await ready(page);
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
  await page.goto(PAGE);
  await ready(page);
  for (const text of texts) {
    await page.evaluate((s) => localStorage.setItem('revforge-circuit.tuning', s), text);
    await page.reload();
    await ready(page);
    await expect(page.locator('.tune-open')).toBeVisible();
    await expect(page.locator('.tune-open .count')).toHaveCount(0);
  }
  expect(errors).toEqual([]);
});

test('au téléphone et en anglais, rien ne déborde', async ({ page }) => {
  const errors = watch(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${PAGE}&engine=hot_hatch_turbo&lang=en`);
  await ready(page);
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
