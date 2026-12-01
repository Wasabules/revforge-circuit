// La fumée du jeu : l'accueil, une partie au clavier, les caméras, la pause, une autre voiture, une autre carte, sans erreur de console.
import { expect, test, type Page } from '@playwright/test';

interface Report { speedKmh: number; time: number; camera: string; body: string; map: string; position: number[]; frames: number; cars: number; rescues: number }
const report = (page: Page): Promise<Report> => page.evaluate(() => (globalThis as unknown as { game: { report(): unknown } }).game.report()) as Promise<Report>;
const ready = (page: Page): Promise<unknown> => page.waitForFunction(() => (globalThis as unknown as { game?: unknown }).game, null, { timeout: 90_000 });
const racing = (page: Page): Promise<unknown> => page.waitForFunction(() => {
  const g = (globalThis as unknown as { game: { session: unknown; report(): { frames: number } } }).game;
  return g.session && !(document.getElementById('loading')!.hidden === false) && g.report().frames > 2;
}, null, { timeout: 120_000 });

function watch(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`page : ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console : ${m.text()}`);
  });
  return errors;
}

test('choisir, rouler dix secondes au clavier, changer de caméra, de voiture et de carte, sans erreur', async ({ page }) => {
  const errors = watch(page);
  await page.goto('jeu.html?secours&nopause=1&quality=low');
  await ready(page);
  await expect(page.locator('.map')).not.toHaveCount(0);
  await expect(page.locator('.garage .car')).toHaveCount(6);
  await page.locator('[data-map="secours"]').click();
  await expect(page.locator('[data-map="secours"] .meta')).toContainText('786 m', { timeout: 60_000 });
  await page.locator('[data-car="compact"]').click();
  await page.locator('#home > .go').click();
  await racing(page);

  await page.keyboard.down('ArrowUp');
  await page.waitForTimeout(4000);
  const first = await report(page);
  expect(first.speedKmh).toBeGreaterThan(15);
  for (let k = 0; k < 9; k++) {
    if (k % 2) await page.keyboard.down('ArrowLeft');
    else await page.keyboard.up('ArrowLeft');
    await page.keyboard.press('KeyC');
    await page.waitForTimeout(600);
  }
  const second = await report(page);
  expect(second.time).toBeGreaterThan(first.time + 2.5);
  await page.keyboard.up('ArrowUp');
  await page.keyboard.up('ArrowLeft');
  await page.keyboard.down('ArrowDown');
  await page.waitForTimeout(1500);
  await page.keyboard.up('ArrowDown');
  await page.keyboard.press('KeyF');
  await expect(page.locator('.forces')).toBeVisible();
  await page.keyboard.press('KeyR');
  await page.waitForTimeout(600);
  expect((await report(page)).rescues).toBe(1);

  // La pause arrête le temps, la reprise le rend.
  await page.keyboard.press('Escape');
  await expect(page.locator('#pause')).toBeVisible();
  await page.waitForTimeout(300);
  const still = (await report(page)).time;
  await page.waitForTimeout(500);
  expect((await report(page)).time).toBeCloseTo(still, 1);
  await page.keyboard.press('Escape');
  await expect(page.locator('#pause')).toBeHidden();
  await page.waitForTimeout(600);
  expect((await report(page)).time).toBeGreaterThan(still + 0.1);

  // Une autre voiture.
  await page.keyboard.press('Escape');
  await page.locator('#pause .act').last().click();
  await expect(page.locator('#home')).toBeVisible();
  await page.locator('[data-car="supercar"]').click();
  // Une autre carte, s'il y en a une.
  const others = page.locator('.map:not([data-map="secours"])');
  if (await others.count()) await others.first().click();
  await page.locator('#home > .go').click();
  await racing(page);
  await page.keyboard.down('ArrowUp');
  await page.waitForTimeout(3500);
  await page.keyboard.up('ArrowUp');
  const last = await report(page);
  expect(last.body).toBe('supercar');
  expect(last.speedKmh).toBeGreaterThan(10);

  // Le son : parti, ou dit qu'il ne peut pas.
  const sound = await page.evaluate(() => (globalThis as unknown as { game: { sound: { state: string; rms: number } } }).game.sound);
  expect(['on', 'starting', 'failed']).toContain(sound.state);
  if (sound.state === 'failed') await expect(page.locator('#sound')).toBeVisible();
  if (sound.state === 'on') expect(sound.rms).toBeGreaterThan(0.001);
  expect(errors).toEqual([]);
});

test('quatre voitures, en anglais puis en français, sans erreur', async ({ page, browserName }) => {
  test.skip(browserName === 'firefox' && process.env.CI !== undefined, 'rendu logiciel');
  const errors = watch(page);
  await page.goto('jeu.html?secours&map=secours&car=city&opponents=3&nopause=1&quality=low&lang=en');
  await ready(page);
  await expect(page.locator('#home > .go')).toHaveText('Drive');
  await page.locator('.lang').click();
  await expect(page.locator('#home > .go')).toHaveText('Rouler');
  await page.locator('#home > .go').click();
  await racing(page);
  await page.waitForTimeout(5000);
  const r = await report(page);
  expect(r.cars).toBe(4);
  expect(r.time).toBeGreaterThan(2);
  expect(errors).toEqual([]);
});

test('la manette et l’écran tactile conduisent', async ({ page }) => {
  const errors = watch(page);
  // Une manette standard, sans la vraie : gâchette droite à fond, stick à gauche.
  await page.addInitScript(() => {
    const pad = { index: 0, id: 'essai', connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })), timestamp: 0 };
    (globalThis as unknown as { pad: unknown }).pad = pad;
    Object.defineProperty(navigator, 'getGamepads', { value: () => [pad] });
  });
  await page.goto('jeu.html?secours&map=secours&car=compact&opponents=0&nopause=1&quality=low');
  await ready(page);
  await page.locator('#home > .go').click();
  await racing(page);
  await page.evaluate(() => {
    const e = new Event('gamepadconnected') as Event & { gamepad: unknown };
    e.gamepad = (globalThis as unknown as { pad: unknown }).pad;
    window.dispatchEvent(e);
    const pad = (globalThis as unknown as { pad: { buttons: { value: number }[]; axes: number[] } }).pad;
    pad.buttons[7].value = 1;
    pad.axes[0] = -0.5;
  });
  await page.waitForTimeout(3500);
  const a = await page.evaluate(() => {
    const g = (globalThis as unknown as { game: { report(): { speedKmh: number }; client: { view: Float64Array } } }).game;
    return { speed: g.report().speedKmh, wheel: g.client.view[32 + 28] };
  });
  expect(a.speed).toBeGreaterThan(15);
  // Le stick à gauche tourne le volant à gauche.
  expect(a.wheel).toBeGreaterThan(0.02);
  // Y change de caméra.
  await page.evaluate(() => {
    const pad = (globalThis as unknown as { pad: { buttons: { value: number }[] } }).pad;
    pad.buttons[7].value = 0;
    pad.buttons[3].value = 1;
  });
  await page.waitForTimeout(300);
  expect((await report(page)).camera).toBe('hood');
  // Un doigt à droite accélère.
  await page.evaluate(() => {
    const pad = (globalThis as unknown as { pad: { axes: number[]; buttons: { value: number }[] } }).pad;
    pad.axes[0] = 0;
    pad.buttons[3].value = 0;
    (globalThis as unknown as { game: { act(a: string): void } }).game.act('rescue');
    const stage = document.getElementById('stage')!;
    const touch = { identifier: 1, target: stage, clientX: innerWidth * 0.9, clientY: innerHeight * 0.7 };
    const e = new Event('touchstart', { cancelable: true }) as Event & { changedTouches: unknown[] };
    e.changedTouches = [touch];
    stage.dispatchEvent(e);
  });
  await page.waitForTimeout(2500);
  expect((await report(page)).speedKmh).toBeGreaterThan(8);
  await expect(page.locator('#touch button')).toHaveCount(3);
  await expect(page.locator('#touch')).toBeVisible();
  expect(errors).toEqual([]);
});
