// Ce que partagent les essais du jeu dans un navigateur : passer le rideau de l'ouverture, attendre une partie.
import type { Page } from '@playwright/test';

/** Le rideau ne s'ouvre qu'une fois tout chargé : on l'attend, puis on le lève d'une touche, comme un joueur. */
export async function enter(page: Page): Promise<void> {
  await page.waitForFunction(() => document.getElementById('gate')?.dataset.state === 'ready', null, { timeout: 120_000 });
  await page.keyboard.press('Space');
  await page.waitForFunction(() => document.getElementById('gate')!.dataset.state === 'open', null, { timeout: 30_000 });
}
/** La page du jeu, rideau levé, sans la musique : ces essais mesurent les moteurs. */
export async function openGame(page: Page, url: string): Promise<void> {
  await page.goto(`${url}${url.includes('?') ? '&' : '?'}music=0`);
  await enter(page);
}
/** La partie est là : le rideau de la carte est levé, et des images sont passées. */
export const racing = (page: Page): Promise<unknown> => page.waitForFunction(() => {
  const g = (globalThis as unknown as { game: { session: unknown; report(): { frames: number } } }).game;
  return g.session && document.getElementById('gate')!.dataset.state === 'open' && g.report().frames > 2;
}, null, { timeout: 120_000 });
