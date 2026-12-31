// Le tableau de bord : régime, rapport, vitesse, chronomètre, écart, mini-carte, forces des pneus. Chaque chiffre est lu dans la simulation.
import { GROUNDS, STATE_FLAGS } from '#revforge';
import type { GameMap } from '../../maps/types.ts';
import { isTwoWheeler, type CarPhysics } from '../../cars/physics.ts';
import { CAR, HEAD, WHEEL, carAt, wheelAt } from '../sim/protocol.ts';
import { fixed, lapTime, signed, t, type TextKey } from './i18n.ts';

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent?: HTMLElement, text = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  e.className = cls;
  if (text) e.textContent = text;
  parent?.append(e);
  return e;
};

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
  forces: boolean;
  touch: boolean;
}

export class Hud {
  readonly root = el('div', 'hud');
  private readonly cluster: HTMLElement;
  private readonly dial: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly speed: HTMLElement;
  private readonly gear: HTMLElement;
  private readonly mode: HTMLElement;
  private readonly lights: Record<'abs' | 'traction' | 'stability', HTMLElement>;
  private readonly lap: HTMLElement;
  private readonly lapLabel: HTMLElement;
  private readonly best: HTMLElement;
  private readonly last: HTMLElement;
  private readonly delta: HTMLElement;
  private readonly bar: HTMLElement;
  private readonly sector: HTMLElement;
  private readonly notice: HTMLElement;
  private readonly camera: HTMLElement;
  private readonly minimap: HTMLCanvasElement;
  private readonly overlay: HTMLCanvasElement;
  private readonly trail: { x: number; y: number }[] = [];
  private path: { base: HTMLCanvasElement; scale: number; x: number; y: number } | null = null;
  private message = { text: '', until: 0 };
  private last66 = 0;
  private cameraUntil = 0;
  private shownCamera = '';

  constructor(parent: HTMLElement) {
    parent.append(this.root);
    const lap = el('div', 'lap', this.root);
    this.lapLabel = el('span', 'label', lap);
    this.lap = el('strong', 'time', lap);
    this.delta = el('span', 'delta', lap);
    const track = el('div', 'deltabar', lap);
    this.bar = el('i', '', track);
    const times = el('div', 'times', lap);
    this.best = el('span', '', times);
    this.last = el('span', '', times);
    this.sector = el('div', 'sector', lap);
    this.notice = el('div', 'notice', this.root);
    this.notice.setAttribute('role', 'status');
    this.camera = el('div', 'camname', this.root);
    this.minimap = el('canvas', 'minimap', this.root);
    const cluster = this.cluster = el('div', 'cluster', this.root);
    this.dial = el('canvas', 'dial', cluster);
    this.ctx = this.dial.getContext('2d')!;
    const middle = el('div', 'middle', cluster);
    this.gear = el('div', 'gear', middle);
    this.speed = el('div', 'speed', middle);
    el('div', 'unit', middle, t('hud.kmh'));
    const foot = el('div', 'foot', cluster);
    this.mode = el('span', 'shift', foot);
    this.lights = { abs: el('span', 'aid', foot, 'ABS'), traction: el('span', 'aid', foot, 'TC'), stability: el('span', 'aid', foot, 'ESP') };
    this.overlay = el('canvas', 'forces', this.root);
  }

  say(text: string, seconds = 2.5): void {
    this.message = { text, until: performance.now() + 1000 * seconds };
  }

  /** La mini-carte : les tracés de la carte, une fois pour toutes. */
  setMap(map: GameMap): void {
    const size = 168;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const r of map.routes) for (const p of r.line) {
      x0 = Math.min(x0, p[0]);
      x1 = Math.max(x1, p[0]);
      y0 = Math.min(y0, p[1]);
      y1 = Math.max(y1, p[1]);
    }
    if (!(x1 > x0)) ({ x0, x1, y0, y1 } = map.bounds);
    const scale = (size - 24) / Math.max(x1 - x0, y1 - y0, 1);
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const dpr = Math.min(devicePixelRatio, 2);
    for (const c of [this.minimap]) {
      c.width = c.height = size * dpr;
      c.style.width = c.style.height = `${size}px`;
    }
    const base = document.createElement('canvas');
    base.width = base.height = size * dpr;
    const g = base.getContext('2d')!;
    g.scale(dpr, dpr);
    const X = (x: number): number => size / 2 + (x - cx) * scale, Y = (y: number): number => size / 2 - (y - cy) * scale;
    map.routes.forEach((r, i) => {
      const draw = (w: number, style: string): void => {
        g.lineWidth = w;
        g.strokeStyle = style;
        g.lineJoin = g.lineCap = 'round';
        g.beginPath();
        r.line.forEach((p, k) => (k ? g.lineTo(X(p[0]), Y(p[1])) : g.moveTo(X(p[0]), Y(p[1]))));
        if (r.closed) g.closePath();
        g.stroke();
      };
      draw(i === 0 ? 6 : 3, 'rgba(0,0,0,.45)');
      draw(i === 0 ? 3 : 1.5, i === 0 ? '#e8e9ea' : 'rgba(232,233,234,.4)');
      if (i === 0) for (const [k, at] of r.gates.entries()) {
        const p = r.line[at], q = r.line[(at + 1) % r.line.length];
        const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
        const nx = -(q[1] - p[1]) / l, ny = (q[0] - p[0]) / l;
        g.lineWidth = k === 0 ? 3 : 1.5;
        g.strokeStyle = k === 0 ? '#f2a33c' : 'rgba(232,233,234,.75)';
        g.beginPath();
        g.moveTo(X(p[0]) - nx * 5, Y(p[1]) + ny * 5);
        g.lineTo(X(p[0]) + nx * 5, Y(p[1]) - ny * 5);
        g.stroke();
      }
    });
    this.path = { base, scale: scale * dpr, x: (size * dpr) / 2 - cx * scale * dpr, y: (size * dpr) / 2 + cy * scale * dpr };
  }

  /** Deux poulies n'ont pas de rapports : des galets n'en montrent jamais, une courroie commandée seulement quand on les choisit ou qu'elle les simule. */
  private steps(p: CarPhysics, manual: boolean, mode: TextKey): boolean {
    return p.preset.boxKind === 'rollers' ? false : p.preset.boxKind === 'cvt' ? manual || (mode !== 'mode.normal' && mode !== 'mode.eco') : true;
  }

  update(v: Float64Array, physics: CarPhysics, state: HudState, now: number): void {
    this.cluster.classList.toggle('bike', state.bike);
    this.drawDial(v, state.bike);
    if (now - this.last66 < 50) return;
    this.last66 = now;
    const o = carAt(0);
    const speed = Math.abs(v[o + CAR.speed]) * 3.6;
    put(this.speed, fixed(Math.floor(speed + 0.5), 0));
    const gear = v[o + CAR.gear], manual = v[o + CAR.manual] > 0;
    put(this.gear, v[o + CAR.reversing] > 0 || gear < 0 ? 'R' : gear === 0 ? 'N' : this.steps(physics, manual, state.mode) ? String(gear) : 'D');
    put(this.mode, manual ? t('gearbox.manual') : t(state.mode));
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
    else if (v[o + CAR.roof] > 0.6) notice = t(state.bike ? 'hud.fallen' : 'hud.roof');
    else if ((flags & STATE_FLAGS.stalled) !== 0) notice = t('hud.stalled');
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
    this.camera.classList.toggle('show', now < this.cameraUntil);
    this.drawMinimap(v);
    this.overlay.hidden = !state.forces;
    if (state.forces) this.drawForces(v, physics);
  }

  private drawLap(v: Float64Array): void {
    const state = v[HEAD.lapState];
    const box = this.lap.parentElement!;
    box.hidden = state < 0;
    if (state < 0) return;
    put(this.lapLabel, state === 0 ? t('hud.start') : state === 2 ? t('hud.finish') : `${t('hud.lap')} ${v[HEAD.laps] + 1}`);
    put(this.lap, state === 0 ? '0:00.0' : lapTime(v[HEAD.lapTime], state === 2 ? 3 : 1));
    put(this.best, `${t('hud.best')} ${lapTime(v[HEAD.bestLap])}`);
    put(this.last, `${t('hud.last')} ${lapTime(v[HEAD.lastLap])}`);
    const d = v[HEAD.delta];
    const known = state === 1 && Number.isFinite(d);
    this.delta.classList.toggle('faster', known && d < 0);
    put(this.delta, known ? signed(d, 2) : '');
    this.bar.style.transform = known ? `translateX(${d < 0 ? -100 : 0}%) scaleX(${Math.min(Math.abs(d), 2) / 2})` : 'scaleX(0)';
    this.bar.style.transformOrigin = d < 0 ? '100% 50%' : '0 50%';
    this.bar.classList.toggle('faster', d < 0);
    const s = v[HEAD.sector];
    const fresh = v[HEAD.sectorAt] < 4 && state > 0 && Number.isFinite(v[HEAD.sectorDelta]);
    put(this.sector, fresh ? `${s === 0 ? t('hud.lap') : `${t('hud.gate')} ${s}`} ${signed(v[HEAD.sectorDelta], 3)}` : '');
    this.sector.classList.toggle('faster', v[HEAD.sectorDelta] < 0);
  }

  /** Le compte-tours : un arc, la zone rouge du moteur, le régime ; les pédales aux bouts. */
  private drawDial(v: Float64Array, bike: boolean): void {
    const c = this.dial, g = this.ctx;
    const size = 250, dpr = Math.min(devicePixelRatio, 2);
    if (c.width !== size * dpr) {
      c.width = size * dpr;
      c.height = 190 * dpr;
      c.style.width = `${size}px`;
      c.style.height = '190px';
    }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, size, 190);
    const o = carAt(0);
    const rpm = v[o + CAR.rpm], red = v[o + CAR.redlineRpm] || 7000;
    const top = Math.ceil((red * 1.06) / 1000) * 1000;
    const cx = size / 2, cy = 122, r = 104;
    const a0 = Math.PI * 0.85, a1 = Math.PI * 2.15;
    const at = (n: number): number => a0 + (a1 - a0) * Math.min(Math.max(n / top, 0), 1);
    g.lineCap = 'butt';
    g.lineWidth = 9;
    g.strokeStyle = 'rgba(16,18,20,.55)';
    g.beginPath();
    g.arc(cx, cy, r, a0, a1);
    g.stroke();
    g.strokeStyle = 'rgba(226,60,44,.8)';
    g.beginPath();
    g.arc(cx, cy, r, at(red), a1);
    g.stroke();
    const near = rpm / red;
    g.strokeStyle = near > 0.965 ? '#ff5a3c' : near > 0.88 ? '#f2a33c' : '#eceded';
    g.beginPath();
    g.arc(cx, cy, r, a0, at(rpm));
    g.stroke();
    g.fillStyle = 'rgba(236,237,237,.72)';
    g.font = '11px "Inter", system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    // Un moteur de moto ou de Formule 1 monte à 15 000 ou 19 000 tr/min : un chiffre sur deux.
    for (let n = 0; n <= top; n += top > 11000 ? 2000 : 1000) {
      const a = at(n);
      g.fillText(String(n / 1000), cx + Math.cos(a) * (r - 17), cy + Math.sin(a) * (r - 17));
    }
    // L'accélérateur à droite, le frein à gauche : deux arcs fins sous l'échelle.
    const pedal = (value: number, x: number, color: string): void => {
      g.fillStyle = 'rgba(16,18,20,.55)';
      g.fillRect(x, 96, 5, 62);
      g.fillStyle = color;
      g.fillRect(x, 158 - 62 * value, 5, 62 * value);
    };
    pedal(Math.min(Math.max(v[o + CAR.brake], 0), 1), cx - 62, '#e8674a');
    pedal(Math.min(Math.max(v[o + CAR.throttle], 0), 1), cx + 57, '#d9dadb');
    if (bike) this.drawLean(g, cx, v[o + CAR.lean], v[o + CAR.leanLimit]);
  }

  /** L'inclinaison d'une moto : un arc sous le compte-tours, ce que tiennent ses pneus, et où elle en est. */
  private drawLean(g: CanvasRenderingContext2D, cx: number, lean: number, limit: number): void {
    const cy = 68, r = 108, down = Math.PI / 2, wide = 0.62, at = (a: number): number => down + Math.min(Math.max(a, -1.1), 1.1) * (wide / 1.1);
    g.lineCap = 'butt';
    g.lineWidth = 5;
    g.strokeStyle = 'rgba(16,18,20,.55)';
    g.beginPath();
    g.arc(cx, cy, r, down - wide, down + wide);
    g.stroke();
    g.strokeStyle = Math.abs(lean) > limit + 0.05 ? '#ff5a3c' : Math.abs(lean) > 0.9 * limit ? '#f2a33c' : '#eceded';
    g.beginPath();
    // Vue de derrière : penchée à gauche, l'aiguille va à gauche.
    g.arc(cx, cy, r, at(Math.min(lean, 0)), at(Math.max(lean, 0)));
    g.stroke();
    g.fillStyle = 'rgba(242,163,60,.9)';
    for (const s of [-1, 1]) {
      const a = at(s * limit);
      g.fillRect(cx + Math.cos(a) * r - 1, cy + Math.sin(a) * r - 5, 2, 10);
    }
    g.fillStyle = 'rgba(236,237,237,.9)';
    g.font = '600 12px "Inter", system-ui, sans-serif';
    g.fillText(`${fixed((Math.abs(lean) * 180) / Math.PI, 0)}°`, cx, cy + r - 11);
  }

  private drawMinimap(v: Float64Array): void {
    const p = this.path;
    if (!p) return;
    const g = this.minimap.getContext('2d')!;
    const dpr = Math.min(devicePixelRatio, 2);
    g.clearRect(0, 0, this.minimap.width, this.minimap.height);
    g.drawImage(p.base, 0, 0);
    const n = v[HEAD.cars];
    for (let k = n - 1; k >= 0; k--) {
      const o = carAt(k);
      const x = p.x + v[o] * p.scale, y = p.y - v[o + 1] * p.scale;
      g.fillStyle = k === 0 ? '#f2a33c' : '#8fa3b8';
      g.beginPath();
      g.arc(x, y, (k === 0 ? 4.5 : 3) * dpr, 0, 2 * Math.PI);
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
    g.fillStyle = 'rgba(20,22,25,.58)';
    g.beginPath();
    g.roundRect(0, 0, W, H, 10);
    g.fill();
    const o = carAt(0);
    const font = (px: number, weight = 400): string => `${weight} ${px}px "Inter", system-ui, sans-serif`;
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
      g.fillStyle = 'rgba(16,18,20,.5)';
      g.beginPath();
      g.arc(cx, cy, R, 0, 2 * Math.PI);
      g.fill();
      if (contact) {
        g.lineWidth = used >= 1 ? 2.6 : 1.4;
        g.strokeStyle = used >= 1 ? '#f2a33c' : 'rgba(236,237,237,.65)';
        g.beginPath();
        g.ellipse(cx, cy, rScale, Math.min(rScale * Math.min(1.2, px > 0 && py > 0 ? px / py : 1), R), 0, 0, 2 * Math.PI);
        g.stroke();
        const fx = px > 0 ? v[w + WHEEL.fx] / px : 0, fy = py > 0 ? v[w + WHEEL.fy] / py : 0;
        // La force du pneu sur la voiture : vers l'avant en haut, vers la gauche à gauche.
        const ex = cx - fy * rScale, ey = cy - fx * rScale;
        g.strokeStyle = used >= 1 ? '#ff7a3c' : '#f5f5f4';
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
      g.fillStyle = 'rgba(16,18,20,.5)';
      g.fillRect(bx, by, 6, bh);
      const mid = by + bh * (bump / (bump + rebound));
      const ty = mid - (bh * travel) / (bump + rebound);
      g.fillStyle = travel > bump * 0.75 || travel < -rebound * 0.8 ? '#f2a33c' : '#eceded';
      g.fillRect(bx - 2, Math.min(Math.max(ty, by), by + bh) - 2, 10, 4);
      g.fillStyle = 'rgba(236,237,237,.4)';
      g.fillRect(bx - 1, mid - 0.5, 8, 1);
      g.fillStyle = 'rgba(236,237,237,.9)';
      g.font = font(11, 500);
      g.textAlign = 'left';
      g.textBaseline = 'alphabetic';
      g.fillText(`${fixed(load / 1000, 2)} ${t('ov.kn')}`, x + 4, y + 114);
      g.fillStyle = 'rgba(236,237,237,.6)';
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
    g.fillStyle = 'rgba(16,18,20,.5)';
    g.beginPath();
    g.arc(cx, cy, R, 0, 2 * Math.PI);
    g.fill();
    g.strokeStyle = 'rgba(236,237,237,.28)';
    g.lineWidth = 1;
    for (const k of [0.5, 1]) {
      g.beginPath();
      g.arc(cx, cy, (R * k) / 1.5, 0, 2 * Math.PI);
      g.stroke();
    }
    g.strokeStyle = 'rgba(242,163,60,.5)';
    g.beginPath();
    this.trail.forEach((p, k) => {
      const X = cx - (p.x * R) / 1.5, Y = cy - (p.y * R) / 1.5;
      if (k) g.lineTo(X, Y);
      else g.moveTo(X, Y);
    });
    g.stroke();
    g.fillStyle = '#f2a33c';
    g.beginPath();
    g.arc(cx - (across * R) / 1.5, cy - (along * R) / 1.5, 4, 0, 2 * Math.PI);
    g.fill();
    g.fillStyle = 'rgba(236,237,237,.85)';
    g.font = font(12, 500);
    g.fillText(`${signed(along, 2)} g`, 128, 326);
    g.fillText(`${signed(across, 2)} g`, 128, 344);
    g.fillStyle = 'rgba(236,237,237,.6)';
    g.font = font(11);
    g.fillText(`${fixed((v[o + CAR.sideslip] * 180) / Math.PI, 1)}°  ${fixed(v[o + CAR.steeringTorque], 1)} N·m`, 128, 362);
    g.fillText(`${fixed(v[o + CAR.rpm], 0)} ${t('hud.rpm')}  ${fixed(v[o + CAR.torqueNm], 0)} N·m`, 128, 378);
  }
}
