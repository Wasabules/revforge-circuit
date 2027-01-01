// L'affichage en course : régime, rapport, vitesse, chronomètre, écart, mini-carte, forces des pneus. Chaque chiffre est lu dans la simulation.
import { GROUNDS, STATE_FLAGS } from '#revforge';
import type { GameMap } from '../../maps/types.ts';
import { isTwoWheeler, type CarPhysics } from '../../cars/physics.ts';
import { CAR, HEAD, WHEEL, carAt, wheelAt } from '../sim/protocol.ts';
import { add, heat } from './dom.ts';
import { currentLang, fixed, lapTime, signed, t, type TextKey } from './i18n.ts';
import { keyName } from './keys.ts';
import type { Command } from '../bindings.ts';
import { horses } from './tuning.ts';

/** Ce qu'on montre : l'essentiel ; tout ; rien, pour regarder. Ce que le jeu doit dire (calé, sens interdit) passe toujours. */
export const LEVELS = ['essential', 'full', 'none'] as const;
export type HudLevel = (typeof LEVELS)[number];

const DISPLAY = '"Big Shoulders Display", "Arial Narrow", sans-serif', BODY = '"Inter Tight", system-ui, sans-serif';
const CREAM = '#efe9df', DIM = '#c9c0b3', HOT = '#ff6a1a', RED = '#ef5350', PLATE = 'rgb(12 10 9 / 74%)', TRACK = 'rgb(239 233 223 / 17%)';

/** N'écrit que ce qui change. */
function put(e: HTMLElement, text: string): void {
  if (e.textContent !== text) e.textContent = text;
}

/** À l'arrêt, frein et accélérateur tenus, sur une voiture qui a un launch control : il tient le régime jusqu'à ce que le frein parte. */
function launching(v: Float64Array, o: number, physics: CarPhysics): boolean {
  return physics.preset.launchRpm !== undefined && Math.abs(v[o + CAR.speed]) < 1 && v[o + CAR.throttle] > 0.8 && v[o + CAR.brake] > 0.3;
}

export interface HudState {
  camera: TextKey;
  wheel: number | null;
  bike: boolean;
  mode: TextKey;
  slow: boolean;
  /** L'embrayage au pied attend le joueur. */
  clutch: boolean;
  forces: boolean;
  touch: boolean;
}

/** Un canevas de l'affichage : sa taille dans la page se relit quand la fenêtre change, pas à chaque image. */
interface Surface { canvas: HTMLCanvasElement; g: CanvasRenderingContext2D; w: number; h: number }

export class Hud {
  readonly root: HTMLElement;
  private readonly dial: Surface;
  private readonly minimap: Surface;
  private readonly overlay: HTMLCanvasElement;
  private readonly lap: HTMLElement;
  private readonly lapLabel: HTMLElement;
  private readonly time: HTMLElement;
  private readonly best: HTMLElement;
  private readonly last: HTMLElement;
  private readonly delta: HTMLElement;
  private readonly bar: HTMLElement;
  private readonly sector: HTMLElement;
  private readonly gate: HTMLElement;
  private readonly gap: HTMLElement;
  private readonly lights: Record<'abs' | 'traction' | 'stability', HTMLElement>;
  private readonly figures: Record<'revs' | 'power' | 'torque' | 'water' | 'oil' | 'box', HTMLElement>;
  private readonly tyres: HTMLElement[];
  private readonly grip: HTMLElement;
  private readonly notice: HTMLElement;
  private readonly camera: HTMLElement;
  private readonly hint: HTMLElement;
  private readonly levelName: HTMLElement;
  private readonly hintKey: HTMLElement;
  private readonly trail: { x: number; y: number }[] = [];
  private map: GameMap | null = null;
  private path: { base: HTMLCanvasElement; scale: number; x: number; y: number } | null = null;
  private message = { text: '', until: 0 };
  private last66 = 0;
  private cameraUntil = 0;
  private hintUntil = performance.now() + 9000;
  private shownCamera = '';
  private shownLevel: HudLevel;
  private readonly measure = (): void => {
    for (const s of [this.dial, this.minimap]) {
      const dpr = Math.min(devicePixelRatio, 2);
      s.w = s.canvas.clientWidth;
      s.h = s.canvas.clientHeight;
      s.canvas.width = Math.round(s.w * dpr);
      s.canvas.height = Math.round(s.h * dpr);
      s.g.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    if (this.map) this.trace(this.map);
  };

  /** `key` : la touche ou le bouton d'une commande, sur ce que le joueur a en main. */
  constructor(parent: HTMLElement, level: HudLevel, private readonly key: (command: Command) => string) {
    const root = this.root = add('div', 'hud', parent);
    const surface = (cls: string, label: string): Surface => {
      const canvas = add('canvas', cls, root);
      canvas.setAttribute('role', 'img');
      canvas.setAttribute('aria-label', label);
      return { canvas, g: canvas.getContext('2d')!, w: 0, h: 0 };
    };
    const lap = this.lap = add('div', 'lap num', root);
    this.lapLabel = add('span', 'label', lap);
    const line = add('div', 'clock', lap);
    this.time = add('strong', 'time', line);
    this.delta = add('span', 'delta', line);
    this.bar = add('i', '', add('div', 'deltabar', lap));
    const times = add('div', 'times', lap);
    this.best = add('span', '', times);
    this.last = add('span', '', times);
    this.sector = add('div', 'sector plate num', root);
    this.gate = add('span', '', this.sector);
    this.gap = add('strong', '', this.sector);
    const full = add('div', 'full plate num', root), list = add('dl', '', full);
    this.figures = Object.fromEntries((['revs', 'power', 'torque', 'water', 'oil', 'box'] as const).map((key) => {
      add('dt', '', list, t(key === 'power' ? 'power' : key === 'torque' ? 'tune.torque' : `hud.${key}`));
      return [key, add('dd', '', list)];
    })) as Hud['figures'];
    this.grip = add('div', 'tyres', full);
    add('p', '', this.grip, t('hud.grip'));
    this.tyres = [0, 1, 2, 3].map(() => add('i', '', this.grip));
    this.minimap = surface('mini', t('hud.map'));
    const lights = add('div', 'aids', root);
    this.lights = { abs: add('span', '', lights, 'ABS'), traction: add('span', '', lights, t('hud.traction')), stability: add('span', '', lights, 'ESP') };
    this.dial = surface('dial', t('hud.dial'));
    this.notice = add('div', 'notice plate', root);
    this.notice.setAttribute('role', 'status');
    this.camera = add('div', 'camname', root);
    const hint = this.hint = add('div', 'hint', root);
    this.hintKey = add('kbd', '', hint);
    hint.append(` ${t('hud.level')} : `);
    this.levelName = add('span', '', hint);
    add('kbd', 'next', hint, keyName('Escape'));
    hint.append(` ${t('key.pause')}`);
    this.overlay = add('canvas', 'forces', root);
    this.shownLevel = level;
    this.show(level, 9);
    addEventListener('resize', this.measure);
    this.measure();
  }

  /** Essentiel, complet ou rien ; le rappel de la touche se montre un instant. */
  show(level: HudLevel, seconds = 3): void {
    this.shownLevel = level;
    this.root.dataset.level = level;
    this.levelName.textContent = t(`hud.${level}`);
    this.hintKey.textContent = this.key('display');
    this.hintUntil = performance.now() + 1000 * seconds;
    this.measure();
  }

  dispose(): void {
    removeEventListener('resize', this.measure);
    this.root.remove();
  }

  say(text: string, seconds = 2.5): void {
    this.message = { text, until: performance.now() + 1000 * seconds };
  }

  /** La mini-carte : les tracés de la carte, une fois pour toutes. */
  setMap(map: GameMap): void {
    this.map = map;
    this.trace(map);
  }

  private trace(map: GameMap): void {
    const { w: size, canvas } = this.minimap;
    this.path = null;
    if (size < 2) return;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const r of map.routes) for (const p of r.line) {
      x0 = Math.min(x0, p[0]);
      x1 = Math.max(x1, p[0]);
      y0 = Math.min(y0, p[1]);
      y1 = Math.max(y1, p[1]);
    }
    if (!(x1 > x0)) ({ x0, x1, y0, y1 } = map.bounds);
    const scale = (size - 24) / Math.max(x1 - x0, y1 - y0, 1), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const base = document.createElement('canvas'), dpr = canvas.width / size;
    base.width = canvas.width;
    base.height = canvas.height;
    const g = base.getContext('2d')!;
    g.scale(dpr, dpr);
    const X = (x: number): number => size / 2 + (x - cx) * scale, Y = (y: number): number => size / 2 - (y - cy) * scale;
    g.lineJoin = g.lineCap = 'round';
    // Les autres routes dessous, la principale par-dessus.
    for (const [i, r] of [...map.routes.entries()].reverse()) {
      const draw = (wide: number, style: string): void => {
        g.lineWidth = wide;
        g.strokeStyle = style;
        g.beginPath();
        for (const p of r.line) g.lineTo(X(p[0]), Y(p[1]));
        if (r.closed) g.closePath();
        g.stroke();
      };
      draw(i === 0 ? 8 : 4, 'rgb(12 10 9 / 55%)');
      draw(i === 0 ? 3.5 : 1.5, i === 0 ? CREAM : 'rgb(239 233 223 / 42%)');
      if (i > 0) continue;
      for (const [k, at] of r.gates.entries()) {
        const p = r.line[at], q = r.line[(at + 1) % r.line.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
        const nx = -(q[1] - p[1]) / l, ny = (q[0] - p[0]) / l;
        g.lineWidth = k === 0 ? 3 : 1.5;
        g.strokeStyle = k === 0 ? HOT : 'rgb(239 233 223 / 75%)';
        g.beginPath();
        g.moveTo(X(p[0]) - nx * 6, Y(p[1]) + ny * 6);
        g.lineTo(X(p[0]) + nx * 6, Y(p[1]) - ny * 6);
        g.stroke();
      }
    }
    this.path = { base, scale: scale * dpr, x: (size / 2 - cx * scale) * dpr, y: (size / 2 + cy * scale) * dpr };
  }

  /** Deux poulies n'ont pas de rapports : des galets n'en montrent jamais, une courroie commandée seulement quand on les choisit ou qu'elle les simule. */
  private steps(p: CarPhysics, manual: boolean, mode: TextKey): boolean {
    return p.preset.boxKind === 'rollers' ? false : p.preset.boxKind === 'cvt' ? manual || (mode !== 'mode.normal' && mode !== 'mode.eco') : true;
  }

  update(v: Float64Array, physics: CarPhysics, state: HudState, now: number): void {
    const none = this.shownLevel === 'none', o = carAt(0);
    const gear = v[o + CAR.gear], manual = v[o + CAR.manual] > 0;
    if (!none) this.drawDial(v, state.bike, v[o + CAR.reversing] > 0 || gear < 0 ? 'R' : gear === 0 ? 'N' : this.steps(physics, manual, state.mode) ? String(gear) : 'D');
    if (now - this.last66 < 50) return;
    this.last66 = now;
    const aids = v[o + CAR.aids];
    this.lights.abs.classList.toggle('on', (aids & 1) !== 0);
    this.lights.traction.classList.toggle('on', (aids & 2) !== 0);
    this.lights.stability.classList.toggle('on', state.bike ? v[o + CAR.held] !== 0 : (aids & 4) !== 0);
    put(this.lights.stability, state.bike ? t('hud.lift') : 'ESP');
    this.drawLap(v);
    const flags = v[o + CAR.flags];
    let notice = '';
    if (launching(v, o, physics)) notice = t('hud.launchHeld');
    else if (now < this.message.until) notice = this.message.text;
    else if (v[o + CAR.roof] > 0.6) notice = state.bike ? t('hud.fallen') : t('hud.roof').replace('{key}', this.key('rescue'));
    else if ((flags & STATE_FLAGS.stalled) !== 0) notice = t('hud.stalled').replace('{key}', this.key('crank'));
    else if (state.clutch) notice = t('hud.clutch').replace('{key}', this.key('clutch'));
    else if (v[HEAD.wrongWay] > 0) notice = t('hud.wrong');
    else if (state.slow) notice = t('hud.slow');
    put(this.notice, notice);
    this.notice.hidden = notice === '';
    const camera = state.wheel === null ? t(state.camera) : `${t(state.camera)}, ${t((state.bike ? (state.wheel < 2 ? 'wheel.front' : 'wheel.rear') : `wheel.${state.wheel}`) as TextKey)}`;
    if (camera !== this.shownCamera) {
      this.shownCamera = camera;
      this.cameraUntil = now + 1800;
      put(this.camera, camera);
    }
    this.camera.classList.toggle('on', now < this.cameraUntil);
    this.hint.classList.toggle('on', !state.touch && now < this.hintUntil && now >= this.cameraUntil);
    this.root.classList.toggle('inspect', state.forces);
    this.overlay.hidden = !state.forces;
    if (state.forces) this.drawForces(v, physics);
    if (none) return;
    this.drawMinimap(v);
    if (this.shownLevel === 'full' && !state.forces) this.drawFull(v, state, manual);
  }

  private drawLap(v: Float64Array): void {
    const state = v[HEAD.lapState];
    this.lap.hidden = state < 0;
    const fresh = v[HEAD.sectorAt] < 4 && state > 0 && Number.isFinite(v[HEAD.sectorDelta]);
    this.sector.classList.toggle('on', fresh);
    if (state < 0) return;
    put(this.lapLabel, state === 0 ? t('hud.start') : state === 2 ? t('hud.finish') : `${t('hud.lap')} ${v[HEAD.laps] + 1}`);
    put(this.time, state === 0 ? '0:00.0' : lapTime(v[HEAD.lapTime], state === 2 ? 3 : 1));
    put(this.best, `${t('hud.best')} ${lapTime(v[HEAD.bestLap])}`);
    put(this.last, `${t('hud.last')} ${lapTime(v[HEAD.lastLap])}`);
    const d = v[HEAD.delta], known = state === 1 && Number.isFinite(d);
    this.delta.classList.toggle('faster', known && d < 0);
    put(this.delta, known ? signed(d, 2) : '');
    this.bar.parentElement!.classList.toggle('on', known);
    this.bar.style.transform = known ? `translateX(${d < 0 ? -100 : 0}%) scaleX(${Math.min(Math.abs(d), 2) / 2})` : 'scaleX(0)';
    this.bar.style.transformOrigin = d < 0 ? '100% 50%' : '0 50%';
    this.bar.classList.toggle('faster', d < 0);
    if (!fresh) return;
    const s = v[HEAD.sector];
    put(this.gate, s === 0 ? t('hud.lap') : `${t('hud.gate')} ${s}`);
    put(this.gap, signed(v[HEAD.sectorDelta], 3));
    this.sector.classList.toggle('faster', v[HEAD.sectorDelta] < 0);
  }

  /** Le détail : ce que donne le moteur, ses températures, et ce que chaque pneu donne de son adhérence. */
  private drawFull(v: Float64Array, state: HudState, manual: boolean): void {
    const o = carAt(0), f = this.figures;
    put(f.revs, `${fixed(Math.round(v[o + CAR.rpm] / 10) * 10, 0)} ${t('hud.rpm')}`);
    put(f.power, horses(Math.max(0, v[o + CAR.powerKw]), currentLang()));
    put(f.torque, `${fixed(v[o + CAR.torqueNm], 0)} Nm`);
    put(f.water, `${fixed(v[o + CAR.coolantC], 0)} °C`);
    put(f.oil, `${fixed(v[o + CAR.oilC], 0)} °C`);
    put(f.box, manual ? t('gearbox.manual') : t(state.mode));
    this.grip.classList.toggle('two', state.bike);
    this.tyres.forEach((e, i) => {
      const used = Math.min(Math.max(v[wheelAt(0, i) + WHEEL.gripUsed], 0), 1);
      e.style.setProperty('--v', used.toFixed(2));
      e.classList.toggle('over', used > 0.97);
    });
  }

  /** Le compte-tours : un arc à la chaleur du régime, le rapport au centre, la vitesse dessous, les pédales de chaque côté. */
  private drawDial(v: Float64Array, bike: boolean, gear: string): void {
    const { g, w, h } = this.dial;
    if (w < 2) return;
    g.clearRect(0, 0, w, h);
    const o = carAt(0), rpm = v[o + CAR.rpm], red = v[o + CAR.redlineRpm] || 7000, top = Math.ceil((red * 1.06) / 1000) * 1000, over = rpm > 0.965 * red;
    const u = w / 300, cx = w / 2, cy = 150 * u, R = 128 * u, a0 = 0.79 * Math.PI, a1 = 2.21 * Math.PI;
    const at = (n: number): number => a0 + (a1 - a0) * Math.min(Math.max(n / top, 0), 1);
    const arc = (from: number, to: number, color: string, wide: number, r = R): void => {
      g.strokeStyle = color;
      g.lineWidth = wide * u;
      g.beginPath();
      g.arc(cx, cy, r, from, to);
      g.stroke();
    };
    g.lineCap = 'butt';
    g.fillStyle = PLATE;
    g.beginPath();
    g.arc(cx, cy, R + 13 * u, 0, 7);
    g.fill();
    arc(a0, a1, TRACK, 17);
    arc(at(red), a1, 'rgb(239 83 80 / 85%)', 5, R - 6 * u);
    arc(a0, at(rpm), over ? RED : heat(400 + (560 * rpm) / red), 17);
    const a = at(rpm), cos = Math.cos(a), sin = Math.sin(a);
    g.strokeStyle = '#fff';
    g.lineWidth = 4 * u;
    g.beginPath();
    g.moveTo(cx + cos * (R - 12 * u), cy + sin * (R - 12 * u));
    g.lineTo(cx + cos * (R + 11 * u), cy + sin * (R + 11 * u));
    g.stroke();
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `600 ${13 * u}px ${BODY}`;
    // Un moteur de moto ou de Formule 1 monte à 15 000 ou 19 000 tr/min : un chiffre sur deux.
    for (let n = 0; n <= top; n += top > 11000 ? 2000 : 1000) {
      g.fillStyle = n >= red ? '#ff8f8c' : DIM;
      g.fillText(String(n / 1000), cx + Math.cos(at(n)) * (R - 25 * u), cy + Math.sin(at(n)) * (R - 25 * u));
    }
    g.fillStyle = over ? '#ff8f8c' : '#fff';
    g.font = `800 ${112 * u}px ${DISPLAY}`;
    g.fillText(gear, cx, cy - 12 * u);
    g.fillStyle = '#fff';
    g.font = `700 ${47 * u}px ${DISPLAY}`;
    g.fillText(fixed(Math.floor(Math.abs(v[o + CAR.speed]) * 3.6 + 0.5), 0), cx, cy + 66 * u);
    g.fillStyle = DIM;
    g.font = `400 ${13 * u}px ${BODY}`;
    g.fillText(t('hud.kmh'), cx, cy + 95 * u);
    const pedal = (side: number, value: number, color: string): void => {
      const x = cx + side * 72 * u - 3 * u, y = cy - 40 * u, tall = 74 * u, p = Math.min(Math.max(value, 0), 1);
      g.fillStyle = TRACK;
      g.fillRect(x, y, 6 * u, tall);
      g.fillStyle = color;
      g.fillRect(x, y + tall * (1 - p), 6 * u, tall * p);
    };
    pedal(-1, v[o + CAR.brake], RED);
    pedal(1, v[o + CAR.throttle], CREAM);
    if (bike) this.drawLean(g, cx, cy, R, u, v[o + CAR.lean], v[o + CAR.leanLimit]);
  }

  /** L'inclinaison d'une moto, dans l'ouverture du compte-tours : ce que tiennent ses pneus, et où elle en est. */
  private drawLean(g: CanvasRenderingContext2D, cx: number, cy: number, r: number, u: number, lean: number, limit: number): void {
    const down = Math.PI / 2, wide = 0.68, at = (a: number): number => down - Math.min(Math.max(a, -1.1), 1.1) * (wide / 1.1);
    g.lineWidth = 7 * u;
    g.strokeStyle = TRACK;
    g.beginPath();
    g.arc(cx, cy, r, down - wide, down + wide);
    g.stroke();
    g.strokeStyle = Math.abs(lean) > limit + 0.05 ? RED : Math.abs(lean) > 0.9 * limit ? HOT : CREAM;
    g.beginPath();
    // Vue de derrière : penchée à gauche, l'aiguille va à gauche.
    g.arc(cx, cy, r, Math.min(down, at(lean)), Math.max(down, at(lean)));
    g.stroke();
    g.strokeStyle = HOT;
    g.lineWidth = 2 * u;
    for (const s of [-1, 1]) {
      const a = at(s * limit), cos = Math.cos(a), sin = Math.sin(a);
      g.beginPath();
      g.moveTo(cx + cos * (r - 8 * u), cy + sin * (r - 8 * u));
      g.lineTo(cx + cos * (r + 8 * u), cy + sin * (r + 8 * u));
      g.stroke();
    }
    g.fillStyle = CREAM;
    g.font = `600 ${13 * u}px ${BODY}`;
    g.fillText(`${fixed((Math.abs(lean) * 180) / Math.PI, 0)}°`, cx, cy + r - 15 * u);
  }

  private drawMinimap(v: Float64Array): void {
    const p = this.path, { g, canvas, w } = this.minimap;
    if (!p) return;
    const dpr = canvas.width / w;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, canvas.width, canvas.height);
    g.drawImage(p.base, 0, 0);
    for (let k = v[HEAD.cars] - 1; k >= 0; k--) {
      const o = carAt(k), x = p.x + v[o] * p.scale, y = p.y - v[o + 1] * p.scale;
      g.fillStyle = '#0c0a09';
      g.beginPath();
      g.arc(x, y, (k === 0 ? 7 : 5) * dpr, 0, 2 * Math.PI);
      g.fill();
      g.fillStyle = k === 0 ? HOT : '#fff';
      g.beginPath();
      g.arc(x, y, (k === 0 ? 5 : 3) * dpr, 0, 2 * Math.PI);
      g.fill();
    }
  }

  /** Les quatre pneus : leur ellipse d'adhérence et leur force, leur charge, leur débattement ; et le diagramme g-g. */
  private drawForces(v: Float64Array, physics: CarPhysics): void {
    const c = this.overlay, W = 330, H = 392, dpr = Math.min(devicePixelRatio, 2);
    if (c.width !== W * dpr) {
      c.width = W * dpr;
      c.height = H * dpr;
      c.style.width = `${W}px`;
      c.style.height = `${H}px`;
    }
    const g = c.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    g.fillStyle = 'rgb(12 10 9 / 78%)';
    g.fillRect(0, 0, W, H);
    const o = carAt(0);
    const font = (px: number, weight = 400): string => `${weight} ${px}px ${BODY}`;
    const bike = isTwoWheeler(physics.body);
    let total = 0;
    for (let i = 0; i < 4; i++) total += v[wheelAt(0, i) + WHEEL.load] * (bike ? 0.5 : 1);
    for (let i = 0; i < 4; i += bike ? 2 : 1) {
      const w = wheelAt(0, i);
      const x = 16 + (bike ? 78 : (i % 2) * 156), y = 14 + Math.floor(i / 2) * 136;
      const cx = x + 52, cy = y + 52, R = 46;
      const px = v[w + WHEEL.peakX], py = v[w + WHEEL.peakY];
      const used = v[w + WHEEL.gripUsed], load = v[w + WHEEL.load];
      const contact = v[w + WHEEL.contact] > 0;
      // Le rayon suit la charge : un pneu délesté a un petit cercle, vraiment.
      const rScale = R * Math.min(1, Math.max(0.12, Math.sqrt(Math.max(load, 0) / Math.max(total * 0.5, 1))));
      g.fillStyle = 'rgb(239 233 223 / 9%)';
      g.beginPath();
      g.arc(cx, cy, R, 0, 2 * Math.PI);
      g.fill();
      if (contact) {
        g.lineWidth = used >= 1 ? 2.6 : 1.4;
        g.strokeStyle = used >= 1 ? HOT : 'rgb(239 233 223 / 65%)';
        g.beginPath();
        g.ellipse(cx, cy, rScale, Math.min(rScale * Math.min(1.2, px > 0 && py > 0 ? px / py : 1), R), 0, 0, 2 * Math.PI);
        g.stroke();
        const fx = px > 0 ? v[w + WHEEL.fx] / px : 0, fy = py > 0 ? v[w + WHEEL.fy] / py : 0;
        // La force du pneu sur la voiture : vers l'avant en haut, vers la gauche à gauche.
        const ex = cx - fy * rScale, ey = cy - fx * rScale;
        g.strokeStyle = used >= 1 ? HOT : CREAM;
        g.lineWidth = 3;
        g.lineCap = 'round';
        g.beginPath();
        g.moveTo(cx, cy);
        g.lineTo(ex, ey);
        g.stroke();
        g.fillStyle = g.strokeStyle;
        g.beginPath();
        g.arc(ex, ey, 3.4, 0, 2 * Math.PI);
        g.fill();
      }
      // Le débattement : une règle, l'équilibre au milieu, les butées aux bouts.
      const axle = i < 2 ? 0 : 1;
      const bump = physics.bump[axle], rebound = physics.rebound[axle], travel = v[w + WHEEL.travel];
      const bx = x + 108, by = y + 8, bh = 88;
      g.fillStyle = 'rgb(239 233 223 / 9%)';
      g.fillRect(bx, by, 6, bh);
      const mid = by + bh * (bump / (bump + rebound));
      const ty = mid - (bh * travel) / (bump + rebound);
      g.fillStyle = travel > bump * 0.75 || travel < -rebound * 0.8 ? HOT : CREAM;
      g.fillRect(bx - 2, Math.min(Math.max(ty, by), by + bh) - 2, 10, 4);
      g.fillStyle = 'rgb(239 233 223 / 40%)';
      g.fillRect(bx - 1, mid - 0.5, 8, 1);
      g.fillStyle = 'rgb(239 233 223 / 90%)';
      g.font = font(11, 600);
      g.textAlign = 'left';
      g.textBaseline = 'alphabetic';
      g.fillText(`${fixed(load / 1000, 2)} ${t('ov.kn')}`, x + 4, y + 114);
      g.fillStyle = 'rgb(239 233 223 / 60%)';
      g.fillText(`${fixed(travel * 1000, 0)} ${t('ov.mm')}`, x + 62, y + 114);
      g.fillText(contact ? t(`ground.${GROUNDS[v[w + WHEEL.surface]]}` as TextKey) : '—', x + 4, y + 127);
    }
    // g-g : l'accélération de la caisse dans son plan.
    const q = [v[o + CAR.orientation], v[o + CAR.orientation + 1], v[o + CAR.orientation + 2], v[o + CAR.orientation + 3]];
    const fxw = 1 - 2 * (q[2] * q[2] + q[3] * q[3]), fyw = 2 * (q[1] * q[2] + q[0] * q[3]);
    const n = Math.hypot(fxw, fyw) || 1;
    const ax = v[o + CAR.acceleration], ay = v[o + CAR.acceleration + 1];
    const along = (ax * fxw + ay * fyw) / n / 9.81, across = (-ax * fyw + ay * fxw) / n / 9.81;
    this.trail.push({ x: across, y: along });
    if (this.trail.length > 50) this.trail.shift();
    const cx = 68, cy = 338, R = 46;
    g.fillStyle = 'rgb(239 233 223 / 9%)';
    g.beginPath();
    g.arc(cx, cy, R, 0, 2 * Math.PI);
    g.fill();
    g.strokeStyle = 'rgb(239 233 223 / 28%)';
    g.lineWidth = 1;
    for (const k of [0.5, 1]) {
      g.beginPath();
      g.arc(cx, cy, (R * k) / 1.5, 0, 2 * Math.PI);
      g.stroke();
    }
    g.strokeStyle = 'rgb(255 106 26 / 55%)';
    g.beginPath();
    this.trail.forEach((p, k) => {
      const X = cx - (p.x * R) / 1.5, Y = cy - (p.y * R) / 1.5;
      if (k) g.lineTo(X, Y);
      else g.moveTo(X, Y);
    });
    g.stroke();
    g.fillStyle = HOT;
    g.beginPath();
    g.arc(cx - (across * R) / 1.5, cy - (along * R) / 1.5, 4, 0, 2 * Math.PI);
    g.fill();
    g.fillStyle = 'rgb(239 233 223 / 85%)';
    g.font = font(12, 600);
    g.fillText(`${signed(along, 2)} g`, 128, 326);
    g.fillText(`${signed(across, 2)} g`, 128, 344);
    g.fillStyle = 'rgb(239 233 223 / 60%)';
    g.font = font(11);
    g.fillText(`${fixed((v[o + CAR.sideslip] * 180) / Math.PI, 1)}°  ${fixed(v[o + CAR.steeringTorque], 1)} N·m`, 128, 362);
    g.fillText(`${fixed(v[o + CAR.rpm], 0)} ${t('hud.rpm')}  ${fixed(v[o + CAR.torqueNm], 0)} N·m`, 128, 378);
  }
}
