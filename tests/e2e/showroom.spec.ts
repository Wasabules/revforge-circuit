import { expect, test, type Page } from '@playwright/test';
import { BODY_IDS } from '../../src/cars/physics.ts';
import type { ShowroomHandle } from '../../src/showroom/main.ts';

declare const showroom: ShowroomHandle;

const errors: string[] = [];
test.beforeEach(async ({ page }) => {
  errors.length = 0;
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('./?shot=1&ratio=1');
  await page.waitForFunction(() => (globalThis as unknown as { showroom?: ShowroomHandle }).showroom?.ready, null, { timeout: 90_000 });
});
test.afterEach(() => expect(errors).toEqual([]));

/** Pose un curseur, comme un glissé. */
const slide = (page: Page, id: string, v: number): Promise<void> => page.getByTestId(`slider-${id}`).evaluate((e, value) => {
  (e as HTMLInputElement).value = String(value);
  e.dispatchEvent(new Event('input'));
}, v);

/** La luminance moyenne et l'écart type d'un rectangle du canvas, en parts de sa taille. */
const look = (page: Page, x0 = 0.15, y0 = 0.25, x1 = 0.7, y1 = 0.75): Promise<{ mean: number; spread: number }> =>
  page.evaluate(([a, b, c, d]) => {
    showroom.step(0.05);
    const src = document.getElementById('stage') as HTMLCanvasElement;
    const k = document.createElement('canvas');
    k.width = 160;
    k.height = 100;
    const g = k.getContext('2d')!;
    g.drawImage(src, src.width * a, src.height * b, src.width * (c - a), src.height * (d - b), 0, 0, 160, 100);
    const p = g.getImageData(0, 0, 160, 100).data;
    let sum = 0, sq = 0;
    for (let i = 0; i < p.length; i += 4) {
      const v = 0.2126 * p[i] + 0.7152 * p[i + 1] + 0.0722 * p[i + 2];
      sum += v;
      sq += v * v;
    }
    const n = p.length / 4;
    return { mean: sum / n, spread: Math.sqrt(sq / n - (sum / n) ** 2) };
  }, [x0, y0, x1, y1] as const);

test('les six voitures se choisissent, se dessinent, et tiennent leur budget', async ({ page }) => {
  for (const id of BODY_IDS) {
    await page.getByTestId(`car-${id}`).click();
    await page.waitForFunction((c) => showroom.ready && showroom.car === c, id, { timeout: 60_000 });
    const { spread } = await look(page);
    expect(spread, `${id} : quelque chose se dessine`).toBeGreaterThan(14);
    const stats = await page.evaluate(() => [0, 1, 2, 3].map((l) => showroom.model().stats(l as 0)));
    expect(stats[0].triangles).toBeLessThan(300_000);
    expect(stats[1].triangles).toBeLessThan(75_000);
    expect(stats[2].triangles).toBeLessThan(27_000);
    expect(stats[3].triangles).toBeLessThan(8_000);
    for (const s of stats) expect(s.drawCalls).toBeLessThanOrEqual(8);
  }
});

test('la teinte change la couleur de la carrosserie', async ({ page }) => {
  const color = (): Promise<number> => page.evaluate(() => {
    let c = 0;
    showroom.model().root.traverse((o) => {
      const m = o as unknown as { name: string; material?: { color: { getHex: () => number } } };
      if (m.name.includes('_paint_lod0')) c = m.material!.color.getHex();
    });
    return c;
  });
  const before = await color();
  await page.getByTestId('paint-3').click();
  expect(await color()).not.toBe(before);
  await expect(page.getByTestId('paint-3')).toHaveAttribute('aria-pressed', 'true');
});

test('la carrosserie s\'efface et le châssis s\'éclate', async ({ page }) => {
  await page.getByTestId('body-ghost').click();
  await page.evaluate(() => showroom.step(2));
  expect(await page.evaluate(() => showroom.model().ghost)).toBe(1);
  await page.getByTestId('body-exploded').click();
  await page.evaluate(() => showroom.step(2));
  const lift = await page.evaluate(() => {
    let z = 0;
    showroom.model().root.traverse((o) => { if (o.name.includes('_paint_lod0')) z = o.parent!.position.z; });
    return z;
  });
  expect(lift).toBeGreaterThan(0.8);
});

test('les curseurs débattent, braquent, freinent et lancent les roues', async ({ page }) => {
  await slide(page, 'steer', 0.4);
  await slide(page, 'heave', 0.04);
  await slide(page, 'spin', 20);
  await page.evaluate(() => showroom.step(2));
  const s = await page.evaluate(() => showroom.model().state);
  expect(s.wheels[0].steer).toBeGreaterThan(0.35);
  expect(s.wheels[0].steer).toBeGreaterThan(s.wheels[1].steer);
  expect(s.wheels[2].travel).toBeCloseTo(0.04, 3);
  expect(s.wheels[3].omega).toBeGreaterThan(40);
  expect(Math.abs(s.steeringWheel)).toBeGreaterThan(4);
  await slide(page, 'brake', 1);
  await page.evaluate(() => showroom.step(3));
  const braked = await page.evaluate(() => showroom.model().state);
  expect(braked.wheels[3].omega).toBeLessThan(5);
  expect(braked.brake).toBe(1);
  expect(braked.wheels[0].heat).toBeGreaterThan(0.01);
});

test('sur le banc, la physique de Revforge tient la voiture et travaille', async ({ page }) => {
  await page.getByTestId('bench').click();
  for (const mode of ['heave', 'roll', 'pitch', 'warp', 'bumps', 'random']) {
    await page.getByTestId(`mode-${mode}`).click();
    const r = await page.evaluate(() => {
      showroom.step(1.5);
      const lo = [9, 9, 9, 9], hi = [-9, -9, -9, -9], load: number[] = [];
      for (let k = 0; k < 120; k++) {
        // Sans dessiner : 720 images en rendu logiciel dureraient des minutes.
        showroom.step(1 / 60, false);
        showroom.model().state.wheels.forEach((w, i) => {
          lo[i] = Math.min(lo[i], w.travel);
          hi[i] = Math.max(hi[i], w.travel);
          load.push(w.load);
        });
      }
      return { span: hi.map((v, i) => v - lo[i]), mean: load.reduce((a, v) => a + v, 0) / load.length, worst: Math.max(...hi.map(Math.abs), ...lo.map(Math.abs)) };
    });
    expect(Math.max(...r.span), `${mode} : la suspension travaille`).toBeGreaterThan(0.006);
    expect(r.worst, `${mode} : elle reste dans sa course`).toBeLessThan(0.13);
    // 1700 kg sur quatre roues.
    expect(r.mean, `${mode} : la charge moyenne porte la voiture`).toBeGreaterThan(3600);
    expect(r.mean).toBeLessThan(4800);
  }
  await page.getByTestId('bench').click();
  await expect(page.getByTestId('bench')).toHaveAttribute('aria-pressed', 'false');
});

test('le showroom se lit en français et en anglais', async ({ page }) => {
  await expect(page.locator('.name')).toHaveText('Coupé');
  await page.getByTestId('lang').click();
  await expect(page.locator('.name')).toHaveText('Coupe');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
});

test('chaque sortie d\'échappement a son point d\'ancrage, tourné vers l\'arrière', async ({ page }) => {
  const out = await page.evaluate(() => showroom.model().exhaustOutlets.map((o) => {
    o.updateWorldMatrix(true, false);
    const e = o.matrixWorld.elements;
    return { name: o.name, x: e[12], y: e[13], dir: e[0], radius: o.userData.radius as number };
  }));
  expect(out.map((o) => o.name)).toEqual(['exhaust_outlet_0', 'exhaust_outlet_1']);
  for (const o of out) {
    expect(o.x).toBeLessThan(-2.3);
    expect(o.y).toBeGreaterThan(0.3);
    expect(o.dir).toBeLessThan(-0.99);
    expect(o.radius).toBeGreaterThan(0.03);
  }
});

test('rien ne joue de son, et rien ne vient d\'ailleurs', async ({ page }) => {
  const origins = new Set<string>();
  page.on('request', (r) => { if (!r.url().startsWith('data:') && !r.url().startsWith('blob:')) origins.add(new URL(r.url()).origin); });
  await page.reload();
  await page.waitForFunction(() => (globalThis as unknown as { showroom?: ShowroomHandle }).showroom?.ready, null, { timeout: 90_000 });
  expect([...origins]).toEqual([new URL(page.url()).origin]);
  expect(await page.evaluate(() => performance.getEntriesByType('resource').some((e) => /worklet|audio/i.test(e.name)))).toBe(false);
});
