// Le nom des touches. Le jeu lit leur place (`code`), et montre la lettre que porte le clavier de qui joue : celle que dit le navigateur
// (Chromium), sinon celle qu'il a vue frapper, sinon l'AZERTY d'un navigateur français, sinon la disposition américaine.
import { t } from './i18n.ts';

const NAMES: Readonly<Record<string, string>> = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Escape: 'Esc', ShiftLeft: '⇧' };
const AZERTY: Readonly<Record<string, string>> = { KeyQ: 'A', KeyW: 'Z', KeyA: 'Q', KeyZ: 'W', KeyM: ',' };

let layout: { get(code: string): string | undefined } | null = null;
const seen = new Map<string, string>();

/** Écoute le clavier ; à appeler une fois. */
export function watchKeys(): void {
  const kb = (navigator as Navigator & { keyboard?: { getLayoutMap?: () => Promise<{ get(code: string): string | undefined }> } }).keyboard;
  kb?.getLayoutMap?.().then((m) => {
    layout = m;
  }).catch(() => undefined);
  addEventListener('keydown', (e) => {
    if (e.code.startsWith('Key') && e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey) seen.set(e.code, e.key.toUpperCase());
  });
}

const french = (): boolean => /^fr(-(FR|BE))?$/i.test(typeof navigator === 'undefined' ? '' : navigator.language);

export function keyName(code: string): string {
  if (NAMES[code]) return NAMES[code];
  if (code === 'Space') return t('space');
  if (code === 'Backspace') return t('backspace');
  // Une seule touche vue suffit à trancher entre les deux dispositions courantes.
  const azerty = seen.get('KeyW') === 'Z' || seen.get('KeyQ') === 'A' || seen.get('KeyA') === 'Q' || (!seen.has('KeyW') && !seen.has('KeyQ') && !seen.has('KeyA') && french());
  return (layout?.get(code) ?? seen.get(code) ?? (azerty ? AZERTY[code] : undefined) ?? code.replace('Key', '')).toUpperCase();
}
