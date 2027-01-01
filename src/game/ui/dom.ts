// Ce que partagent les écrans du jeu : créer un élément, préparer un canevas, la couleur d'une chaleur.

export function add<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent: HTMLElement | null, text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  parent?.append(e);
  return e;
}

/** Un bouton. `pressed` : celui d'un choix, tenu ou non. */
export function button(cls: string, parent: HTMLElement | null, text: string, click: (e: MouseEvent) => void, pressed?: boolean): HTMLButtonElement {
  const b = add('button', cls, parent, text);
  b.type = 'button';
  if (pressed !== undefined) b.setAttribute('aria-pressed', String(pressed));
  b.addEventListener('click', click);
  return b;
}

/** Le contexte d'un canevas à la taille qu'il a dans la page, effacé, en points de la page ; nul s'il ne se voit pas. */
export function fit(canvas: HTMLCanvasElement): { g: CanvasRenderingContext2D; w: number; h: number } | null {
  const w = canvas.clientWidth, h = canvas.clientHeight, dpr = Math.min(devicePixelRatio, 2);
  if (w < 2 || h < 2) return null;
  const W = Math.round(w * dpr), H = Math.round(h * dpr);
  if (canvas.width !== W || canvas.height !== H) {
    canvas.width = W;
    canvas.height = H;
  }
  const g = canvas.getContext('2d')!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  g.lineJoin = g.lineCap = 'round';
  return { g, w, h };
}

type Stop = readonly [number, readonly [number, number, number]];
function ramp(stops: readonly Stop[], v: number): string {
  let i = 1;
  while (i < stops.length - 1 && v > stops[i][0]) i++;
  const [a, p] = stops[i - 1], [b, q] = stops[i], s = Math.min(Math.max((v - a) / (b - a), 0), 1);
  return `rgb(${p.map((x, k) => Math.round(x + (q[k] - x) * s)).join(' ')})`;
}
/** La couleur d'un métal chaud (°C), celle du simulateur : gris, rouge sombre, orange, presque blanc. */
const HEAT: readonly Stop[] = [[80, [138, 128, 117]], [350, [122, 30, 16]], [550, [196, 52, 16]], [750, [255, 106, 26]], [900, [255, 170, 66]], [1000, [255, 226, 170]]];
export const heat = (celsius: number): string => ramp(HEAT, celsius);
/** La même échelle pour une altitude, du plus bas (0) au plus haut (1). */
const HEIGHT: readonly Stop[] = [[0, [138, 128, 117]], [0.45, [214, 78, 26]], [0.8, [255, 138, 44]], [1, [255, 226, 170]]];
export const height = (share: number): string => ramp(HEIGHT, share);

export const calm = matchMedia('(prefers-reduced-motion: reduce)');
