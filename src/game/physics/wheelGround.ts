// Le sol sous une roue. La brique veut un plan ; un rayon vertical en donne un faux sur une marche ou un bord, que le pneu touche avant que
// son centre y soit. Ici le profil du sol est lu dans le plan de la roue, de part et d'autre du contact, et le disque de la roue s'y
// enfonce : l'aire commune et son centre donnent l'écrasement et la direction du plan équivalent (le contact « disque et enveloppe » de
// Chrono, d'après Sui et Hershey). Sur un plan, quelle que soit sa pente, c'est exactement ce plan : rien n'est lissé, la route passe telle
// quelle. Rien n'alloue.
import type { GameMap, GroundSample } from '../../maps/types.ts';
import { GROUND, type GroundName } from '#revforge';
import { clamp, smoothstep, type Vec } from './linear.ts';

/** Ce que reçoit la brique (GroundContact), réutilisé. */
export interface WheelContact {
  hit: boolean;
  surface: number;
  distanceM: number;
  point: [number, number, number];
  normal: [number, number, number];
  velocity: [number, number, number];
  grip: number;
}

export const wheelContact = (): WheelContact => ({ hit: false, surface: 0, distanceM: 0, point: [0, 0, 0], normal: [0, 0, 1], velocity: [0, 0, 0], grip: 1 });
export const groundSample = (): GroundSample => ({ height: 0, normal: [0, 0, 1], surface: 'asphalt', grip: 1 });

/** Les points du profil, en parts du rayon, de l'arrière vers l'avant. */
const STATIONS = [-0.96, -0.62, -0.3, 0, 0.3, 0.62, 0.96];
const MID = 3;
/** Une marche entre deux points : un écart de hauteur au-delà de cette pente est cherché par dichotomie. */
const STEP_SLOPE = 0.7;
const BISECTIONS = 6;
const MAX_POINTS = STATIONS.length + 2 * (STATIONS.length - 1);

/** L'aire commune à un disque de rayon R et à un sol plat enfoncé de δ. */
export function segmentArea(R: number, delta: number): number {
  if (delta <= 0) return 0;
  const d = Math.max(R - delta, -R);
  return R * R * Math.acos(clamp(d / R, -1, 1)) - d * Math.sqrt(Math.max(R * R - d * d, 0));
}
/** L'enfoncement δ dont l'aire est A : Newton depuis le développement aux petits δ (A ≈ 4/3·√(2R)·δ^1,5). */
export function depthOfArea(R: number, A: number): number {
  if (A <= 0) return 0;
  const full = 0.5 * Math.PI * R * R;
  if (A >= full) return R * Math.min(2, 1 + (A - full) / (2 * R * R));
  let d = Math.min(Math.pow((0.75 * A) / Math.sqrt(2 * R), 2 / 3), R);
  for (let i = 0; i < 6; i++) {
    const slope = 2 * Math.sqrt(Math.max(2 * R * d - d * d, 1e-18));
    const step = (segmentArea(R, d) - A) / slope;
    d = clamp(d - step, 0.25 * d, R);
    if (Math.abs(step) < 1e-9) break;
  }
  return d;
}

/** Les intégrales d'un profil contre un disque, et le point le plus proche de son centre : sorties de `scan`. */
class Profile {
  readonly s = new Float64Array(MAX_POINTS);
  readonly q = new Float64Array(MAX_POINTS);
  count = 0;
  area = 0;
  /** Le premier moment de l'aire (le long de s et de q) : le centre, une fois divisé. */
  ms = 0;
  mq = 0;
  /** Le point le plus proche du centre de la roue, et sa distance. */
  nearS = 0;
  nearQ = 0;
  near = 0;

  /** L'enfoncement du disque de rayon R, centré à l'origine, dans ce profil (s : l'avant, q : le haut). */
  scan(R: number): void {
    this.area = 0;
    this.ms = 0;
    this.mq = 0;
    this.near = Infinity;
    const R2 = R * R;
    for (let k = 0; k + 1 < this.count; k++) {
      const s0 = this.s[k], s1 = this.s[k + 1], q0 = this.q[k], q1 = this.q[k + 1];
      // Le point du segment le plus proche du centre.
      const ds = s1 - s0, dq = q1 - q0;
      const l2 = ds * ds + dq * dq;
      const t = l2 > 1e-18 ? clamp(-(s0 * ds + q0 * dq) / l2, 0, 1) : 0;
      const ps = s0 + t * ds, pq = q0 + t * dq;
      const d2 = ps * ps + pq * pq;
      if (d2 < this.near) {
        this.near = d2;
        this.nearS = ps;
        this.nearQ = pq;
      }
      if (ds < 1e-12) continue;
      // Le sol au-dessus du bas du disque : g + b·s > −√(R² − s²). Les bornes sont les racines de la droite et du cercle.
      const b = dq / ds, g = q0 - b * s0;
      const A = 1 + b * b, B = 2 * g * b, C = g * g - R2;
      const disc = B * B - 4 * A * C;
      if (disc <= 0) {
        // La droite ne coupe pas le cercle : elle est toute dessous (rien) ou toute dessus (le segment entier compte).
        if (g <= 0) continue;
      }
      let lo = Math.max(s0, -R), hi = Math.min(s1, R);
      if (disc > 0) {
        const r = Math.sqrt(disc);
        const a0 = (-B - r) / (2 * A), a1 = (-B + r) / (2 * A);
        // Sous l'horizontale du centre, la droite est au-dessus de l'arc bas entre ses deux racines ; au-dessus, partout.
        if (g + b * a0 < 0) lo = Math.max(lo, a0);
        if (g + b * a1 < 0) hi = Math.min(hi, a1);
      }
      if (hi <= lo) continue;
      const r0 = Math.sqrt(Math.max(R2 - lo * lo, 0)), r1 = Math.sqrt(Math.max(R2 - hi * hi, 0));
      const line = g * (hi - lo) + 0.5 * b * (hi * hi - lo * lo);
      const arc = 0.5 * (hi * r1 - lo * r0 + R2 * (Math.asin(clamp(hi / R, -1, 1)) - Math.asin(clamp(lo / R, -1, 1))));
      const area = line + arc;
      if (area <= 0) continue;
      const cube0 = r0 * r0 * r0, cube1 = r1 * r1 * r1;
      const d3 = hi * hi * hi - lo * lo * lo, d2s = hi * hi - lo * lo;
      this.area += area;
      this.ms += 0.5 * g * d2s + (b * d3) / 3 + (cube0 - cube1) / 3;
      this.mq += 0.5 * (g * g * (hi - lo) + g * b * d2s + (b * b * d3) / 3 - R2 * (hi - lo) + d3 / 3);
    }
    this.near = Math.sqrt(this.near);
  }
}

export class WheelProbe {
  private readonly profiles = [new Profile(), new Profile(), new Profile()];
  private readonly g: GroundSample = groundSample();
  private surface = 0;
  private grip = 1;
  /** Le sol sous le centre de la roue au dernier appel : son nom, et ce qu'il porte de neige et de glace. */
  ground: GroundName = 'asphalt';
  snow = 0;
  ice = 0;

  constructor(
    private map: GameMap,
    readonly radius: number,
    readonly width: number,
  ) {}

  setMap(map: GameMap): void {
    this.map = map;
  }

  private height(x: number, y: number): number {
    return this.map.ground(x, y, this.g).height;
  }

  /** Lit un profil, décalé de `side` en travers, et y cherche les marches. */
  private read(p: Profile, cx: number, cy: number, cz: number, ex: number, ey: number, side: number, scale: number, mid: number): void {
    const R = this.radius;
    // En travers : la gauche de l'avant (ex, ey).
    const ox = cx - ey * side, oy = cy + ex * side;
    let n = 0;
    let ps = 0, ph = 0;
    for (let k = 0; k < STATIONS.length; k++) {
      const s = STATIONS[k] * R;
      const h = k === MID ? mid : this.height(ox + ex * s, oy + ey * s);
      if (k > 0 && Math.abs(h - ph) > STEP_SLOPE * (s - ps) && h > cz - 1.2 * R && n + 3 <= MAX_POINTS) {
        // Une marche : elle est quelque part entre les deux, on la serre à quelques millimètres.
        let a = ps, ha = ph, b = s, hb = h;
        for (let i = 0; i < BISECTIONS; i++) {
          const m = 0.5 * (a + b);
          const hm = this.height(ox + ex * m, oy + ey * m);
          if (Math.abs(hm - ha) > Math.abs(hb - hm)) {
            b = m;
            hb = hm;
          } else {
            a = m;
            ha = hm;
          }
        }
        p.s[n] = a;
        p.q[n++] = Math.min((ha - cz) * scale, 0.2 * R);
        p.s[n] = b;
        p.q[n++] = Math.min((hb - cz) * scale, 0.2 * R);
      }
      p.s[n] = s;
      // Ce qui dépasse le centre de la roue est un mur : le disque s'y enfonce au plus jusque-là.
      p.q[n++] = Math.min((h - cz) * scale, 0.2 * R);
      ps = s;
      ph = h;
    }
    p.count = n;
  }

  /**
   * Le plan équivalent sous la roue. `center` : le centre de la roue (monde) ; `forward` : son avant ; `up` : le haut de la caisse (l'opposé de
   * l'axe de suspension) ; `axle` : l'axe de la roue. `reach` : au-delà de cette distance au centre, la roue est en l'air.
   */
  probe(out: WheelContact, center: Vec, forward: Vec, up: Vec, axle: Vec, reach: number): WheelContact {
    const R = this.radius;
    const cx = center[0], cy = center[1], cz = center[2];
    let ex = forward[0], ey = forward[1];
    const el = Math.hypot(ex, ey);
    if (el < 1e-6) {
      ex = 1;
      ey = 0;
    } else {
      ex /= el;
      ey /= el;
    }
    this.g.snow = this.g.ice = 0;
    const here = this.map.ground(cx, cy, this.g);
    this.ground = here.surface;
    this.snow = here.snow ?? 0;
    this.ice = here.ice ?? 0;
    const mid = here.height;
    this.surface = GROUND[here.surface];
    this.grip = here.grip;
    out.surface = this.surface;
    out.grip = this.grip;
    out.velocity[0] = out.velocity[1] = out.velocity[2] = 0;
    // Trop loin du sol, ou la voiture couchée : en l'air, sur le plan du sol (la brique n'y touche pas).
    if (up[2] < 0.12 || cz - mid > reach + R) {
      out.hit = false;
      out.point[0] = cx;
      out.point[1] = cy;
      out.point[2] = mid;
      out.normal[0] = here.normal[0];
      out.normal[1] = here.normal[1];
      out.normal[2] = here.normal[2];
      out.distanceM = cz - mid;
      return out;
    }
    // En travers : la pente sous la largeur du pneu, et sa courbure (un bord de trottoir pris à cheval).
    const half = 0.4 * this.width;
    const left = this.height(cx - ey * half, cy + ex * half);
    const right = this.height(cx + ey * half, cy - ex * half);
    const bend = Math.abs(left + right - 2 * mid);
    // Un bord sous un seul côté penche moins le plan que ne le dit la différence : c'est l'épaule du pneu qui s'écrase.
    const oneSided = smoothstep(0.15, 1, bend / (Math.abs(left - right) + 1e-6));
    const slope = clamp((left - right) / (2 * half), -0.6, 0.6) * (1 - 0.75 * oneSided);
    const cos = 1 / Math.sqrt(1 + slope * slope);
    const one = this.profiles[0];
    this.read(one, cx, cy, cz, ex, ey, 0, cos, mid);
    one.scan(R);
    let area = one.area, ms = one.ms, mq = one.mq, depth = depthOfArea(R, one.area);
    if (bend > 0.004) {
      // Le bord passe sous la largeur : trois profils, de même poids ou presque ; l'écrasement est leur moyenne.
      let sum = 0.4 * depth;
      area *= 0.4;
      ms *= 0.4;
      mq *= 0.4;
      for (let k = 1; k <= 2; k++) {
        const p = this.profiles[k];
        const side = k === 1 ? half : -half;
        // Le plan incliné en travers est déjà compté par `slope` : le profil de ce côté se ramène au milieu.
        const own = k === 1 ? left : right;
        this.read(p, cx, cy, cz + slope * side, ex, ey, side, cos, own);
        p.scan(R);
        sum += 0.3 * depthOfArea(R, p.area);
        area += 0.3 * p.area;
        ms += 0.3 * p.ms;
        mq += 0.3 * p.mq;
      }
      depth = sum;
    }
    let ns: number, nq: number, distance: number;
    if (area > 1e-9) {
      // Du centre de l'aire commune vers le centre de la roue.
      const l = Math.hypot(ms, mq);
      ns = -ms / l;
      nq = -mq / l;
      distance = R - depth;
    } else {
      ns = -one.nearS / one.near;
      nq = -one.nearQ / one.near;
      distance = one.near;
    }
    if (!(nq > 0.2)) {
      // Un mur : le plan garde un peu de hauteur, la roue remonte.
      nq = 0.2;
      ns = Math.sign(ns || 1) * Math.sqrt(1 - 0.04);
    }
    // Du repère (s, q) au monde : q est la verticale penchée en travers de la pente.
    const sin = slope * cos;
    const nx = ns * ex + nq * sin * ey;
    const ny = ns * ey - nq * sin * ex;
    const nz = nq * cos;
    // La brique voit une sphère ; une roue très penchée n'est plus qu'un bord de disque : le plan recule de la différence.
    const tilt = Math.abs(nx * axle[0] + ny * axle[1] + nz * axle[2]);
    let offset = distance;
    if (tilt > 0.2) {
      const reachDisc = R * Math.sqrt(Math.max(1 - tilt * tilt, 0)) + 0.5 * this.width * tilt;
      offset += (R - Math.min(reachDisc, R)) * smoothstep(0.2, 0.45, tilt);
    }
    out.hit = distance < reach + R;
    out.normal[0] = nx;
    out.normal[1] = ny;
    out.normal[2] = nz;
    out.point[0] = cx - nx * offset;
    out.point[1] = cy - ny * offset;
    out.point[2] = cz - nz * offset;
    out.distanceM = offset;
    return out;
  }
}
