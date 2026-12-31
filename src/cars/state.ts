// Ce que la voiture dessinée lit à chaque image, et comment le tirer des sorties de la brique véhicule (RevforgeVehicle.output).
import type { VehicleOutput } from '#revforge';
import { isTwoWheeler, type CarPhysics, type SuspensionKind } from './physics.ts';
import { restRider, type RiderVisual } from './open/rider.ts';
import type { V3 } from './kit/vec.ts';

/** Une roue, dans le repère de la voiture (au sol, au milieu de la longueur ; x avant, y gauche, z haut). */
export interface WheelVisual {
  center: V3;
  /** Braquage autour de z (rad, positif à gauche), carrossage par rapport à la caisse (positif : le haut vers la gauche). */
  steer: number;
  camber: number;
  /** Angle et vitesse de rotation (rad, rad/s), positifs en marche avant. */
  spin: number;
  omega: number;
  /** Débattement depuis l'équilibre (m, positif en compression), charge (N), pression de frein (0 à 1), couples (N·m). */
  travel: number;
  load: number;
  brake: number;
  brakeNm: number;
  driveNm: number;
  contact: boolean;
  /** Chaleur du disque (0 froid, 1 rouge) : tenue par `heatDiscs`, ou par le jeu. */
  heat: number;
}

export interface CarVisualState {
  wheels: [WheelVisual, WheelVisual, WheelVisual, WheelVisual];
  /** L'angle du volant (rad, positif à gauche). */
  steeringWheel: number;
  /** Les pédales (0 à 1), la marche arrière, les feux. */
  throttle: number;
  brake: number;
  reverse: boolean;
  lights: boolean;
  indicatorLeft: boolean;
  indicatorRight: boolean;
  /** Vue par les yeux de qui conduit : sa tête ne se dessine pas. */
  inside?: boolean;
  /** Le pilote d'une moto, ce qu'on voit de lui. */
  rider?: RiderVisual;
}

/** La voiture posée, à l'arrêt. */
export function restState(p: CarPhysics): CarVisualState {
  const wheel = (i: number): WheelVisual => {
    const a = i < 2 ? 0 : 1;
    return { center: [p.axleX[a], (i % 2 === 0 ? 1 : -1) * p.halfTrack[a], p.wheelZ[a]], steer: 0, camber: 0, spin: 0, omega: 0, travel: 0, load: 0, brake: 0, brakeNm: 0, driveNm: 0, contact: true, heat: 0 };
  };
  return { wheels: [wheel(0), wheel(1), wheel(2), wheel(3)], steeringWheel: 0, throttle: 0, brake: 0, reverse: false, lights: true, indicatorLeft: false, indicatorRight: false, ...(isTwoWheeler(p.body) ? { rider: restRider() } : {}) };
}

/** Fait tourner un vecteur du monde dans le repère de la caisse (quaternion w, x, y, z). */
export function unrotate(q: readonly number[], v: readonly number[]): V3 {
  const [w, x, y, z] = [q[0], -q[1], -q[2], -q[3]];
  const tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + (y * tz - z * ty), v[1] + w * ty + (z * tx - x * tz), v[2] + w * tz + (x * ty - y * tx)];
}

/**
 * Le carrossage de la roue par rapport à la caisse. La brique rend celui par rapport au sol : sin γ = −axe·n. L'axe, braqué de δ puis
 * penché de θ, vaut (−sin δ, cos δ, 0)·cos θ − z·sin θ ; on résout θ, n étant la normale du sol vue de la caisse.
 */
export function bodyCamber(camber: number, steer: number, n: V3): number {
  const a = -Math.sin(steer) * n[0] + Math.cos(steer) * n[1];
  const r = Math.hypot(a, n[2]);
  if (r < 0.1) return 0;
  return Math.acos(Math.max(-1, Math.min(1, -Math.sin(camber) / r))) - Math.atan2(n[2], a);
}

/**
 * L'état dessiné d'un véhicule, des sorties de la brique. `orientation` : celle de la caisse (par défaut la copie de la brique).
 * La normale du sol n'est pas dans les sorties : le centre de la roue est à l'aplomb du contact le long d'elle.
 */
export function stateFromOutput(p: CarPhysics, out: VehicleOutput, into: CarVisualState, o: { throttle?: number; brake?: number; reverse?: boolean; orientation?: readonly number[]; position?: readonly number[] } = {}): CarVisualState {
  const q = o.orientation ?? out.body.orientation;
  const pos = o.position ?? out.body.position;
  for (let i = 0; i < 4; i++) {
    const s = out.wheels[i], w = into.wheels[i];
    w.center[0] = s.center[0] + p.offset[0];
    w.center[1] = s.center[1] + p.offset[1];
    w.center[2] = s.center[2] + p.offset[2];
    w.steer = s.steer;
    w.spin = s.spinAngle;
    w.omega = s.omega;
    w.travel = s.travelM;
    w.load = s.loadN;
    w.brake = s.brakePressure;
    w.brakeNm = s.brakeNm;
    w.driveNm = s.driveNm;
    w.contact = s.contact;
    if (s.contact) {
      const c = unrotate(q, [s.point[0] - pos[0], s.point[1] - pos[1], s.point[2] - pos[2]]);
      const n: V3 = [s.center[0] - c[0], s.center[1] - c[1], s.center[2] - c[2]];
      const l = Math.hypot(n[0], n[1], n[2]);
      w.camber = l > 0.05 ? bodyCamber(s.camber, s.steer, [n[0] / l, n[1] / l, n[2] / l]) : 0;
      if (Math.abs(w.camber) > 0.3) w.camber = 0;
    }
  }
  into.steeringWheel = out.steeringWheelRad;
  if (o.throttle !== undefined) into.throttle = o.throttle;
  if (o.brake !== undefined) into.brake = o.brake;
  if (o.reverse !== undefined) into.reverse = o.reverse;
  return into;
}

/** Un ordre de grandeur de la chaleur des disques, pour l'image seulement : la puissance freinée les chauffe, l'air les refroidit. */
export function heatDiscs(s: CarVisualState, dt: number): void {
  for (const w of s.wheels) {
    const kw = Math.abs(w.brakeNm * w.omega) / 1000;
    w.heat = Math.max(0, Math.min(1.2, w.heat + dt * (kw / 900 - w.heat * (0.05 + 0.0012 * Math.abs(w.omega)))));
  }
}

/** La part du roulis de la caisse que la roue garde par rapport au sol, par architecture (`axleKinematics`, core/src/chassis.cpp). */
const ROLL_CAMBER: Readonly<Record<SuspensionKind, number>> = { macpherson: 0.85, doubleWishbone: 0.8, multiLink: 0.8, twistBeam: 0.55, rigidAxle: 0, fork: 1, swingArm: 1 };

/**
 * Une pose choisie à la main (le banc sans physique) : la caisse s'enfonce, roule et tangue, les roues restent au sol. Écrit l'état des
 * roues, et rend la pose de la caisse (repère du monde, au centre de gravité).
 */
export function poseState(p: CarPhysics, s: CarVisualState, o: { heave: number; roll: number; pitch: number; steer: number }): { position: V3; orientation: [number, number, number, number] } {
  for (let i = 0; i < 4; i++) {
    const a = i < 2 ? 0 : 1, side = i % 2 === 0 ? 1 : -1;
    const w = s.wheels[i];
    const x = p.axleX[a] - p.offset[0], y = side * p.halfTrack[a];
    // Positif : la roue remonte dans la caisse.
    w.travel = Math.max(-p.rebound[a], Math.min(p.bump[a], o.heave - y * o.roll + x * o.pitch));
    w.center[0] = p.axleX[a];
    w.center[1] = y;
    w.center[2] = p.wheelZ[a] + w.travel;
  }
  for (const a of [0, 1] as const) {
    const roll = p.halfTrack[a] > 0 ? (s.wheels[2 * a].travel - s.wheels[2 * a + 1].travel) / (2 * p.halfTrack[a]) : 0;
    for (const k of [0, 1]) s.wheels[2 * a + k].camber = -(1 - ROLL_CAMBER[p.suspension[a]]) * roll;
  }
  // La direction, sur la loi de la brique : la roue intérieure braque plus.
  const t = Math.tan(o.steer);
  const L = p.wheelbase, half = p.halfTrack[0];
  s.wheels[0].steer = 0.5 * (o.steer + Math.atan((L * t) / (L - half * t)));
  s.wheels[1].steer = 0.5 * (o.steer + Math.atan((L * t) / (L + half * t)));
  const inner = o.steer >= 0 ? s.wheels[0].steer : -s.wheels[1].steer;
  if (inner > p.maxSteer) for (const k of [0, 1]) s.wheels[k].steer *= p.maxSteer / inner;
  s.steeringWheel = o.steer * p.steeringRatio;
  const cr = Math.cos(o.roll / 2), sr = Math.sin(o.roll / 2), cp = Math.cos(o.pitch / 2), sp = Math.sin(o.pitch / 2);
  return { position: [p.offset[0], 0, p.offset[2] - o.heave], orientation: [cr * cp, sr * cp, cr * sp, -sr * sp] };
}
