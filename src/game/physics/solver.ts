// Les chocs : des contacts ponctuels, résolus par impulsions successives avec frottement (Coulomb), et une sortie de pénétration par vitesses
// fantômes, qui déplacent sans donner d'énergie. Un contact peut être annoncé (un écart négatif) : la vitesse d'approche n'a alors que le
// droit de combler l'écart pendant le pas, et rien ne traverse. Tout est dans des tableaux fixes : un pas n'alloue pas.
import { NO_BODY, type Body } from './body.ts';

export const MAX_CONTACTS = 384;
const SLOP = 0.004;
const PUSH_RATE = 0.2;
const PUSH_MAX = 4;
/** En dessous de cette vitesse d'approche, un choc ne rebondit pas (m/s). */
const REST_SPEED = 1.2;
/** Un choc violent rebondit peu : la tôle plie. La vitesse du rebond plafonne au facteur fois celle-ci (m/s). */
const REST_SOFT = 10;

export class Solver {
  count = 0;
  /** Des contacts refusés, faute de place (un essai vérifie qu'il n'y en a pas). */
  dropped = 0;
  private readonly a: Body[] = new Array<Body>(MAX_CONTACTS).fill(NO_BODY);
  private readonly b: Body[] = new Array<Body>(MAX_CONTACTS).fill(NO_BODY);
  readonly p = new Float64Array(3 * MAX_CONTACTS);
  readonly n = new Float64Array(3 * MAX_CONTACTS);
  private readonly t1 = new Float64Array(3 * MAX_CONTACTS);
  private readonly t2 = new Float64Array(3 * MAX_CONTACTS);
  private readonly ra = new Float64Array(3 * MAX_CONTACTS);
  private readonly rb = new Float64Array(3 * MAX_CONTACTS);
  readonly depth = new Float64Array(MAX_CONTACTS);
  private readonly mu = new Float64Array(MAX_CONTACTS);
  private readonly rest = new Float64Array(MAX_CONTACTS);
  private readonly hz = new Float64Array(MAX_CONTACTS);
  private readonly mn = new Float64Array(MAX_CONTACTS);
  private readonly mt1 = new Float64Array(MAX_CONTACTS);
  private readonly mt2 = new Float64Array(MAX_CONTACTS);
  readonly jn = new Float64Array(MAX_CONTACTS);
  private readonly j1 = new Float64Array(MAX_CONTACTS);
  private readonly j2 = new Float64Array(MAX_CONTACTS);
  private readonly jp = new Float64Array(MAX_CONTACTS);
  private readonly approach = new Float64Array(MAX_CONTACTS);

  clear(): void {
    this.count = 0;
  }

  bodyA(k: number): Body {
    return this.a[k];
  }
  bodyB(k: number): Body {
    return this.b[k];
  }

  /** Un contact au point (px, py, pz), de normale n (de b vers a). `depth` : la pénétration ; négative, l'écart. */
  add(a: Body, b: Body, px: number, py: number, pz: number, nx: number, ny: number, nz: number, depth: number, friction: number, restitution: number, softHz = 0): void {
    if (this.count >= MAX_CONTACTS) {
      this.dropped++;
      return;
    }
    const k = this.count++, o = 3 * k;
    this.a[k] = a;
    this.b[k] = b;
    this.p[o] = px;
    this.p[o + 1] = py;
    this.p[o + 2] = pz;
    this.n[o] = nx;
    this.n[o + 1] = ny;
    this.n[o + 2] = nz;
    this.depth[k] = depth;
    this.mu[k] = friction;
    this.rest[k] = restitution;
    this.hz[k] = softHz;
  }

  private effective(k: number, d: Float64Array): number {
    const o = 3 * k;
    const a = this.a[k], b = this.b[k];
    const dx = d[o], dy = d[o + 1], dz = d[o + 2];
    let m = a.invMass + b.invMass;
    for (let side = 0; side < 2; side++) {
      const body = side === 0 ? a : b;
      if (body.invMass === 0) continue;
      const r = side === 0 ? this.ra : this.rb;
      const rx = r[o], ry = r[o + 1], rz = r[o + 2];
      const cx = ry * dz - rz * dy, cy = rz * dx - rx * dz, cz = rx * dy - ry * dx;
      const w = body.invWorld;
      m += cx * (w[0] * cx + w[1] * cy + w[2] * cz) + cy * (w[3] * cx + w[4] * cy + w[5] * cz) + cz * (w[6] * cx + w[7] * cy + w[8] * cz);
    }
    return m > 1e-12 ? 1 / m : 0;
  }

  /** La vitesse relative du contact le long de d (vraie ou fantôme). */
  private speed(k: number, d: Float64Array, ghost: boolean): number {
    const o = 3 * k;
    const a = this.a[k], b = this.b[k];
    const va = ghost ? a.push : a.velocity, wa = ghost ? a.turn : a.angular;
    const vb = ghost ? b.push : b.velocity, wb = ghost ? b.turn : b.angular;
    const ra = this.ra, rb = this.rb;
    const x = va[0] + wa[1] * ra[o + 2] - wa[2] * ra[o + 1] - vb[0] - wb[1] * rb[o + 2] + wb[2] * rb[o + 1];
    const y = va[1] + wa[2] * ra[o] - wa[0] * ra[o + 2] - vb[1] - wb[2] * rb[o] + wb[0] * rb[o + 2];
    const z = va[2] + wa[0] * ra[o + 1] - wa[1] * ra[o] - vb[2] - wb[0] * rb[o + 1] + wb[1] * rb[o];
    return x * d[o] + y * d[o + 1] + z * d[o + 2];
  }

  private apply(k: number, d: Float64Array, j: number, ghost: boolean): void {
    const o = 3 * k;
    const jx = d[o] * j, jy = d[o + 1] * j, jz = d[o + 2] * j;
    for (let side = 0; side < 2; side++) {
      const body = side === 0 ? this.a[k] : this.b[k];
      if (body.invMass === 0) continue;
      const s = side === 0 ? 1 : -1;
      const r = side === 0 ? this.ra : this.rb;
      const v = ghost ? body.push : body.velocity, w = ghost ? body.turn : body.angular;
      const m = body.invMass * s;
      v[0] += jx * m;
      v[1] += jy * m;
      v[2] += jz * m;
      const cx = (r[o + 1] * jz - r[o + 2] * jy) * s, cy = (r[o + 2] * jx - r[o] * jz) * s, cz = (r[o] * jy - r[o + 1] * jx) * s;
      const i = body.invWorld;
      w[0] += i[0] * cx + i[1] * cy + i[2] * cz;
      w[1] += i[3] * cx + i[4] * cy + i[5] * cz;
      w[2] += i[6] * cx + i[7] * cy + i[8] * cz;
    }
  }

  solve(dt: number, iterations: number): void {
    const n = this.count;
    if (n === 0) return;
    for (let k = 0; k < n; k++) {
      const o = 3 * k;
      const a = this.a[k], b = this.b[k];
      const nx = this.n[o], ny = this.n[o + 1], nz = this.n[o + 2];
      // Deux tangentes.
      let x: number, y: number, z: number;
      if (Math.abs(nz) < 0.8) {
        const l = Math.hypot(nx, ny);
        x = -ny / l;
        y = nx / l;
        z = 0;
      } else {
        const l = Math.hypot(nx, nz);
        x = nz / l;
        y = 0;
        z = -nx / l;
      }
      this.t1[o] = x;
      this.t1[o + 1] = y;
      this.t1[o + 2] = z;
      this.t2[o] = ny * z - nz * y;
      this.t2[o + 1] = nz * x - nx * z;
      this.t2[o + 2] = nx * y - ny * x;
      for (let i = 0; i < 3; i++) {
        this.ra[o + i] = a.invMass > 0 ? this.p[o + i] - a.position[i] : 0;
        this.rb[o + i] = b.invMass > 0 ? this.p[o + i] - b.position[i] : 0;
      }
      this.mn[k] = this.effective(k, this.n);
      this.mt1[k] = this.effective(k, this.t1);
      this.mt2[k] = this.effective(k, this.t2);
      this.jn[k] = this.j1[k] = this.j2[k] = this.jp[k] = 0;
      this.approach[k] = this.speed(k, this.n, false);
    }
    for (let it = 0; it < iterations; it++) {
      for (let k = 0; k < n; k++) {
        // Le frottement d'abord, borné par l'appui de l'itération précédente ; puis l'appui.
        const limit = this.mu[k] * this.jn[k];
        const s1 = this.j1[k] - this.mt1[k] * this.speed(k, this.t1, false);
        const s2 = this.j2[k] - this.mt2[k] * this.speed(k, this.t2, false);
        const l = Math.hypot(s1, s2);
        const f = l > limit ? (l > 0 ? limit / l : 0) : 1;
        const n1 = s1 * f, n2 = s2 * f;
        this.apply(k, this.t1, n1 - this.j1[k], false);
        this.apply(k, this.t2, n2 - this.j2[k], false);
        this.j1[k] = n1;
        this.j2[k] = n2;
        this.normal(k, dt);
      }
    }
    // Le rebond : seulement ce qui a vraiment tapé.
    for (let k = 0; k < n; k++) {
      if (this.rest[k] <= 0 || this.hz[k] > 0 || this.approach[k] > -REST_SPEED || this.jn[k] <= 0) continue;
      const v = this.speed(k, this.n, false);
      const back = (this.rest[k] * this.approach[k]) / (1 - this.approach[k] / REST_SOFT);
      const j = Math.max(this.jn[k] - this.mn[k] * (v + back), 0);
      this.apply(k, this.n, j - this.jn[k], false);
      this.jn[k] = j;
    }
    // Ce qui est déjà l'un dans l'autre en sort, sans vitesse vraie.
    for (let it = 0; it < 6; it++) {
      for (let k = 0; k < n; k++) {
        const d = this.depth[k] - SLOP;
        if (d <= 0 || this.hz[k] > 0) continue;
        const target = Math.min((PUSH_RATE * d) / dt, PUSH_MAX);
        const j = Math.max(this.jp[k] + this.mn[k] * (target - this.speed(k, this.n, true)), 0);
        this.apply(k, this.n, j - this.jp[k], true);
        this.jp[k] = j;
      }
    }
    for (let k = 0; k < n; k++) {
      if (this.jn[k] <= 0) continue;
      const a = this.a[k], b = this.b[k];
      if (this.approach[k] < -0.25) {
        a.impact += this.jn[k] * a.invMass;
        b.impact += this.jn[k] * b.invMass;
      }
    }
  }

  private normal(k: number, dt: number): void {
    const v = this.speed(k, this.n, false);
    const d = this.depth[k];
    let j: number;
    if (d <= 0) j = this.jn[k] - this.mn[k] * (v - d / dt);
    else if (this.hz[k] > 0) {
      // Un contact souple : il se comprime et s'amortit, et durcit quand on s'y enfonce.
      const hard = d / 0.3;
      const w = 2 * Math.PI * this.hz[k] * (1 + 3 * hard * hard);
      const zeta = 1;
      const a1 = 2 * zeta + dt * w, a2 = dt * w * a1, a3 = 1 / (1 + a2);
      const bias = Math.min((w / a1) * d, PUSH_MAX);
      j = this.jn[k] - this.mn[k] * a2 * a3 * (v - bias) - a3 * this.jn[k];
    } else j = this.jn[k] - this.mn[k] * v;
    j = Math.max(j, 0);
    this.apply(k, this.n, j - this.jn[k], false);
    this.jn[k] = j;
  }

  /** La vitesse de glissement d'un contact (m/s) : pour les étincelles. */
  slip(k: number): number {
    return Math.hypot(this.speed(k, this.t1, false), this.speed(k, this.t2, false));
  }
}
