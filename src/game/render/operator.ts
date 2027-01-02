// Le cadreur du bord de piste. Une vraie prise n'est jamais deux fois la même : il choisit sa place, sa focale et son cadre avant chaque passage, il
// réagit en retard, il rattrape, il laisse parfois filer. Tout vient d'une graine : la même graine et le même trajet redonnent les mêmes images.
import { clamp } from '../physics/linear.ts';

/** Un tirage reproductible entre 0 et 1. */
export function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Une place possible au bord de la route : validée à la construction (ni mur, ni talus, ni ravin), dans le repère de three.js. */
export interface Spot {
  x: number;
  y: number;
  z: number;
  /** Au-dessus du sol (m). */
  height: number;
  /** De quel côté de la route, et à quelle distance de son bord (m). */
  side: number;
  off: number;
  /** La part de route vue de là. */
  seen: number;
  /** Dans la roche dessinée : on n'y filme pas. Absent, pas encore regardé. */
  buried?: boolean;
}

/**
 * `follow` : au téléobjectif, sur pied. `shoulder` : à l'épaule, près du bord, au grand-angle. `zoom` : un coup de zoom pendant l'approche.
 * `release` : il suit, puis laisse la voiture sortir du cadre. `wait` : il attend sur la route, et la voiture entre dans le cadre.
 */
export const SHOTS = ['follow', 'shoulder', 'zoom', 'release', 'wait'] as const;
export type Shot = (typeof SHOTS)[number];
const WEIGHT: Record<Shot, number> = { follow: 0.34, shoulder: 0.24, zoom: 0.18, release: 0.12, wait: 0.12 };

/** La voiture vue de la caméra : où elle est, où elle va (repère de three.js). */
export interface Subject {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  length: number;
  width: number;
  height: number;
}

const STEP = 0.004;
const DEGREES = 180 / Math.PI;
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

export class Operator {
  shot: Shot = 'follow';
  /** Le regard (rad) et le champ vertical (rad). */
  yaw = 0;
  pitch = 0;
  roll = 0;
  fov = 0.5;
  /** La voiture est sortie du cadre, et il ne la suit plus. */
  gone = false;
  /** La part de la largeur de l'image que prend la voiture. */
  share = 0;
  /** Combien de temps il la suit encore une fois passée (s). */
  hold = 1;
  private yawRate = 0;
  private pitchRate = 0;
  private zoomRate = 0;
  private time = 0;
  private passed = false;
  private settings = {
    lead: 0.2, side: 0, low: 0, drift: 0.05, come: 0.4, pass: 0.7, go: 0.4, reflex: 7, damping: 0.8, foresee: 0.9, zoomTime: 0.4, leash: 0.6,
    sway: 0.002, tilt: 0, longest: 0.08, widest: 1, late: 0, punchAt: Infinity, phase: [0, 0, 0, 0, 0, 0],
  };

  /** Un nouveau passage : il choisit tout. Jamais le même genre de prise deux fois de suite. */
  take(random: () => number, subject: Subject, spot: Spot, aspect: number): void {
    const between = (a: number, b: number): number => a + (b - a) * random();
    const last = this.shot;
    let total = 0;
    // Trop vite, elle serait sortie du cadre avant qu'on l'ait vue.
    const fast = Math.hypot(subject.vx, subject.vz) > 65, skips = (s: Shot): boolean => s === last || (fast && (s === 'release' || s === 'wait'));
    for (const s of SHOTS) if (!skips(s)) total += WEIGHT[s];
    let at = random() * total;
    this.shot = last === 'follow' ? 'shoulder' : 'follow';
    for (const s of SHOTS) {
      if (skips(s)) continue;
      at -= WEIGHT[s];
      if (at <= 0) {
        this.shot = s;
        break;
      }
    }
    const handheld = this.shot === 'shoulder' || (spot.off < 5 && random() < 0.5);
    const s = this.settings;
    s.lead = between(0.08, 0.5);
    s.side = between(-0.28, 0.28);
    s.low = between(-0.28, 0.16);
    s.drift = between(0.03, 0.12);
    s.come = between(0.22, 0.5);
    s.pass = between(0.5, 0.95);
    s.go = between(0.2, 0.55);
    s.reflex = between(4.5, 8.5);
    s.damping = between(0.55, 0.9);
    s.foresee = between(0.8, 1);
    s.zoomTime = between(0.28, 0.75);
    s.leash = between(0.5, 0.8);
    s.sway = handheld ? between(0.0035, 0.008) : between(0.0006, 0.0018);
    s.tilt = handheld ? between(-0.045, 0.045) : between(-0.008, 0.008);
    // Le plus long téléobjectif du sac, et le plus large.
    s.longest = between(4, 10) / DEGREES;
    s.widest = between(48, 62) / DEGREES;
    s.late = 0;
    s.punchAt = Infinity;
    this.hold = between(0.9, 2);
    if (this.shot === 'shoulder') {
      s.come = between(0.14, 0.3);
      s.pass = between(0.55, 1.05);
      // Son zoom est plus court, sauf si la voiture arrive de si loin qu'on n'y verrait qu'un point.
      s.longest = clamp(this.fieldFor(this.look(subject, spot), between(0.05, 0.08), aspect), 6 / DEGREES, between(16, 28) / DEGREES);
    } else if (this.shot === 'zoom') {
      s.come = between(0.12, 0.2);
      s.punchAt = between(0.35, 1);
    } else if (this.shot === 'release') this.hold = between(0.6, 1.1);
    else if (this.shot === 'wait') {
      s.late = between(0.35, 0.9);
      s.come = between(0.16, 0.3);
    }
    for (let i = 0; i < s.phase.length; i++) s.phase[i] = between(0, 100);
    this.time = 0;
    this.passed = false;
    this.gone = false;
    const see = this.look(subject, spot);
    this.fov = this.wanted(subject, spot, see, aspect);
    this.zoomRate = 0;
    const half = this.halfWidth(aspect);
    // Il trouve la voiture dans son viseur, rarement où il la voulait ; ou il attend devant elle, sur la route.
    this.yaw = see.yaw + see.across * half * (this.shot === 'wait' ? between(1.05, 1.3) : s.lead) + half * (s.side + between(-0.25, 0.25));
    this.pitch = see.pitch + this.fov * 0.5 * (s.low + between(-0.15, 0.15));
    this.yawRate = this.shot === 'wait' ? 0 : see.yawRate * between(0.6, 1);
    this.pitchRate = 0;
    this.roll = s.tilt;
  }

  /** Une image : `subject` où la voiture est montrée, `dt` le temps que l'image a fait avancer. */
  update(subject: Subject, spot: Spot, aspect: number, dt: number): void {
    const s = this.settings;
    const see = this.look(subject, spot);
    for (let left = Math.min(dt, 0.1); left > 1e-6; left -= STEP) this.step(subject, spot, see, aspect, Math.min(left, STEP));
    if (see.near < 0) this.passed = true;
    const half = this.halfWidth(aspect);
    this.share = (0.5 * see.extent) / (see.distance * Math.tan(half));
    this.gone = this.passed && Math.abs(wrap(see.yaw - this.yaw)) > 1.25 * half;
    // La main : une dérive lente, un souffle, et le tremblement ; au téléobjectif, le pied en retient l'essentiel.
    const t = this.time, n = (k: number, f: number): number => Math.sin(6.283 * f * t + s.phase[k]) * 0.6 + Math.sin(6.283 * f * 2.37 * t + 1.7 * s.phase[k]) * 0.4;
    const hand = s.sway * clamp(this.fov / 0.6, 0.35, 1.2);
    // L'air que déplace une voiture rapide, tout près, bouscule celui qui tient la caméra.
    const wind = 0.006 * clamp((see.speed - 25) / 60, 0, 1) * clamp(1 - (see.distance - 4) / 14, 0, 1) * (s.sway > 0.003 ? 1 : 0.35);
    this.shakeYaw = hand * (n(0, 0.31) + 0.35 * n(1, 1.9)) + wind * n(2, 7.3);
    this.shakePitch = hand * (0.8 * n(3, 0.27) + 0.35 * n(4, 2.3)) + wind * n(5, 8.1);
    this.roll = s.tilt + 0.6 * hand * n(2, 0.19) + 0.5 * wind * n(1, 6.1);
  }
  shakeYaw = 0;
  shakePitch = 0;

  private step(subject: Subject, spot: Spot, see: View, aspect: number, dt: number): void {
    const s = this.settings;
    this.time += dt;
    // Le zoom : un moteur qui part et s'arrête en douceur, sur ce que la voiture va occuper dans un instant.
    const wanted = Math.log(this.wanted(subject, spot, see, aspect)), now = Math.log(this.fov), w = 2 / s.zoomTime;
    this.zoomRate += (w * w * (wanted - now) - 2 * w * this.zoomRate) * dt;
    // Il ne laisse pas la voiture déborder de beaucoup.
    this.fov = clamp(Math.max(Math.exp(now + this.zoomRate * dt), this.fieldFor(see, 1.15, aspect)), s.longest, s.widest);
    const half = this.halfWidth(aspect);
    const drift = s.drift * Math.sin(0.9 * this.time + s.phase[0]);
    const aimYaw = see.yaw + half * (see.across * s.lead + s.side + drift), aimPitch = see.pitch + 0.5 * this.fov * (s.low + 0.5 * drift);
    const waiting = this.time < s.late && !this.passed && Math.abs(wrap(see.yaw - this.yaw)) > 0.55 * half;
    const following = !(this.shot === 'release' && this.passed && see.across * wrap(see.yaw - this.yaw) > 0.1 * half);
    const k = waiting ? 0 : s.reflex;
    if (waiting || !following) {
      // Il ne suit pas, ou plus : la main retombe.
      this.yawRate *= Math.exp(-dt / 0.35);
    } else this.yawRate += (k * k * wrap(aimYaw - this.yaw) + 2 * s.damping * k * (s.foresee * see.yawRate - this.yawRate)) * dt;
    // En hauteur, il la garde toujours : elle sort du cadre par le côté, pas par le haut.
    const r = s.reflex;
    this.pitchRate += (r * r * (aimPitch - this.pitch) + 2 * 0.9 * r * (see.pitchRate - this.pitchRate)) * dt;
    this.yaw += this.yawRate * dt;
    this.pitch += this.pitchRate * dt;
    const high = see.pitch - this.pitch, highest = 0.3 * this.fov;
    if (Math.abs(high) > highest) this.pitch += (high - Math.sign(high) * highest) * (1 - Math.exp(-dt / 0.09));
    if (waiting || !following) return;
    // Elle peut toucher le bord du cadre, pas en sortir : là, il tire plus fort.
    const off = wrap(see.yaw - this.yaw), most = s.leash * half;
    if (Math.abs(off) > most) {
      const pull = 1 - Math.exp(-dt / 0.09);
      this.yaw += (off - Math.sign(off) * most) * pull;
      this.yawRate += (see.yawRate - this.yawRate) * pull;
    }
  }

  /** La demi-largeur du cadre (rad). */
  private halfWidth(aspect: number): number {
    return Math.atan(Math.tan(0.5 * this.fov) * aspect);
  }

  /** Le champ vertical où la voiture, vue de `extent` mètres de large à `distance`, prend `share` de la largeur. */
  private fieldFor(see: { distance: number; extent: number }, share: number, aspect: number): number {
    return 2 * Math.atan(see.extent / (2 * share * aspect * Math.max(see.distance, 1)));
  }

  private wanted(subject: Subject, spot: Spot, see: View, aspect: number): number {
    const s = this.settings;
    // Il la sent venir : ce qu'elle fera dans un instant compte déjà.
    const soon = 0.3, dx = subject.x + subject.vx * soon - spot.x, dy = subject.y + subject.vy * soon - spot.y, dz = subject.z + subject.vz * soon - spot.z;
    const distance = Math.min(see.distance, Math.hypot(dx, dy, dz));
    let come = s.come;
    if (this.shot === 'zoom' && this.time > s.punchAt) come = mix(come, 0.75, clamp((this.time - s.punchAt) / 0.35, 0, 1));
    const share = see.near > 0 ? mix(s.pass, come, clamp(1.6 * see.near - 0.4, 0, 1)) : mix(s.pass, s.go, clamp(-1.6 * see.near - 0.3, 0, 1));
    const breath = 1 + 0.1 * Math.sin(0.7 * this.time + s.phase[3]);
    return clamp(this.fieldFor({ distance, extent: see.extent }, share * breath, aspect), s.longest, s.widest);
  }

  private look(c: Subject, spot: Spot): View {
    const x = c.x - spot.x, y = c.y + 0.35 * c.height - spot.y, z = c.z - spot.z;
    const flat = Math.max(Math.hypot(x, z), 0.5), distance = Math.max(Math.hypot(flat, y), 0.5), speed = Math.hypot(c.vx, c.vy, c.vz);
    // Le lacet d'une caméra de three.js : nul vers −z, positif vers la gauche.
    const yawRate = (c.vz * -x - c.vx * -z) / (flat * flat);
    const closing = (x * c.vx + y * c.vy + z * c.vz) / distance;
    const going = Math.max(speed, 4);
    const across = clamp((yawRate * flat) / going, -1, 1), near = -closing / going;
    return {
      yaw: Math.atan2(-x, -z), pitch: Math.atan2(y, flat), yawRate, pitchRate: (c.vy * flat - (y * (x * c.vx + z * c.vz)) / flat) / (distance * distance),
      distance, across, near, speed, extent: Math.hypot(across * c.length, Math.sqrt(Math.max(1 - across * across, 0)) * Math.max(c.width, c.height)),
    };
  }
}

interface View {
  yaw: number;
  pitch: number;
  yawRate: number;
  pitchRate: number;
  distance: number;
  /** Ce que la voiture traverse du cadre : −1 vers la droite, 1 vers la gauche, 0 droit sur la caméra. */
  across: number;
  /** 1 : elle arrive ; −1 : elle s'en va. */
  near: number;
  speed: number;
  /** Sa largeur apparente (m). */
  extent: number;
}
