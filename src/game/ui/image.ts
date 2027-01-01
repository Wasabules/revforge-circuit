// Les réglages de l'image : les mêmes à l'accueil et dans la pause, appliqués aussitôt.
import { ANISOTROPY, ANTIALIAS, PRESET, PRESETS, RATES, SCALES, SHADOWS, graphicsOf, presetOf, type Graphics, type Scenery } from '../render/graphics.ts';
import { add } from './dom.ts';
import { field, picker, segments, toggle } from './fields.ts';
import { fixed, t, type TextKey } from './i18n.ts';

export interface ImageDeps {
  graphics: () => Graphics;
  scenery: () => Scenery;
  /** Change l'image ; le décor (`scenery`) attend le prochain départ. */
  set: (g: Graphics, scenery: Scenery) => void;
  /** La carte graphique, telle que le navigateur la nomme, et la définition en cours. */
  about: () => { gpu: string; inside: readonly [number, number] | null };
  /** En partie, le décor ne se refait pas : on le dit. */
  playing: () => boolean;
}

/** Construit les réglages dans `root`, et les reconstruit à chaque changement : le préréglage suit les lignes, et l'inverse. */
export function imageSettings(root: HTMLElement, d: ImageDeps, focus?: string): void {
  const g = d.graphics(), scenery = d.scenery();
  root.replaceChildren();
  const put = (id: string, change: Partial<Graphics>, decor = scenery): void => {
    d.set({ ...g, ...change }, decor);
    imageSettings(root, d, id);
  };
  const line = (id: string, control: HTMLElement, title = t(`image.${id}` as TextKey), note = '', inline = false): void => {
    field(root, `image-${id}`, title, control, note, inline).dataset.image = id;
  };
  const percent = (v: number): string => `${Math.round(100 * v)} %`;
  line('preset', segments(PRESETS.map((p) => [p, t(`image.preset.${p}`)] as const), presetOf(g, scenery), (p) => put('preset', { ...graphicsOf(p), fps: g.fps, counter: g.counter }, PRESET[p].scenery)), t('image.preset'), t('image.preset.note'));
  line('aa', picker(ANTIALIAS.map((a) => [a, a === 'off' ? t('off') : t(`image.aa.${a}` as TextKey)] as const), g.aa, (aa) => put('aa', { aa })));
  line('scale', picker(SCALES.map((s) => [s, percent(s)] as const), g.scale, (scale) => put('scale', { scale })));
  line('dynamic', toggle(() => d.graphics().dynamic, (dynamic) => put('dynamic', { dynamic })), t('image.dynamic'), t('image.dynamic.note'), true);
  line('sharpness', picker([0, 0.2, 0.35, 0.5, 0.75, 1].map((s) => [s, percent(s)] as const), g.sharpness, (sharpness) => put('sharpness', { sharpness })));
  line('shadows', picker(SHADOWS.map((s) => [s, s === 'off' ? t('off') : t(`quality.${s}`)] as const), g.shadows, (shadows) => put('shadows', { shadows })));
  line('scenery', segments((['low', 'medium', 'high'] as const).map((q) => [q, t(`quality.${q}`)] as const), scenery, (q) => put('scenery', {}, q)), t('image.scenery'), d.playing() ? t('image.scenery.later') : '');
  line('car', segments((['light', 'fine'] as const).map((c) => [c, t(`image.car.${c}`)] as const), g.car, (car) => put('car', { car })));
  line('anisotropy', picker(ANISOTROPY.map((a) => [a, a === 1 ? t('off') : `×${a}`] as const), g.anisotropy, (anisotropy) => put('anisotropy', { anisotropy })));
  line('fps', picker(RATES.map((r) => [r, r === 0 ? t('image.fps.free') : String(r)] as const), g.fps, (fps) => put('fps', { fps })));
  line('counter', toggle(() => d.graphics().counter, (counter) => put('counter', { counter })), t('image.counter'), '', true);
  const about = d.about();
  const words = [about.gpu, about.inside ? `${fixed(about.inside[0], 0)} × ${fixed(about.inside[1], 0)}` : ''].filter(Boolean).join(', ');
  if (words) add('p', 'note num', root, words);
  if (focus) root.querySelector<HTMLElement>(`[data-image="${focus}"] :is(button[aria-pressed="true"], select, .switch)`)?.focus({ preventScroll: true });
}
