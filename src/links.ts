// Les deux dépôts : Revforge, le simulateur que ce jeu fait rouler (son code, ses documents et de quoi le citer), et le jeu lui-même.
import type { TextKey } from './game/ui/i18n.ts';

export const REPOSITORY = 'https://github.com/Wasabules/revforge';
export const GAME_REPOSITORY = 'https://github.com/Wasabules/revforge-circuit';

/** Où lire le code, dans l'ordre où on le propose. */
export const SOURCES: readonly { id: string; href: string; name: TextKey; short: TextKey; title: TextKey }[] = [
  { id: 'game', href: GAME_REPOSITORY, name: 'source.game', short: 'source.game.short', title: 'source.game.title' },
  { id: 'simulator', href: REPOSITORY, name: 'source.simulator', short: 'source.simulator.short', title: 'source.title' },
];
