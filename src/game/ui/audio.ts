// Les volumes : le général, puis chaque famille de sons que Revforge calcule à part. Les mêmes à l'accueil et dans la pause, appliqués aussitôt.
import { MIX_PARTS, type GameMix } from '../audio/mix.ts';
import { fixed, t } from './i18n.ts';

export interface AudioDeps {
  volume: () => number;
  setVolume: (v: number) => void;
  mix: () => GameMix;
  setMix: (m: GameMix) => void;
}

/** Au plus deux fois l'amplitude calculée (+6 dB) : de quoi faire ressortir un son, sans l'écraser au limiteur. */
const TOP = 2;

export function audioSettings(root: HTMLElement, d: AudioDeps): void {
  const add = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent: HTMLElement, text = ''): HTMLElementTagNameMap[K] => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text) e.textContent = text;
    parent.append(e);
    return e;
  };
  const build = (): void => {
    root.replaceChildren();
    const slider = (id: string, label: string, max: number, get: () => number, put: (v: number) => void): void => {
      const row = add('div', 'choice level', root);
      row.dataset.level = id;
      add('span', 'what', row, label);
      const range = add('input', '', row);
      range.type = 'range';
      range.min = '0';
      range.max = String(max);
      range.step = '0.05';
      range.value = String(get());
      range.setAttribute('aria-label', label);
      const value = add('output', 'value', row);
      const show = (): void => {
        const text = `${fixed(100 * get(), 0)} %`;
        value.textContent = text;
        range.setAttribute('aria-valuetext', text);
      };
      show();
      range.addEventListener('input', () => {
        put(Number(range.value));
        show();
      });
    };
    slider('main', t('mix.main'), 1, d.volume, d.setVolume);
    for (const part of MIX_PARTS) slider(part, t(`mix.${part}`), TOP, () => d.mix()[part], (v) => d.setMix({ ...d.mix(), [part]: v }));
    add('button', 'act', root, t('mix.reset')).addEventListener('click', () => {
      d.setMix(Object.fromEntries(MIX_PARTS.map((p) => [p, 1])) as GameMix);
      build();
    });
    add('p', 'note', root, t('mix.note'));
  };
  build();
}
