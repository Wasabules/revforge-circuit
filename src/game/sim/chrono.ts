// Le chronomètre : des portes le long d'un tracé, franchies dans l'ordre, à l'instant interpolé dans le pas ; l'écart au meilleur tour, porte par
// porte et en continu le long du tracé.
import type { Route } from '../../maps/types.ts';
import type { BestLap } from './protocol.ts';

/** Ce qu'une porte déborde de la largeur roulable (m). */
const GATE_MARGIN = 5;

export class Chrono {
  /** 0 : pas parti ; 1 : en cours ; 2 : arrivé (tracé ouvert). */
  state: 0 | 1 | 2 = 0;
  start = 0;
  last = 0;
  laps = 0;
  next = 0;
  /** Le point du tracé le plus proche. */
  index = 0;
  delta = 0;
  sector = 0;
  sectorDelta = 0;
  /** L'instant de la dernière porte : pour l'affichage. */
  sectorAt = -1e9;
  wrongWay = false;
  private backwards = 0;
  finished: BestLap | null = null;
  private lapTime = 0;
  private gateTimes: number[] = [];
  private trace: Float32Array;
  private readonly gates: { x: number; y: number; dx: number; dy: number; half: number }[];
  private lastX = NaN;
  private lastY = NaN;

  constructor(
    readonly route: Route,
    public best: BestLap | null,
  ) {
    const { line, gates, halfWidth, closed } = route;
    const n = line.length;
    this.trace = new Float32Array(n).fill(NaN);
    this.gates = gates.map((g) => {
      const a = line[closed ? (g + n - 1) % n : Math.max(g - 1, 0)], b = line[closed ? (g + 1) % n : Math.min(g + 1, n - 1)];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return { x: line[g][0], y: line[g][1], dx: (b[0] - a[0]) / l, dy: (b[1] - a[1]) / l, half: halfWidth[g] + GATE_MARGIN };
    });
    if (best && (best.trace.length !== n || best.gates.length !== gates.length)) this.best = null;
  }

  get gateCount(): number {
    return this.gates.length;
  }

  /** Remise au départ : le tour en cours est perdu, le meilleur reste. */
  reset(x: number, y: number): void {
    this.state = 0;
    this.next = 0;
    this.delta = 0;
    this.lapTime = 0;
    this.sectorAt = -1e9;
    this.gateTimes = [];
    this.trace.fill(NaN);
    this.lastX = x;
    this.lastY = y;
    this.index = this.nearest(x, y);
  }
  /** Reposée par le jeu : le chronomètre continue, mais le saut ne franchit aucune porte. */
  jump(x: number, y: number): void {
    this.lastX = x;
    this.lastY = y;
    this.index = this.nearest(x, y);
  }

  nearest(x: number, y: number): number {
    let best = 0, d2 = Infinity;
    const { line } = this.route;
    for (let k = 0; k < line.length; k++) {
      const d = (line[k][0] - x) ** 2 + (line[k][1] - y) ** 2;
      if (d < d2) {
        d2 = d;
        best = k;
      }
    }
    return best;
  }

  /** Le temps du tour en cours. */
  elapsed(time: number): number {
    return this.state === 1 ? time - this.start : this.state === 2 ? this.lapTime : 0;
  }

  step(x: number, y: number, vx: number, vy: number, time: number, dt: number): void {
    const { line, closed } = this.route;
    const n = line.length;
    if (n < 2) return;
    // Le point le plus proche, cherché autour du dernier.
    let best = this.index, d2 = Infinity;
    for (let o = -6; o <= 12; o++) {
      const k = closed ? (this.index + o + n) % n : Math.max(0, Math.min(n - 1, this.index + o));
      const d = (line[k][0] - x) ** 2 + (line[k][1] - y) ** 2;
      if (d < d2) {
        d2 = d;
        best = k;
      }
    }
    if (d2 > 80 * 80) best = this.nearest(x, y);
    const a = line[best], b = line[closed ? (best + 1) % n : Math.min(best + 1, n - 1)];
    const along = (b[0] - a[0]) * vx + (b[1] - a[1]) * vy;
    const speed = Math.hypot(vx, vy) * (Math.hypot(b[0] - a[0], b[1] - a[1]) || 1);
    this.backwards = d2 < 30 * 30 && speed > 12 && along < -0.4 * speed ? this.backwards + dt : Math.max(0, this.backwards - 2 * dt);
    this.wrongWay = this.backwards > 1;
    if (best !== this.index && this.state === 1) {
      const t = time - this.start;
      this.trace[best] = t;
      if (this.best && Number.isFinite(this.best.trace[best])) this.delta = t - this.best.trace[best];
    }
    this.index = best;
    if (this.gates.length && !Number.isNaN(this.lastX)) this.cross(x, y, time, dt);
    this.lastX = x;
    this.lastY = y;
  }

  private cross(x: number, y: number, time: number, dt: number): void {
    const g = this.gates[this.next];
    const s0 = (this.lastX - g.x) * g.dx + (this.lastY - g.y) * g.dy, s1 = (x - g.x) * g.dx + (y - g.y) * g.dy;
    if (!(s0 < 0 && s1 >= 0)) return;
    const f = s0 / (s0 - s1);
    const px = this.lastX + f * (x - this.lastX), py = this.lastY + f * (y - this.lastY);
    if (Math.abs(-(px - g.x) * g.dy + (py - g.y) * g.dx) > g.half) return;
    // Un saut (remise en place) n'est pas un passage.
    if (Math.abs(s1 - s0) > 3) return;
    const at = time - dt * (1 - f);
    const { closed } = this.route;
    const count = this.gates.length;
    if (this.next === 0) {
      if (this.state === 1) this.finish(at);
      if (!closed && this.state === 2) return;
      this.state = 1;
      this.start = at;
      this.gateTimes = [0];
      this.trace.fill(NaN);
      this.trace[this.index] = 0;
      this.delta = 0;
      this.next = count > 1 ? 1 : 0;
      return;
    }
    const t = at - this.start;
    this.gateTimes.push(t);
    this.sector = this.next;
    this.sectorAt = at;
    this.sectorDelta = this.best && Number.isFinite(this.best.gates[this.next]) ? t - this.best.gates[this.next] : NaN;
    if (Number.isFinite(this.sectorDelta)) this.delta = this.sectorDelta;
    if (!closed && this.next === count - 1) {
      this.finish(at);
      this.state = 2;
      this.next = 0;
      return;
    }
    this.next = (this.next + 1) % count;
  }

  private finish(at: number): void {
    const seconds = at - this.start;
    this.last = seconds;
    this.lapTime = seconds;
    this.laps++;
    this.sector = 0;
    this.sectorAt = at;
    this.sectorDelta = this.best ? seconds - this.best.seconds : NaN;
    if (!this.best || seconds < this.best.seconds) {
      // Les points sautés prennent le temps du précédent : l'écart continu reste lisible.
      const trace = this.trace.slice();
      this.best = { seconds, gates: this.gateTimes.slice(), trace };
      this.finished = this.best;
    }
  }
}
