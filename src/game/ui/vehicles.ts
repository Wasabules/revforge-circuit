// Le choix du véhicule, dans le tunnel : la rangée des silhouettes en bas, la fiche de celui qui arrive à gauche, comparée à tout le parc.
import { FAMILIES, STOCK, VEHICLES, vehicleName, type Family, type Vehicle } from '../garage/fleet.ts';
import type { Figures } from '../garage/measure.ts';
import { add, button, calm } from './dom.ts';
import { glyph } from './glyph.ts';
import { currentLang, fixed, t, type TextKey } from './i18n.ts';
import { horses } from './tuning.ts';

const ALL = Object.values(STOCK);
const perTonne = (f: Figures): number => (f.powerKw / f.massKg) * 1000;
const most = (of: (f: Figures) => number): number => Math.max(...ALL.map(of));
/** Les meilleurs du parc d'origine : le bout de chaque barre. */
const BEST = { power: most((f) => f.powerKw), share: most(perTonne), mass: most((f) => f.massKg), zero: Math.min(...ALL.flatMap((f) => f.hundredS ?? [])) };

export const likeText = (v: Vehicle): string => (v.like ? t('inspired').replace('{car}', v.like) : '');

/** La fiche comparée. Entre 4 et 2 000 ch, une racine : sans elle, presque toutes les barres seraient vides. */
export function bars(dl: HTMLElement, v: Vehicle, drive: string, massKg: number, f: Figures | null): void {
  dl.replaceChildren();
  const bar = (key: string, name: string, value: string, share?: number): void => {
    const d = add('div', '', dl);
    d.dataset.figure = key;
    add('dt', '', d, name);
    add('dd', '', d, value);
    if (share !== undefined) add('i', '', d).style.setProperty('--v', Math.min(Math.max(share, 0), 1).toFixed(3));
  };
  const lang = currentLang();
  add('dt', 'engine', dl, t(`engine.${v.id}` as TextKey));
  bar('power', t('power'), f ? horses(f.powerKw, lang) : '…', Math.sqrt((f?.powerKw ?? 0) / BEST.power));
  bar('share', t('power.tonne'), f ? horses(perTonne(f), lang) : '…', Math.sqrt((f ? perTonne(f) : 0) / BEST.share));
  bar('zero', t('zero'), f ? (f.hundredS === null ? t('tune.never') : `${fixed(f.hundredS, 1)} s`) : '…', f?.hundredS ? BEST.zero / f.hundredS : 0);
  bar('mass', t('mass'), `${fixed(massKg, 0)} kg`, massKg / BEST.mass);
  bar('drive', t('drive.wheels'), t(`drive.${drive}` as TextKey));
}

interface ReelDeps {
  chosen: () => string;
  choose: (id: string) => void;
  close: () => void;
}

/** La rangée des véhicules, et le choix d'une famille. */
export class Reel {
  private family: Family | null = null;
  private chips!: HTMLElement;
  private list!: HTMLElement;
  private root: HTMLElement | null = null;

  constructor(private readonly d: ReelDeps) {}

  build(chips: HTMLElement, root: HTMLElement): void {
    this.chips = chips;
    this.root = root;
    chips.setAttribute('role', 'group');
    chips.setAttribute('aria-label', t('families'));
    button('step', root, '', () => this.step(-1)).setAttribute('aria-label', t('previous'));
    this.list = add('ul', 'reel', root);
    button('step next', root, '', () => this.step(1)).setAttribute('aria-label', t('next'));
    // La molette fait défiler la rangée.
    this.list.addEventListener('wheel', (e) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      e.preventDefault();
      this.list.scrollLeft += e.deltaY;
    }, { passive: false });
    this.fill();
  }

  private get shown(): readonly Vehicle[] {
    return this.family ? VEHICLES.filter((v) => v.family === this.family) : VEHICLES;
  }

  private fill(): void {
    const { chips, list } = this, lang = currentLang();
    chips.replaceChildren();
    for (const f of [null, ...FAMILIES]) {
      button('', chips, t(f ? `family.${f}` : 'family.all'), () => {
        this.family = f;
        this.fill();
        chips.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus({ preventScroll: true });
      }, f === this.family).dataset.family = f ?? '';
    }
    list.replaceChildren();
    for (const v of this.shown) {
      const b = button('plate card', add('li', '', list), '', () => this.pick(v.id), v.id === this.d.chosen());
      b.dataset.car = v.id;
      add('span', 'glyph', b).innerHTML = glyph(v.body, v.rimInch);
      add('strong', '', b, vehicleName(v.id, lang));
      add('span', 'figs num', b, horses(v.stock.powerKw, lang));
      b.addEventListener('dblclick', () => this.d.close());
    }
    this.reveal(false);
  }

  private reveal(slide: boolean): void {
    const b = this.list.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!b) this.list.scrollLeft = 0;
    else this.list.scrollTo({ left: b.offsetLeft - (this.list.clientWidth - b.offsetWidth) / 2, behavior: slide && !calm.matches ? 'smooth' : 'instant' });
  }

  private pick(id: string): void {
    if (id !== this.d.chosen()) this.d.choose(id);
    this.list.querySelectorAll<HTMLElement>('.card').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.car === id)));
    this.reveal(true);
  }

  /** Le suivant, le précédent : dans la famille montrée, et en boucle. */
  step(by: number): void {
    if (!this.root?.isConnected) return;
    const { shown } = this, k = shown.findIndex((v) => v.id === this.d.chosen());
    const next = shown[k < 0 ? (by > 0 ? 0 : shown.length - 1) : (k + by + shown.length) % shown.length];
    const inside = this.list.contains(document.activeElement);
    this.pick(next.id);
    if (inside) this.list.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus({ preventScroll: true });
  }

  /** Les voisins de celui qu'on regarde : ceux qu'on a le plus de chances de demander. */
  near(): Vehicle[] {
    const { shown } = this, k = shown.findIndex((v) => v.id === this.d.chosen());
    return k < 0 ? [] : [1, -1].map((by) => shown[(k + by + shown.length) % shown.length]).filter((v) => v.id !== this.d.chosen());
  }
}

