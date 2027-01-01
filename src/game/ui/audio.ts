// Les volumes : le général, puis chaque famille de sons que Revforge calcule à part. Les mêmes à l'accueil et dans la pause, appliqués aussitôt.
import { MIX_PARTS, type GameMix } from '../audio/mix.ts';
import { SOUND_MODES, type SoundMode, type Tier } from '../audio/quality.ts';
import { add, button } from './dom.ts';
import { field, segments, toggle } from './fields.ts';
import { fixed, t } from './i18n.ts';

export interface AudioDeps {
  volume: () => number;
  setVolume: (v: number) => void;
  mix: () => GameMix;
  setMix: (m: GameMix) => void;
  music: () => MusicSettings;
  setMusic: (m: MusicSettings) => void;
  mode: () => SoundMode;
  setMode: (m: SoundMode) => void;
  /** Le mode à l'œuvre : ce que l'automatique a choisi. */
  tier: () => Tier;
}

/** La musique : son niveau (0 à 1), et si elle joue aussi en piste. */
export interface MusicSettings { volume: number; race: boolean }

/** Au plus deux fois l'amplitude calculée (+6 dB) : de quoi faire ressortir un son, sans l'écraser au limiteur. */
const TOP = 2;

export function audioSettings(root: HTMLElement, d: AudioDeps): void {
  root.replaceChildren();
  const level = (id: string, label: string, max: number, get: () => number, put: (v: number) => void, note = ''): void => {
    const box = add('div', 'level', null), range = add('input', '', box), value = add('output', 'num', box);
    Object.assign(range, { type: 'range', min: '0', max: String(max), step: '0.05', value: String(get()) });
    range.setAttribute('aria-label', label);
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
    const row = field(root, `volume-${id}`, label, box, note);
    box.removeAttribute('aria-label');
    row.dataset.level = id;
  };
  const modes = segments(SOUND_MODES.map((m) => [m, t(`sound.mode.${m}`)] as const), d.mode(), (m) => {
    d.setMode(m);
    say();
  });
  const row = field(root, 'sound-mode', t('sound.mode'), modes, ' '), note = row.querySelector('p')!;
  const say = (): void => {
    note.textContent = d.mode() === 'auto' ? t('sound.mode.auto.note').replace('{now}', t(`sound.mode.${d.tier()}`).toLowerCase()) : t(`sound.mode.${d.mode()}.note`);
  };
  say();
  level('main', t('mix.main'), 1, d.volume, d.setVolume, t('mix.note'));
  level('music', t('music'), 1, () => d.music().volume, (volume) => d.setMusic({ ...d.music(), volume }), t('music.note'));
  field(root, 'music-race', t('music.race'), toggle(() => d.music().race, (race) => d.setMusic({ ...d.music(), race })), '', true);
  for (const part of MIX_PARTS) level(part, t(`mix.${part}`), TOP, () => d.mix()[part], (v) => d.setMix({ ...d.mix(), [part]: v }));
  button('reset', root, t('mix.reset'), () => {
    d.setMix(Object.fromEntries(MIX_PARTS.map((p) => [p, 1])) as GameMix);
    audioSettings(root, d);
    root.querySelector<HTMLElement>('.reset')?.focus({ preventScroll: true });
  });
}
