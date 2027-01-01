// L'ouverture : tout se charge derrière le rideau, rien ne bouge ni ne joue avant le geste ; puis la musique et le tunnel partent ensemble.
import { expect, test, type Page } from '@playwright/test';
import { enter, racing } from './aide.ts';

interface Global { game: { home: { parade: { time: number; here: object | null; tunnel: { arch: number } } }; sound: { state: string; rms: number }; music: { playing: boolean; heard(): { beat: number } | null } | null } }
const read = <T>(page: Page, f: (g: Global['game']) => T): Promise<T> => page.evaluate(`(${f.toString()})(globalThis.game)`) as Promise<T>;
const PAGE = 'jeu.html?secours&map=secours&car=compact&opponents=0&quality=low&nopause=1&lang=fr';

test('rien ne bouge ni ne joue avant le geste, puis la musique et la route partent ensemble, et la partie s’ouvre derrière le même rideau', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(PAGE);
  const gate = page.locator('#gate');
  await expect(gate).toHaveAttribute('data-state', 'ready', { timeout: 120_000 });
  await expect(gate.locator('button')).toBeFocused();
  await expect(gate.locator('button')).toHaveText('Appuyez pour démarrer');
  // La voiture est prête, la scène arrêtée, le son fermé, et ce qu'il y a dessous hors d'atteinte.
  const before = await read(page, (g) => ({ time: g.home.parade.time, car: g.home.parade.here !== null, state: g.sound.state, rms: g.sound.rms, playing: g.music?.playing ?? false }));
  expect(before).toMatchObject({ car: true, rms: 0, playing: false });
  expect(before.state).not.toBe('on');
  await page.waitForTimeout(600);
  expect(await read(page, (g) => g.home.parade.time)).toBe(before.time);
  expect(await page.locator('#home').evaluate((e) => (e as HTMLElement).inert)).toBe(true);

  await enter(page);
  await expect.poll(() => read(page, (g) => g.sound.state), { timeout: 30_000 }).toBe('on');
  await expect.poll(() => read(page, (g) => g.music?.heard()?.beat ?? 0), { timeout: 30_000 }).toBeGreaterThan(4);
  // Un arceau par temps. Sans carte graphique, la scène n'avance pas au temps du mur : elle ne peut pas suivre.
  if (process.env.CI === undefined) {
    await expect.poll(() => read(page, (g) => {
      const d = (g.music?.heard()?.beat ?? 0.5) - g.home.parade.tunnel.arch;
      return Math.abs(d - Math.round(d));
    }), { timeout: 20_000 }).toBeLessThan(0.12);
  }
  await expect(page.locator('a[data-source="game"]').first()).toHaveAttribute('href', 'https://github.com/Wasabules/revforge-circuit');
  await expect(page.locator('a[data-source="simulator"]').first()).toHaveAttribute('href', 'https://github.com/Wasabules/revforge');

  await page.locator('.dock .go').click();
  await expect(gate).toHaveAttribute('data-state', 'loading');
  await racing(page);
  await expect(gate).toBeHidden({ timeout: 10_000 });
  expect(errors).toEqual([]);
});
