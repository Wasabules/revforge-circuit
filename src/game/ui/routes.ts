// Les cartes : la liste, avec son tracé à plat, et celle qu'on regarde en relief, qui tourne. Le tracé est celui que lit la physique, teinté de son
// altitude ; un point en fait le tour. Rien n'y est dessiné à la main.
import { groundName, mapName, type MapKey } from '../maps.ts';
import type { MapInfo } from '../sim/protocol.ts';
import { add, button, calm, fit, height } from './dom.ts';
import { currentLang, fixed, t, type TextKey } from './i18n.ts';

export const mapTitle = (key: MapKey): string => mapName(key, currentLang()) ?? t(`map.${key}` as TextKey);
export const lengthText = (info: MapInfo): string => (info.length <= 0 ? t('free') : info.length > 950 ? `${fixed(info.length / 1000, 2)} km` : `${fixed(info.length, 0)} m`);
export const kindText = (info: MapInfo): string => (info.routes.length === 0 ? '' : t(info.routes[0].closed ? 'loop' : 'open'));
/** Ce qu'on dit d'une carte en une ligne. */
export function mapLine(info: MapInfo): string {
  const climb = info.climb > 15 ? t('climb.line').replace('{m}', fixed(info.climb, 0)) : '';
  return [lengthText(info), climb].filter(Boolean).join(', ');
}

type Point = readonly [number, number, number];
interface Shape {
  main: Point[];
  others: { points: Point[]; closed: boolean }[];
  closed: boolean;
  cx: number; cy: number; z0: number; rise: number;
  /** Le rayon qui contient tout, le grossissement du relief, la distance à chaque point, et en tout. */
  span: number; zoom: number; at: number[]; total: number;
}
/** Un tracé en au plus ce nombre de points : de quoi le voir, pas le rouler. */
const POINTS = 360;
function thin(points: Float32Array): Point[] {
  const n = points.length / 3, step = Math.max(1, Math.ceil(n / POINTS)), out: Point[] = [];
  for (let k = 0; k < n; k += step) out.push([points[3 * k], points[3 * k + 1], points[3 * k + 2]]);
  if ((n - 1) % step) out.push([points[3 * n - 3], points[3 * n - 2], points[3 * n - 1]]);
  return out;
}

const shapes = new WeakMap<MapInfo, Shape>();
function shapeOf(info: MapInfo): Shape {
  const known = shapes.get(info);
  if (known) return known;
  const { x0, x1, y0, y1 } = info.bounds;
  // Sans tracé, le contour de la carte.
  const main = info.routes.length ? thin(info.routes[0].points) : [[x0, y0, info.low], [x1, y0, info.low], [x1, y1, info.low], [x0, y1, info.low]] as Point[];
  const others = info.routes.slice(1).map((r) => ({ points: thin(r.points), closed: r.closed })), all = [main, ...others.map((o) => o.points)].flat();
  const least = (k: 0 | 1 | 2, of = all): number => of.reduce((a, p) => Math.min(a, p[k]), Infinity), most = (k: 0 | 1 | 2, of = all): number => of.reduce((a, p) => Math.max(a, p[k]), -Infinity);
  const cx = (least(0) + most(0)) / 2, cy = (least(1) + most(1)) / 2, z0 = least(2, main), rise = most(2, main) - z0;
  const span = all.reduce((a, p) => Math.max(a, Math.hypot(p[0] - cx, p[1] - cy)), 1);
  const at = [0];
  for (let k = 1; k < main.length; k++) at.push(at[k - 1] + Math.hypot(main[k][0] - main[k - 1][0], main[k][1] - main[k - 1][1]));
  const s: Shape = { main, others, closed: info.routes[0]?.closed ?? true, cx, cy, z0, rise, span, zoom: Math.max(1, Math.min(6, Math.round((0.42 * span) / Math.max(rise, 1)))), at, total: at[at.length - 1] };
  shapes.set(info, s);
  return s;
}

/** Le tracé à plat, d'une seule teinte, son long côté couché. */
export function drawFlat(canvas: HTMLCanvasElement, info: MapInfo, color: string): void {
  const f = fit(canvas);
  if (!f) return;
  const { g, w, h } = f, s = shapeOf(info), routes = [{ points: s.main, closed: s.closed }, ...s.others], all = routes.flatMap((r) => r.points);
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const [x, y] of all) {
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  const turn = (y1 - y0) / (x1 - x0) > 1.15, wide = turn ? y1 - y0 : x1 - x0, tall = turn ? x1 - x0 : y1 - y0;
  const k = Math.min((w - 8) / wide, (h - 8) / tall), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  g.strokeStyle = color;
  for (const r of routes.reverse()) {
    const main = r.points === s.main;
    g.globalAlpha = main ? 1 : 0.4;
    g.lineWidth = main ? 2 : 1;
    g.beginPath();
    for (const [x, y] of r.points) g.lineTo(w / 2 + (turn ? y - cy : x - cx) * k, h / 2 - (turn ? cx - x : y - cy) * k);
    if (r.closed) g.closePath();
    g.stroke();
  }
  g.globalAlpha = 1;
}

interface RoutesDeps {
  maps: readonly MapKey[];
  chosen: () => MapKey;
  choose: (key: MapKey) => void;
  info: (key: MapKey) => MapInfo | undefined;
  /** Les pneus montés sur cette carte. */
  tyres: () => string;
  close: () => void;
}

export class Routes {
  private root: HTMLElement | null = null;
  private angle = 0.6;
  private run = 0;
  /** Depuis quand on ne tourne plus à la main (s). */
  private idle = 9;
  private drag: { x: number; angle: number } | null = null;

  constructor(private readonly d: RoutesDeps) {}

  build(parent: HTMLElement): void {
    const root = this.root = add('div', 'split maps', parent);
    const list = add('ul', 'routes scroll', root);
    for (const key of this.d.maps) {
      const b = button('plate route', add('li', '', list), '', () => this.pick(key), key === this.d.chosen());
      b.dataset.map = key;
      add('canvas', '', b);
      add('strong', '', b, mapTitle(key));
      add('span', 'num meta', b, '…');
      b.addEventListener('dblclick', () => this.d.close());
    }
    const relief = add('div', 'relief', root);
    const big = add('canvas', 'big', relief);
    big.setAttribute('role', 'img');
    big.setAttribute('aria-label', t('map.relief'));
    big.addEventListener('pointerdown', (e) => {
      this.drag = { x: e.clientX, angle: this.angle };
      big.setPointerCapture(e.pointerId);
    });
    big.addEventListener('pointermove', (e) => {
      if (!this.drag) return;
      this.angle = this.drag.angle + (e.clientX - this.drag.x) / 190;
      this.idle = 0;
    });
    for (const end of ['pointerup', 'pointercancel'] as const) big.addEventListener(end, () => {
      this.drag = null;
    });
    add('h2', 'display', relief);
    add('p', 'key num', relief);
    const foot = add('div', 'foot', relief), left = add('div', '', foot);
    add('dl', 'facts num', left);
    const alt = add('canvas', 'alt', left);
    alt.setAttribute('role', 'img');
    alt.setAttribute('aria-label', t('map.profile'));
    button('plate cta', foot, t('choose'), () => this.d.close());
    this.refresh();
    list.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest' });
  }

  private pick(key: MapKey): void {
    if (key !== this.d.chosen()) this.run = 0;
    this.d.choose(key);
    this.refresh();
  }

  /** Une carte vient d'être décrite, ou choisie. */
  refresh(): void {
    const { root, d } = this;
    if (!root?.isConnected) return;
    const chosen = d.chosen();
    root.querySelectorAll<HTMLElement>('.route').forEach((b) => {
      const key = b.dataset.map as MapKey, info = d.info(key), on = key === chosen;
      b.setAttribute('aria-pressed', String(on));
      if (!info) return;
      b.querySelector('.meta')!.textContent = mapLine(info);
      drawFlat(b.querySelector('canvas')!, info, on ? '#140a05' : '#c9c0b3');
    });
    const info = d.info(chosen), facts = root.querySelector<HTMLElement>('.facts')!, key = root.querySelector<HTMLElement>('.key')!;
    root.querySelector('h2')!.textContent = mapTitle(chosen);
    facts.replaceChildren();
    key.textContent = '';
    if (!info) return;
    const zoom = shapeOf(info).zoom;
    key.textContent = zoom > 1 ? t('map.zoomed').replace('{n}', String(zoom)) : t('map.true');
    const fact = (name: string, value: string, words = false): void => {
      if (!value) return;
      const one = add('div', words ? 'words' : '', facts);
      add('dt', '', one, name);
      add('dd', '', one, value);
    };
    const grounds = info.surfaces.slice(0, 3).map((s) => groundName(chosen, s.name, currentLang()) ?? t(`ground.${s.name}` as TextKey)).join(', ');
    fact(t('length'), lengthText(info));
    fact(t('climb'), `${fixed(info.climb, 0)} m`);
    fact(t('layout'), kindText(info));
    fact(t('surfaces'), grounds.charAt(0).toUpperCase() + grounds.slice(1), true);
    fact(t('tyres'), d.tyres(), true);
    this.draw();
  }

  tick(dt: number): void {
    if (!this.root?.isConnected) return;
    if (!calm.matches) {
      this.idle += dt;
      if (!this.drag && this.idle > 2.5) this.angle += 0.09 * dt;
      this.run = (this.run + dt / 26) % 1;
    }
    this.draw();
  }

  private draw(): void {
    const info = this.d.info(this.d.chosen()), root = this.root!;
    if (!info) return;
    const s = shapeOf(info), n = s.main.length, last = s.closed ? n : n - 1;
    const share = (p: Point): number => (s.rise > 1 ? (p[2] - s.z0) / s.rise : 0.5);
    let k = 1;
    const at = this.run * s.total;
    while (k < n - 1 && s.at[k] < at) k++;
    const f = (at - s.at[k - 1]) / (s.at[k] - s.at[k - 1] || 1), here = s.main[k - 1].map((v, i) => v + (s.main[k][i] - v) * f) as unknown as Point;
    this.drawRelief(root.querySelector<HTMLCanvasElement>('.big')!, s, last, share, here);
    const p = fit(root.querySelector<HTMLCanvasElement>('.alt')!);
    if (!p) return;
    // Le profil : l'altitude le long du tracé. Une carte plate reste plate.
    const { g, w, h } = p, X = (d: number): number => 2 + ((w - 4) * d) / s.total, Y = (z: number): number => h - 6 - (h - 14) * (s.rise > 1 ? ((z - s.z0) / s.rise) * Math.min(1, s.rise / 40) : 0.2);
    g.fillStyle = '#1f1a16';
    g.beginPath();
    g.moveTo(X(0), h);
    s.main.forEach((q, i) => g.lineTo(X(s.at[i]), Y(q[2])));
    g.lineTo(X(s.total), h);
    g.fill();
    g.lineWidth = 2.5;
    for (let i = 1; i < n; i++) {
      g.strokeStyle = height(share(s.main[i]));
      g.beginPath();
      g.moveTo(X(s.at[i - 1]), Y(s.main[i - 1][2]));
      g.lineTo(X(s.at[i]), Y(s.main[i][2]));
      g.stroke();
    }
    g.fillStyle = '#fff';
    g.beginPath();
    g.arc(X(at), Y(here[2]), 4.5, 0, 7);
    g.fill();
  }

  private drawRelief(canvas: HTMLCanvasElement, s: Shape, last: number, share: (p: Point) => number, here: Point): void {
    const f = fit(canvas);
    if (!f) return;
    const { g, w, h } = f, cos = Math.cos(this.angle), sin = Math.sin(this.angle), tilt = 0.5, small = w < 600, n = s.main.length;
    const top = s.rise * s.zoom, k = Math.min((w * (small ? 0.44 : 0.43)) / s.span, (h * (small ? 0.8 : 0.74)) / (2 * s.span * tilt + top * 0.86)), oy = h * (small ? 0.56 : 0.55) + top * k * 0.43;
    const P = (x: number, y: number, z: number): [number, number] => [w / 2 + ((x - s.cx) * cos - (y - s.cy) * sin) * k, oy - ((x - s.cx) * sin + (y - s.cy) * cos) * k * tilt - (z - s.z0) * s.zoom * k * 0.86];
    const line = (points: Point[], closed: boolean, flat: boolean): void => {
      g.beginPath();
      for (const [x, y, z] of points) g.lineTo(...P(x, y, flat ? s.z0 : z));
      if (closed) g.closePath();
      g.stroke();
    };
    // L'ombre au sol, les autres routes, puis le rideau et le tracé, du fond vers l'œil.
    g.lineWidth = 1.5;
    g.strokeStyle = 'rgb(239 233 223 / 13%)';
    line(s.main, s.closed, true);
    g.strokeStyle = 'rgb(239 233 223 / 32%)';
    for (const r of s.others) line(r.points, r.closed, false);
    const order = Array.from({ length: last }, (_, i) => ({ i, y: P(s.main[i][0], s.main[i][1], s.z0)[1] })).sort((a, b) => a.y - b.y);
    g.lineWidth = small ? 3 : 4.5;
    for (const { i } of order) {
      const a = s.main[i], b = s.main[(i + 1) % n], A = P(...a), B = P(...b), color = height((share(a) + share(b)) / 2);
      g.globalAlpha = 0.1;
      g.fillStyle = color;
      g.beginPath();
      g.moveTo(...A);
      g.lineTo(...B);
      g.lineTo(...P(b[0], b[1], s.z0));
      g.lineTo(...P(a[0], a[1], s.z0));
      g.fill();
      g.globalAlpha = 1;
      g.strokeStyle = color;
      g.beginPath();
      g.moveTo(...A);
      g.lineTo(...B);
      g.stroke();
    }
    // Le départ, et le point qui parcourt le tracé.
    const start = P(...s.main[0]), q = P(...here);
    g.fillStyle = '#efe9df';
    g.fillRect(start[0] - 1, start[1] - 17, 2, 17);
    g.fillRect(start[0] + 1, start[1] - 17, 11, 7);
    g.fillStyle = 'rgb(255 226 170 / 22%)';
    g.beginPath();
    g.arc(q[0], q[1], 11, 0, 7);
    g.fill();
    g.fillStyle = '#fff';
    g.beginPath();
    g.arc(q[0], q[1], 5, 0, 7);
    g.fill();
  }
}
