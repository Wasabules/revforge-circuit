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

/** Une compacte du simulateur : six cylindres en ligne, turbo, 0,45 m² de traînée, des semi-slicks. */
const LINK = '6.inline.2979.84.7200.sport.turbo.petrol.0.off.dump_valve~compact.1250.19.rear.1.2_front_light_single_medium_roots_off_400_dohc_cone_direct_semislick_0.45_0~~tc=sport';

test('une voiture du simulateur arrive par l’adresse ou se colle, et s’annule', async ({ page }) => {
  const errors = watch(page), field = page.locator('.link input');
  /** La voiture choisie : sa carrosserie, son préréglage et ce qui y est changé. */
  const worn = (): Promise<{ body: string; engine: string; changes: Record<string, unknown> }> => page.evaluate(() => {
    const { options: { body, engines }, tunings } = (globalThis as unknown as { game: Game & { options: { body: string; engines: Record<string, string> } } }).game, engine = engines[body] ?? '';
    return { body, engine, changes: tunings.changes[engine] ?? {} };
  });
  await openGame(page, `${PAGE}&lang=fr`);
  // Une voiture déjà réglée : le lien prend sa place, et l'annuler la rend.
  await page.locator('.tune-open').click();
  await section(page, 'car');
  await pick(page, 'tyre', 'sport');
  expect(await kept(page)).toEqual({ tyre: 'sport' });
  // Le navigateur ne recharge pas une page dont seule la fin de l'adresse change : le jeu s'en charge.
  await Promise.all([page.waitForEvent('load'), page.evaluate((link) => void (location.hash = `m=${link}`), LINK)]);
  await enter(page);
  await expect(page.locator('.undo')).toContainText('Voiture du simulateur montée');
  // Elle part du préréglage le plus proche, un cinq cylindres à turbo ; la compacte atmosphérique garde ses réglages.
  const linked = await worn();
  expect(linked).toMatchObject({ body: 'compact', engine: 'five_cyl_turbo', changes: { cylinders: 6, displacementCc: 2979, drive: 'rear', massKg: 1250, tyre: 'semislick', dragArea: 0.45, tractionControl: 'sport' } });
  expect(await kept(page)).toEqual({ tyre: 'sport' });
  expect(await power(page)).toBeGreaterThan(300);
  // Le lien s'est effacé de l'adresse : recharger ne défait pas ce qu'on règle ensuite.
  expect(new URL(page.url()).hash).toBe('');
  await page.locator('.undo button').click();
  expect(await worn()).toEqual({ body: 'compact', engine: 'hot_hatch_na', changes: { tyre: 'sport' } });
  // Collé, entier ; ce qui n'en est pas un se refuse, sans rien changer.
  await field.fill('https://example.org/');
  await page.keyboard.press('Enter');
  await expect(page.locator('.link [role="alert"]')).toContainText('ne contient pas de voiture');
  await field.fill(`https://wasabules.github.io/revforge/#m=${LINK}`);
  await page.locator('.link button').click();
  await expect(page.locator('.undo')).toContainText('Voiture du simulateur montée');
  expect(await worn()).toEqual(linked);
  await page.reload();
  await enter(page);
  await expect(page.locator('.tune')).toHaveCount(0);
  expect(await worn()).toEqual(linked);
  // D'une autre carrosserie : elle arrive, et l'annuler rend la compacte avec ses réglages.
  await page.locator('.tune-open').click();
  await section(page, 'mine');
  await field.fill(LINK.replace('~compact.', '~coupe.'));
  await page.keyboard.press('Enter');
  await expect(page.locator('.undo')).toContainText('Voiture du simulateur montée');
  expect(await worn()).toMatchObject({ body: 'coupe', engine: 'inline_six', changes: { massKg: 1250, tyre: 'semislick' } });
  await page.locator('.undo button').click();
  expect(await worn()).toEqual(linked);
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
  // Une manette que le navigateur ne reconnaît pas : sa gâchette est un axe, à −1 au repos.
  await page.addInitScript(() => {
    const pad = { index: 0, id: 'Manette ancienne', connected: true, mapping: '', axes: [0, 0, 0, 0, 0, -1], buttons: Array.from({ length: 12 }, () => ({ pressed: false, touched: false, value: 0 })), timestamp: 0 };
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

test('un volant, un pédalier et un levier : réglés geste par geste, puis la voiture les suit', async ({ page }) => {
  const errors = watch(page);
  // Trois appareils sans nom de boutons, muets jusqu'au premier signe, comme les rend Chrome ; aucun vrai n'est branché ici.
  await page.addInitScript(() => {
    const device = (index: number, id: string, axes: number, buttons: number) => ({ index, id, connected: true, mapping: '', axes: Array.from({ length: axes }, () => 0), buttons: Array.from({ length: buttons }, () => ({ pressed: false, touched: false, value: 0 })), timestamp: 0 });
    const rig = [device(0, 'G29 Racing Wheel (Vendor: 046d Product: c24f)', 1, 12), device(1, 'ClubSport Pedals (Vendor: 0eb7 Product: 1839)', 3, 0), device(2, 'TH8A shifter (Vendor: 044f Product: b660)', 0, 10)];
    (globalThis as unknown as { rig: unknown }).rig = rig;
    Object.defineProperty(navigator, 'getGamepads', { value: () => rig });
  });
  type Rig = { rig: { axes: number[]; buttons: { value: number }[] }[] };
  const axis = (d: number, i: number, v: number): Promise<void> => page.evaluate(([k, a, x]) => void ((globalThis as unknown as Rig).rig[k].axes[a] = x), [d, i, v]);
  const press = (d: number, i: number, v: number): Promise<void> => page.evaluate(([k, b, x]) => void ((globalThis as unknown as Rig).rig[k].buttons[b].value = x), [d, i, v]);
  await openGame(page, `${PAGE}&lang=fr`);
  await page.locator('[data-open="settings"]').click();
  await page.locator('#home [data-tab="keys"]').first().click();
  await page.locator('[data-field="controls-device"] [data-value="wheel"]').click();
  await expect(page.locator('.note.pad')).toContainText('G29 Racing Wheel, ClubSport Pedals, TH8A shifter');
  const says = page.locator('.says'), key = (command: string) => page.locator(`[data-command="${command}"] .key:not(.more)`);
  await page.locator('[data-guide="wheel"]').click();
  await expect(says).toContainText('Tournez votre volant vers la gauche');
  // Les pédales disent enfin leur repos : ce n'est pas le geste demandé.
  for (const i of [0, 1, 2]) await axis(1, i, 1);
  await page.waitForTimeout(400);
  await expect(says).toContainText('vers la gauche');
  await axis(0, 0, -0.25);
  await expect(says).toContainText('Accélérer');
  await axis(0, 0, 0);
  for (const [i, next] of [[0, 'Freiner'], [1, 'Embrayage'], [2, 'Rapport supérieur']] as const) {
    await axis(1, i, -1);
    await expect(says).toContainText(next);
    await axis(1, i, 1);
  }
  await press(0, 4, 1);
  await expect(says).toContainText('Rapport inférieur');
  await press(0, 4, 0);
  for (let k = 0; k < 2; k++) await page.locator('.ways button').first().click();
  await expect(says).toContainText('réglé');
  await expect(key('left')).toHaveText(['G29 axe 1 −']);
  await expect(key('right')).toHaveText(['G29 axe 1 +']);
  await expect(key('clutch')).toHaveText(['ClubSport axe 3 −']);
  await expect(key('shiftDown')).toHaveCount(0);
  await page.locator('[data-guide="lever"]').click();
  for (const g of [1, 2, 3]) {
    await expect(says).toContainText(`Levier en ${g}`);
    await press(2, g - 1, 1);
    await expect(key(`gear${g}`)).toHaveText([`TH8A bouton ${g}`]);
    await press(2, g - 1, 0);
  }
  await page.locator('.ways button').last().click();
  await expect(page.locator('.ways')).toHaveCount(0);
  await page.locator('[data-field="wheel-degrees"] select').selectOption('540');
  // En piste : le levier en première demande une manuelle, l'accélérateur pousse, le volant tourne.
  await openGame(page, `${PAGE}&lang=fr`);
  for (const i of [0, 1, 2]) await axis(1, i, 1);
  await page.locator('.dock .go').click();
  await racing(page);
  const report = (): Promise<{ speedKmh: number; gear: number }> => page.evaluate(() => (globalThis as unknown as { game: { report(): { speedKmh: number; gear: number } } }).game.report());
  await press(2, 0, 1);
  await axis(1, 0, -1);
  await expect.poll(async () => (await report()).speedKmh, { timeout: 30_000 }).toBeGreaterThan(15);
  expect((await report()).gear).toBe(1);
  await press(2, 0, 0);
  await press(2, 1, 1);
  await expect.poll(async () => (await report()).gear).toBe(2);
  await press(2, 1, 0);
  await expect.poll(async () => (await report()).gear).toBe(0);
  // Les chiffres du clavier font de même, sans levier.
  await page.keyboard.press('Digit3');
  await expect.poll(async () => (await report()).gear).toBe(3);
  await axis(1, 0, 1);
  expect(errors).toEqual([]);
});
