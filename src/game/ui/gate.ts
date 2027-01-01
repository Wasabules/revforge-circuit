// Le rideau : ce qu'on voit tant que tout n'est pas prêt, à l'ouverture du jeu comme à l'entrée en piste. Les arceaux du tunnel, à leur vraie place, qui
// s'allument du fond vers soi à mesure que le travail avance. Rien ne bouge derrière lui, et rien ne se montre avant qu'il se lève.
import { ARCH, VAULT } from '../sim/convoy.ts';
import { add } from './dom.ts';
import { fixed } from './i18n.ts';

const SVG = 'http://www.w3.org/2000/svg';
const ARCHES = 16, NEAR = 10.5, EYE = 1.25, LIFT = 0.25;
/** Un arceau à `z` mètres, vu à hauteur d'yeux : des pieds aux pieds, en points d'un dessin de 2 de large. */
function archPath(z: number): string {
  const x = (VAULT.half / z).toFixed(4), y = (VAULT.rise / z).toFixed(4), foot = (EYE / z).toFixed(4), spring = ((EYE - LIFT) / z).toFixed(4);
  return `M-${x} ${foot}V${spring}A${x} ${y} 0 0 1 ${x} ${spring}V${foot}`;
}

export class Gate {
  private readonly title: HTMLElement;
  private readonly status: HTMLElement;
  private readonly count: HTMLElement;
  private readonly start: HTMLButtonElement;
  private readonly note: HTMLElement;
  private readonly lamps: SVGGElement[] = [];
  private share = 0;

  constructor(private readonly root: HTMLElement) {
    root.replaceChildren();
    const art = document.createElementNS(SVG, 'svg');
    art.setAttribute('viewBox', '-1 -.62 2 1.24');
    art.setAttribute('preserveAspectRatio', 'xMidYMid slice');
    art.setAttribute('aria-hidden', 'true');
    // Les bords de la route, qui fuient.
    const road = document.createElementNS(SVG, 'path');
    road.setAttribute('class', 'road');
    road.setAttribute('d', [-5.6, -1.9, 1.9, 5.6].map((x) => `M${(x / 2.2).toFixed(3)} ${(EYE / 2.2).toFixed(3)}L0 0`).join(''));
    art.append(road);
    for (let k = ARCHES - 1; k >= 0; k--) {
      const g = document.createElementNS(SVG, 'g'), z = NEAR + ARCH * k;
      for (const [cls, wide] of [['halo', 1.5], ['lamp', 0.2]] as const) {
        const p = document.createElementNS(SVG, 'path');
        p.setAttribute('class', cls);
        p.setAttribute('d', archPath(z));
        p.setAttribute('stroke-width', String(Math.max(wide / z, 0.0016)));
        g.append(p);
      }
      art.append(g);
      this.lamps.push(g);
    }
    root.append(art);
    const words = add('div', 'words', root);
    this.title = add('h1', 'display', words);
    const line = add('div', 'line', words);
    line.setAttribute('role', 'progressbar');
    line.setAttribute('aria-valuemin', '0');
    line.setAttribute('aria-valuemax', '100');
    this.status = add('p', '', line);
    this.count = add('span', 'num', line);
    this.start = add('button', 'plate cta', words);
    this.start.type = 'button';
    this.note = add('p', 'note', words);
  }

  /** Le rideau tombe. */
  show(title: string): void {
    this.root.hidden = false;
    this.root.dataset.state = 'loading';
    this.title.textContent = title;
    this.start.hidden = this.note.hidden = true;
    this.share = 0;
    this.step('', 0);
  }

  /** Ce qui se prépare, et la part faite (0 à 1). Elle n'a pas de raison de reculer. */
  step(text: string, share: number): void {
    this.share = Math.max(this.share, Math.min(1, share));
    if (text) this.status.textContent = text;
    this.count.textContent = `${fixed(100 * this.share, 0)} %`;
    this.count.parentElement!.setAttribute('aria-valuenow', String(Math.round(100 * this.share)));
    this.lamps.forEach((g, k) => g.classList.toggle('on', this.share * ARCHES > k + 0.5));
  }

  /** Tout est prêt : on attend le joueur, dont le geste ouvre aussi le son. Ce geste ne touche à rien de ce qui est dessous. */
  ask(text: string, note: string): Promise<void> {
    this.root.dataset.state = 'ready';
    this.step(' ', 1);
    this.start.textContent = text;
    this.note.textContent = note;
    this.start.hidden = this.note.hidden = false;
    this.start.focus({ preventScroll: true });
    return new Promise((resolve) => {
      const done = (e: Event): void => {
        if (e instanceof KeyboardEvent && (e.repeat || e.ctrlKey || e.metaKey || e.altKey || ['Escape', 'Tab', 'Shift', 'Control', 'Alt', 'Meta', 'CapsLock'].includes(e.key) || /^F\d+$/.test(e.key))) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        removeEventListener('keydown', done, true);
        this.root.removeEventListener('click', done);
        resolve();
      };
      addEventListener('keydown', done, true);
      this.root.addEventListener('click', done);
    });
  }

  /** Il se lève : on entre dans le tunnel. */
  open(): void {
    this.root.dataset.state = 'open';
    setTimeout(() => {
      if (this.root.dataset.state === 'open') this.root.hidden = true;
    }, 900);
  }

  fail(text: string): void {
    this.root.dataset.state = 'failed';
    this.status.textContent = text;
  }
}

/** Ce qui reste à faire, chaque tâche avec son poids : la part faite, et ce qu'on attend encore. */
export function tasks(total: number, say: (text: string, share: number) => void): <T>(text: string, weight: number, work: Promise<T>) => Promise<T> {
  const waiting: string[] = [];
  let done = 0;
  return async (text, weight, work) => {
    waiting.push(text);
    say(waiting[0], done / total);
    try {
      return await work;
    } finally {
      done += weight;
      waiting.splice(waiting.indexOf(text), 1);
      say(waiting[0] ?? text, done / total);
    }
  };
}

/** Le temps d'une image. */
const frame = (): Promise<number> => new Promise((resolve) => requestAnimationFrame(resolve));

/**
 * Dessine derrière le rideau jusqu'à ce que la cadence tienne : vingt images de suite sans à-coup, ou `most` millisecondes. La carte graphique reçoit ses
 * textures, ses programmes, et trouve sa résolution ici, pas sous les yeux du joueur.
 */
export async function steady(draw: (now: number, interval: number) => void, most = 3000): Promise<void> {
  const from = performance.now(), kept: number[] = [];
  for (let last = await frame(), calm = 0; calm < 20 && performance.now() - from < most;) {
    const now = await frame(), spent = now - last;
    last = now;
    draw(now, spent);
    kept.push(spent);
    const usual = [...kept.slice(-30)].sort((a, b) => a - b)[Math.floor(Math.min(kept.length, 30) / 2)];
    calm = spent < usual * 1.4 + 3 ? calm + 1 : 0;
  }
}
