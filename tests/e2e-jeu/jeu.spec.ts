// La fumée du jeu : l'accueil, une partie au clavier, les caméras, la pause, une autre voiture, une autre carte, sans erreur de console.
import { expect, test, type Page } from '@playwright/test';

interface Report { speedKmh: number; time: number; camera: string; body: string; engine: string; map: string; position: number[]; frames: number; cars: number; rescues: number }
const report = (page: Page): Promise<Report> => page.evaluate(() => (globalThis as unknown as { game: { report(): unknown } }).game.report()) as Promise<Report>;
const ready = (page: Page): Promise<unknown> => page.waitForFunction(() => (globalThis as unknown as { game?: unknown }).game, null, { timeout: 90_000 });
const racing = (page: Page): Promise<unknown> => page.waitForFunction(() => {
  const g = (globalThis as unknown as { game: { session: unknown; report(): { frames: number } } }).game;
  return g.session && !(document.getElementById('loading')!.hidden === false) && g.report().frames > 2;
}, null, { timeout: 120_000 });

/** Ouvre un écran de l'accueil, y choisit, et revient. */
async function choose(page: Page, kind: 'car' | 'map', id: string): Promise<void> {
  await page.locator(kind === 'car' ? '.to-cars' : '.to-maps').click();
  // La famille choisie la dernière fois le reste.
  if (kind === 'car') await page.locator('[data-family=""]').click();
  await page.locator(`[data-${kind}="${id}"]`).click();
  await page.locator('.screen .cta').click();
  await expect(page.locator('.dock')).toBeVisible();
}

function watch(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`page : ${e.message}`));
  page.on('console', (m) => {
    // « juggler » est l'outil qui pilote Firefox : une page quittée pendant qu'un worker se charge l'y fait protester, pas le jeu.
    if (m.type() === 'error' && !m.text().includes('chrome://juggler/')) errors.push(`console : ${m.text()}`);
  });
  return errors;
}

test('choisir, rouler dix secondes au clavier, changer de caméra, de voiture et de carte, sans erreur', async ({ page }) => {
  const errors = watch(page);
  await page.goto('jeu.html?secours&nopause=1&quality=low');
  await ready(page);
  await page.locator('.to-cars').click();
  await expect(page.locator('.card')).toHaveCount(31);
  // Une famille, puis le suivant au clavier : la fiche suit.
  await page.locator('[data-family="two_wheels"]').click();
  await expect(page.locator('.card')).toHaveCount(4);
  await page.locator('[data-car="bike_four"]').click();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('[data-car="bike_crossplane"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.about .like')).toContainText('Yamaha');
  // Échap rend l'accueil, et ne mettra pas la partie en pause.
  await page.keyboard.press('Escape');
  await expect(page.locator('.dock')).toBeVisible();
  await choose(page, 'car', 'hot_hatch_na');
  await page.locator('.to-maps').click();
  await page.locator('[data-map="secours"]').click();
  await expect(page.locator('[data-map="secours"] .meta')).toContainText('786 m', { timeout: 60_000 });
  await page.keyboard.press('Escape');
  await page.locator('.dock .go').click();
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
  await page.keyboard.press('KeyF');
  // L'affichage : essentiel, complet, rien.
  await expect(page.locator('.hud .dial')).toBeVisible();
  await expect(page.locator('.hud .full')).toBeHidden();
  await page.keyboard.press('KeyH');
  await expect(page.locator('.hud .full')).toBeVisible();
  await page.keyboard.press('KeyH');
  await expect(page.locator('.hud .dial')).toBeHidden();
  await page.keyboard.press('KeyH');
  await expect(page.locator('.hud .dial')).toBeVisible();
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
  await page.locator('#pause [data-act="changeCar"]').click();
  await expect(page.locator('#home')).toHaveAttribute('data-screen', 'cars');
  await page.locator('[data-car="v12"]').click();
  await page.locator('.cta').click();
  // Une autre carte, s'il y en a une.
  await page.locator('.to-maps').click();
  const others = page.locator('.route:not([data-map="secours"])');
  if (await others.count()) await others.first().click();
  await page.locator('.cta').click();
  await page.locator('.dock .go').click();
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
  await expect(page.locator('.dock .go')).toHaveText('Drive');
  await page.locator('.lang').click();
  await expect(page.locator('.dock .go')).toHaveText('Rouler');
  await page.locator('.dock .go').click();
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
  await page.locator('.dock .go').click();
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

test('chaque anticrénelage rend la même image, en plus ou moins lisse, sans erreur ; le modèle de la voiture ne change pas avec la vitesse', async ({ page }) => {
  const errors = watch(page);
  await page.goto('jeu.html?secours&nopause=1&quality=low&map=secours&car=compact&opponents=0&shot=1&fixe&image.car=fine&image.scale=1&image.sharpness=0');
  await ready(page);
  await page.evaluate(() => (globalThis as unknown as { game: { start(): void } }).game.start());
  await racing(page);
  // Le modèle fin arrive de son worker.
  await page.waitForFunction(() => (globalThis as unknown as { game: { report(): { lod: number } } }).game.report().lod === 0, null, { timeout: 60_000 });
  type Game = { report(): { lod: number; speedKmh: number; position: number[] }; place(x: number, y: number, heading: number, speed: number): void; script(f: (() => object) | null): void; setPaused(p: boolean): void; setGraphics(g: object): void; renderer: { getContext(): WebGL2RenderingContext } };
  const lods = await page.evaluate(async () => {
    const { game } = globalThis as unknown as { game: Game };
    const p = game.report().position;
    game.script(() => ({ throttle: 1 }));
    game.place(p[0], p[1], 0, 60);
    const seen = new Set<number>();
    for (let k = 0; k < 25; k++) {
      await new Promise((r) => setTimeout(r, 80));
      seen.add(game.report().lod);
    }
    game.script(null);
    return [...seen];
  });
  expect(lods).toEqual([0]);
  await page.evaluate(() => (globalThis as unknown as { game: Game }).game.setPaused(true));
  await page.waitForTimeout(400);
  const mean = (aa: string, scale: number): Promise<{ rgb: number[]; error: number }> => page.evaluate(async ([mode, s]) => {
    const { game } = globalThis as unknown as { game: Game };
    game.setGraphics({ aa: mode, scale: s, dynamic: false });
    for (let k = 0; k < 12; k++) await new Promise((r) => requestAnimationFrame(r));
    const gl = game.renderer.getContext(), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
    const a = new Uint8Array(4 * w * h);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, a);
    const rgb = [0, 0, 0];
    for (let i = 0; i < a.length; i += 4) for (let c = 0; c < 3; c++) rgb[c] += a[i + c];
    return { rgb: rgb.map((v) => v / (w * h)), error: gl.getError() };
  }, [aa, scale] as const);
  const base = await mean('off', 1);
  expect(base.rgb.reduce((x, y) => x + y, 0)).toBeGreaterThan(60);
  for (const [aa, scale] of [['fxaa', 1], ['smaa', 1], ['msaa2', 1], ['msaa4', 1], ['msaa8', 1], ['taa', 1], ['taau', 1], ['off', 0.5], ['msaa4', 0.67], ['taa', 0.67], ['taau', 0.67], ['off', 1.5]] as const) {
    const m = await mean(aa, scale);
    expect(m.error, aa).toBe(0);
    m.rgb.forEach((v, c) => expect(Math.abs(v - base.rgb[c]), `${aa} à ${scale}, ${'rvb'[c]}`).toBeLessThan(2.5));
  }
  expect(errors).toEqual([]);
});

test('un autre véhicule : la fiche, la teinte de chacun, d’une visite à l’autre, et l’aide au départ arrêté', async ({ page }) => {
  const errors = watch(page);
  await page.goto('jeu.html?secours&nopause=1&quality=low');
  await ready(page);
  await choose(page, 'map', 'secours');
  const spec = page.locator('.sheet .facts'), paints = page.locator('.colours button');
  const before = await spec.textContent();
  await choose(page, 'car', 'iron_six_warhorse');
  await expect(spec).not.toHaveText(before!);
  await paints.nth(1).click();
  // La teinte reste avec le véhicule, d'un autre à l'autre et d'une visite à l'autre.
  await choose(page, 'car', 'city_14');
  await expect(paints.first()).toHaveAttribute('aria-pressed', 'true');
  await choose(page, 'car', 'iron_six_warhorse');
  await expect(paints.nth(1)).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await ready(page);
  await expect(paints.nth(1)).toHaveAttribute('aria-pressed', 'true');
  await page.locator('.dock .go').click();
  await racing(page);
  expect((await report(page)).engine).toBe('iron_six_warhorse');
  await expect(page.locator('.notice')).toHaveText(/launch control/i);
  await page.keyboard.down('ArrowDown');
  await page.keyboard.down('ArrowUp');
  await expect(page.locator('.notice')).toHaveText(/let go of the brake$/, { timeout: 10_000 });
  await page.waitForTimeout(1500);
  expect(Math.abs((await report(page)).speedKmh)).toBeLessThan(3);
  await page.keyboard.up('ArrowDown');
  await page.waitForTimeout(3000);
  expect((await report(page)).speedKmh).toBeGreaterThan(20);
  await page.keyboard.up('ArrowUp');
  expect(errors).toEqual([]);
});

test('les réglages : chaque volet dans les deux langues, à toutes les tailles, et la pause qui les partage', async ({ page }) => {
  const errors = watch(page);
  await page.goto('jeu.html?secours&map=secours&nopause=1&quality=low&lang=en');
  await ready(page);
  for (const [width, height] of [[1280, 640], [390, 844]]) {
    await page.setViewportSize({ width, height });
    for (let k = 0; k < 2; k++) {
      await page.locator('[data-open="settings"]').click();
      for (const tab of ['drive', 'aids', 'sound', 'image', 'keys']) {
        await page.locator(`#home [data-tab="${tab}"]`).first().click();
        const pane = page.locator('#home .pane');
        expect(await pane.textContent(), tab).not.toMatch(/undefined|NaN|(image|aid|key|mix|tyre)\.[a-z]/);
        expect(await pane.evaluate((e) => [...e.querySelectorAll('*')].filter((x) => x.getBoundingClientRect().width > 0 && x.getBoundingClientRect().right > innerWidth + 0.5).length), tab).toBe(0);
      }
      await page.keyboard.press('Escape');
      await page.locator('.lang').click();
    }
  }
  await page.setViewportSize({ width: 1280, height: 720 });
  // Le détail du son : il prend effet tout de suite, et se retient.
  await page.locator('[data-open="settings"]').click();
  await page.locator('#home [data-tab="sound"]').first().click();
  for (const mode of ['full', 'light', 'balanced']) {
    await page.locator(`#home [data-field="sound-mode"] [data-value="${mode}"]`).click();
    expect(await page.evaluate('globalThis.game.sound.tier')).toBe(mode);
    expect(await page.evaluate('Object.values(localStorage).join()')).toContain(`"sound":"${mode}"`);
  }
  await page.keyboard.press('Escape');
  await page.locator('.to-setup').click();
  await page.locator('.styles [data-value="arcade"]').click();
  await page.locator('#home .acts .go').click();
  await expect(page.locator('.to-setup strong')).toHaveText('Arcade');
  await page.locator('.dock .go').click();
  await racing(page);
  await page.keyboard.press('Escape');
  await expect(page.locator('#pause .styles [data-value="arcade"]')).toHaveAttribute('aria-pressed', 'true');
  // Ce qui se choisit avant de partir ne se change plus en route.
  await expect(page.locator('#pause [data-field="opponents"]')).toHaveCount(0);
  await page.locator('#pause [data-tab="aids"]').click();
  await page.locator('#pause [data-field="abs"] .switch').click();
  await page.locator('#pause [data-act="toHome"]').click();
  await expect(page.locator('.dock')).toBeVisible();
  expect(errors).toEqual([]);
});
