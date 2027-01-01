// Ce qui passe entre la physique (dans un worker, ou dans la page) et l'affichage : les messages, et la disposition d'un instantané, un seul
// tableau de nombres réutilisé d'un envoi à l'autre.
import type { ShiftModeName } from '#revforge';
import type { MapId } from '../../maps/types.ts';
import type { CarSetup } from '../physics/carHost.ts';
import type { GameTyre, Handling } from './handling.ts';

// ── L'instantané ──
export const HEAD = {
  time: 0, wall: 1, cars: 2, sparks: 3, props: 4, stepMs: 5, stepWorstMs: 6, awake: 7,
  lapState: 8, lapTime: 9, lastLap: 10, bestLap: 11, gate: 12, delta: 13, laps: 14, routeIndex: 15, sector: 16, sectorDelta: 17, sectorAt: 18, gates: 19,
  scale: 20, behind: 21, steps: 22, wrongWay: 23, gapMs: 24,
} as const;
export const HEAD_SIZE = 32;

export const CAR = {
  position: 0, orientation: 3, velocity: 7, angular: 10, acceleration: 13,
  rpm: 16, idleRpm: 17, redlineRpm: 18, gear: 19, gears: 20, engineThrottle: 21, load: 22, boost: 23, clutch: 24, flags: 25, selector: 26, speed: 27,
  steeringWheel: 28, throttle: 29, brake: 30, handbrake: 31, aids: 32, impact: 33, steeringTorque: 34, yawTarget: 35, sideslip: 36, coolantC: 37,
  oilC: 38, fuelLph: 39, reversing: 40, roof: 41, torqueNm: 42, powerKw: 43, turboRpm: 44, manual: 45, rescues: 46,
  /** Le pilote d'une moto : 0 pour une voiture. Son buste (m), son pied à terre (1 à gauche, −1 à droite), ce qu'il tient en l'air (1 l'avant, −1 l'arrière). */
  lean: 47, pitch: 48, barAngle: 49, lateral: 50, forward: 51, tuck: 52, foot: 53, fallen: 54, held: 55, leanLimit: 56, shift: 57,
} as const;
export const CAR_HEAD = 60;
export const WHEEL = {
  center: 0, spin: 3, omega: 4, steer: 5, camber: 6, slipRatio: 7, slipAngle: 8, slipX: 9, slipY: 10, load: 11, fx: 12, fy: 13, peakX: 14, peakY: 15,
  gripUsed: 16, travel: 17, travelMs: 18, relief: 19, driveNm: 20, brakeNm: 21, brake: 22, contact: 23, surface: 24, point: 25,
} as const;
export const WHEEL_SIZE = 28;
export const CAR_SIZE = CAR_HEAD + 4 * WHEEL_SIZE;
export const MAX_CARS = 8;
export const SPARK_SIZE = 8;
export const MAX_SPARKS = 12;
export const PROP_SIZE = 8;
export const MAX_PROPS = 64;
export const SPARKS_AT = HEAD_SIZE + MAX_CARS * CAR_SIZE;
export const PROPS_AT = SPARKS_AT + MAX_SPARKS * SPARK_SIZE;
export const SNAPSHOT_SIZE = PROPS_AT + MAX_PROPS * PROP_SIZE;

export const carAt = (k: number): number => HEAD_SIZE + k * CAR_SIZE;
export const wheelAt = (car: number, i: number): number => carAt(car) + CAR_HEAD + i * WHEEL_SIZE;

// ── Les commandes ──
/** Ce que fait le joueur : des touches, une manette ou un écran tactile. Les pédales et le volant d'un clavier se dosent au pas de la physique. */
export interface PlayerInput {
  keys: boolean;
  /** Touches : −1 (droite), 0 ou 1 (gauche) ; manette : le stick, de −1 à 1 (positif à gauche) ; volant : sa part de la course. */
  steer: number;
  /** Un vrai volant : son angle au bout de sa course, d'un côté (rad) ; infini, il va jusqu'à la butée de celui de la voiture ; 0, ce n'est pas un volant. */
  wheel: number;
  throttle: number;
  brake: number;
  handbrake: number;
  /** La pédale d'embrayage : 1 enfoncée. */
  clutch: number;
  /** Le levier d'une grille en H : le rapport où il est, 0 au point mort, −1 en marche arrière ; nul, sans levier. */
  lever: number | null;
  /** Le poids du pilote d'une moto : 1 en arrière (elle cabre), −1 en avant (elle lève l'arrière). */
  shift: number;
}

export interface Aids {
  abs: boolean;
  traction: boolean;
  stability: boolean;
}

export interface PlayerSettings {
  manual: boolean;
  /** En manuelle, l'embrayage tout au pied : le jeu ne le presse plus à la place du joueur, et le moteur peut caler. */
  clutchFoot: boolean;
  shiftMode: ShiftModeName;
  aids: Aids;
  steeringAssist: boolean;
  /** Boîte automatique : la pédale de frein tenue à l'arrêt passe la marche arrière. */
  autoReverse: boolean;
  /** Les pneus, « auto » selon la carte ; et le style de conduite (handling.ts). */
  tyre: GameTyre;
  handling: Handling;
  /** La glisse voulue (slide.ts) : le frein à main ou un rapport tombé écartent les aides. */
  slides: boolean;
}

export type Command =
  | { name: 'shift'; direction: 1 | -1 }
  | { name: 'reverse' }
  | { name: 'crank' }
  | { name: 'rescue' }
  | { name: 'restart' }
  | { name: 'start'; spawn: number }
  | { name: 'auto'; on: boolean }
  | { name: 'place'; x: number; y: number; heading: number; speed: number };

/** Le meilleur tour gardé : son temps, et le temps à chaque point du tracé (pour l'écart continu). */
export interface BestLap {
  seconds: number;
  gates: number[];
  trace: Float32Array;
}

export type ToSim =
  | { type: 'init'; wasm: ArrayBuffer | null; map: MapId | 'secours'; cars: CarSetup[]; settings: PlayerSettings; best: (BestLap | null)[]; opponents: number; skill: number }
  | { type: 'input'; input: PlayerInput }
  | { type: 'settings'; settings: PlayerSettings }
  | { type: 'command'; command: Command }
  | { type: 'scale'; scale: number }
  | { type: 'pause'; paused: boolean }
  | { type: 'sound'; slot: number; car: number; port: MessagePort | null }
  | { type: 'recycle'; buffer: ArrayBuffer }
  | { type: 'describe'; map: MapId | 'secours' }
  | { type: 'prepare'; map: MapId | 'secours' }
  | { type: 'stop' };

/** Ce qu'un écran d'accueil dit d'une carte : ses tracés, sa longueur, son dénivelé, ses revêtements (part du tracé et de ses abords). */
export interface MapInfo {
  routes: { points: Float32Array; closed: boolean }[];
  bounds: { x0: number; x1: number; y0: number; y1: number };
  /** Les murs, pour la vignette d'une carte sans tracé : x0, y0, x1, y1 par pan. */
  walls: Float32Array;
  length: number;
  climb: number;
  low: number;
  high: number;
  surfaces: { name: string; share: number }[];
  ms: number;
}

export type FromSim =
  | { type: 'ready'; cars: number; ms: number }
  | { type: 'snapshot'; buffer: ArrayBuffer }
  | { type: 'best'; route: number; best: BestLap }
  | { type: 'described'; map: MapId | 'secours'; info: MapInfo | null; message?: string }
  | { type: 'error'; message: string };
