// Les réglages de l'image : les mêmes à l'accueil et dans la pause, appliqués aussitôt.
import { ANISOTROPY, ANTIALIAS, PRESET, PRESETS, RATES, SCALES, SHADOWS, graphicsOf, presetOf, type Graphics, type Scenery } from '../render/graphics.ts';
import { fixed, t, type TextKey } from './i18n.ts';

export interface ImageDeps {
  graphics: () => Graphics;
  scenery: () => Scenery;
  /** Change l'image ; le décor (`scenery`) attend le prochain départ. */
  set: (g: Graphics, scenery: Scenery) => void;
  /** La carte graphique, telle que le navigateur la nomme, et la définition en cours. */
  about: () => { gpu: string; inside: readonly [number, number] | null };
  /** En partie, le décor ne se refait pas : on le dit. */
  playing: boolean;
}

/** Construit les réglages dans `root`, et les reconstruit à chaque changement. */
export function imageSettings(root: HTMLElement, d: ImageDeps): void {
  const add = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent: HTMLElement, text = ''): HTMLElementTagNameMap[K] => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text) e.textContent = text;
    parent.append(e);
    return e;
  };
  const build = (focus?: string): void => {
    const g = d.graphics(), scenery = d.scenery();
    root.replaceChildren();
    const put = (change: Partial<Graphics>, key: string, decor = scenery): void => {
      d.set({ ...g, ...change }, decor);
      build(key);
    };
    const choice = <T extends string | number | boolean>(id: string, label: string, values: readonly (readonly [T, string])[], now: T | null, pick: (v: T) => void): void => {
      const row = add('div', 'choice', root);
      row.dataset.image = id;
      add('span', 'what', row, label);
      const chips = add('div', 'chips', row);
      for (const [v, text] of values) {
        const b = add('button', '', chips, text);
        b.setAttribute('aria-pressed', String(v === now));
        b.dataset.value = String(v);
        b.addEventListener('click', () => pick(v));
      }
    };
    const yes = [[true, t('on')], [false, t('off')]] as const;
    const percent = (v: number): string => `${Math.round(100 * v)} %`;
    choice('preset', t('image.preset'), PRESETS.map((p) => [p, t(`image.preset.${p}`)] as const), presetOf(g, scenery), (p) => put({ ...graphicsOf(p), fps: g.fps, counter: g.counter }, 'preset', PRESET[p].scenery));
    choice('aa', t('image.aa'), ANTIALIAS.map((a) => [a, a === 'off' ? t('off') : t(`image.aa.${a}` as TextKey)] as const), g.aa, (aa) => put({ aa }, 'aa'));
    choice('scale', t('image.scale'), SCALES.map((s) => [s, percent(s)] as const), g.scale, (scale) => put({ scale }, 'scale'));
    choice('dynamic', t('image.dynamic'), yes, g.dynamic, (dynamic) => put({ dynamic }, 'dynamic'));
    choice('sharpness', t('image.sharpness'), [0, 0.2, 0.35, 0.5, 0.75, 1].map((s) => [s, percent(s)] as const), g.sharpness, (sharpness) => put({ sharpness }, 'sharpness'));
    choice('shadows', t('image.shadows'), SHADOWS.map((s) => [s, s === 'off' ? t('off') : t(`quality.${s}`)] as const), g.shadows, (shadows) => put({ shadows }, 'shadows'));
    choice('scenery', d.playing ? t('image.sceneryLater') : t('image.scenery'), (['low', 'medium', 'high'] as const).map((q) => [q, t(`quality.${q}`)] as const), scenery, (q) => put({}, 'scenery', q));
    choice('car', t('image.car'), (['light', 'fine'] as const).map((c) => [c, t(`image.car.${c}`)] as const), g.car, (car) => put({ car }, 'car'));
    choice('anisotropy', t('image.anisotropy'), ANISOTROPY.map((a) => [a, a === 1 ? t('off') : `×${a}`] as const), g.anisotropy, (anisotropy) => put({ anisotropy }, 'anisotropy'));
    choice('fps', t('image.fps'), RATES.map((r) => [r, r === 0 ? t('image.fps.free') : String(r)] as const), g.fps, (fps) => put({ fps }, 'fps'));
    choice('counter', t('image.counter'), yes, g.counter, (counter) => put({ counter }, 'counter'));
    const about = d.about();
    const line = [about.gpu, about.inside ? `${fixed(about.inside[0], 0)} × ${fixed(about.inside[1], 0)}` : ''].filter(Boolean).join(' · ');
    if (line) add('p', 'note', root, line);
    if (focus) root.querySelector<HTMLButtonElement>(`[data-image="${focus}"] button[aria-pressed="true"]`)?.focus();
  };
  build();
}
