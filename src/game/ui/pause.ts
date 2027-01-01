// La pause : reprendre, recommencer, changer de véhicule ou de carte, et les mêmes réglages qu'à l'accueil.
import { add, button } from './dom.ts';
import { currentLang, onLang, t, type TextKey } from './i18n.ts';
import { mapName, type MapKey } from '../maps.ts';
import { vehicleName } from '../garage/fleet.ts';
import { SettingsPanel, type SettingsDeps } from './settings.ts';

interface PauseDeps {
  settings: SettingsDeps;
  /** Le véhicule et la carte en cours. */
  where: () => { engine: string; map: MapKey };
  resume: () => void;
  restart: () => void;
  leave: (to: 'home' | 'cars' | 'maps') => void;
  /** Les départs de la carte : combien, et en choisir un. */
  spawns: () => number;
  startFrom: (spawn: number) => void;
}

export class Pause {
  isOpen = false;
  private readonly panel: SettingsPanel;

  constructor(private readonly root: HTMLElement, private readonly d: PauseDeps) {
    this.panel = new SettingsPanel(d.settings);
    onLang(() => {
      if (this.isOpen) this.build();
    });
    root.addEventListener('keydown', (e) => {
      if (e.code !== 'Escape') return;
      e.stopPropagation();
      e.preventDefault();
      this.d.resume();
    });
  }

  open(): void {
    this.isOpen = true;
    this.build();
    this.root.hidden = false;
    this.root.querySelector<HTMLButtonElement>('.go')?.focus({ preventScroll: true });
  }
  close(): void {
    this.isOpen = false;
    this.root.hidden = true;
  }

  private build(): void {
    const { root, d } = this;
    root.replaceChildren();
    const acts = add('div', 'acts', root);
    add('h1', 'display', acts, t('paused'));
    for (const [key, act] of [['resume', d.resume], ['restart', d.restart], ['changeCar', () => d.leave('cars')], ['changeMap', () => d.leave('maps')], ['toHome', () => d.leave('home')]] as const) {
      button(key === 'resume' ? 'plate go' : '', acts, t(key), act).dataset.act = key;
    }
    const spawns = d.spawns();
    if (spawns > 1) {
      const from = add('div', 'from', acts);
      add('span', '', from, t('startFrom'));
      const seg = add('div', 'seg', from);
      for (let k = 0; k < Math.min(spawns, 8); k++) button('', seg, String(k + 1), () => d.startFrom(k));
    }
    const { engine, map } = d.where(), lang = currentLang();
    add('p', 'where', acts, `${mapName(map, lang) ?? t(`map.${map}` as TextKey)}, ${vehicleName(engine, lang)}`);
    this.panel.build(root);
  }
}
