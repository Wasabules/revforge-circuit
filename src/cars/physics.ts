// Ce que la physique dit de la voiture : le montage de la brique véhicule (RevforgeVehicle.mount), les sorties d'échappement (les sources
// du son), et le préréglage (transmission, moteur, jante). Aucune dimension d'ensemble n'est saisie ici : le dessin s'y plie.
import type { VehicleMount } from '#revforge';
import type { V3 } from './kit/vec.ts';

export type BodyId = 'city' | 'compact' | 'coupe' | 'supercar' | 'van' | 'retro';
export const BODY_IDS: readonly BodyId[] = ['city', 'compact', 'coupe', 'supercar', 'van', 'retro'];

/** L'architecture d'un train, comme `Suspension` dans core/include/revforge/chassis.hpp. */
export type SuspensionKind = 'macpherson' | 'doubleWishbone' | 'twistBeam' | 'multiLink' | 'rigidAxle';
/**
 * Les trains de chaque carrosserie, recopiés de `chassisChoiceOf` (core/src/chassis.cpp) : le montage ne les rend pas.
 * tests/dimensions.test.ts les compare à la source quand le dépôt de Revforge est à côté.
 */
export const SUSPENSIONS: Readonly<Record<BodyId, readonly [SuspensionKind, SuspensionKind]>> = {
  city: ['macpherson', 'twistBeam'],
  compact: ['macpherson', 'twistBeam'],
  coupe: ['macpherson', 'multiLink'],
  supercar: ['doubleWishbone', 'multiLink'],
  van: ['macpherson', 'twistBeam'],
  retro: ['macpherson', 'rigidAxle'],
};

/** La largeur des pneus (m), celle des montes que nomme core/src/chassis.cpp, ramenée à ce que la voie et la largeur laissent de place. */
const TYRE_WIDTH: Readonly<Record<BodyId, readonly [number, number]>> = {
  city: [0.185, 0.185],
  compact: [0.225, 0.225],
  coupe: [0.235, 0.235],
  supercar: [0.245, 0.305],
  van: [0.215, 0.215],
  retro: [0.195, 0.195],
};
/** Ce que le flanc du pneu garde de retrait sous l'aile (m). */
const TYRE_INSET = 0.006;

/** Le préréglage, tel que l'écrit presets.json (les champs que le dessin lit). */
export interface PresetCar {
  id: string;
  body?: string;
  drive?: string;
  placement?: string;
  cylinders?: number;
  layout?: string;
  displacementCc?: number;
  rimInch?: number;
  aspiration?: string;
  routing?: string;
  electric?: boolean;
  /** Le régime que tient le launch control ; absent, la voiture n'en a pas. */
  launchRpm?: number;
}

export interface Outlet {
  at: V3;
  radius: number;
}

export interface CarPhysics {
  body: BodyId;
  preset: PresetCar;
  /** Repère de la voiture (au sol, au milieu de la longueur ; x avant, y gauche, z haut) = repère de la caisse + offset. */
  offset: V3;
  length: number;
  width: number;
  height: number;
  front: number;
  rear: number;
  /** Avant, arrière. */
  axleX: [number, number];
  halfTrack: [number, number];
  wheelZ: [number, number];
  tyreRadius: [number, number];
  tyreWidth: [number, number];
  rimRadius: [number, number];
  bump: [number, number];
  rebound: [number, number];
  maxSteer: number;
  steeringRatio: number;
  wheelbase: number;
  seat: V3;
  suspension: readonly [SuspensionKind, SuspensionKind];
  outlets: Outlet[];
  drive: 'front' | 'rear' | 'all';
  placement: 'front' | 'mid' | 'rear';
}

const BODY_BY_CODE: readonly BodyId[] = BODY_IDS;

/** `exhaust` : les sources exhaustA et exhaustB de la voix de ce préréglage (repère de la voiture), de `sourcePosition`. */
export function physicsOf(mount: VehicleMount, exhaust: readonly [V3, V3], preset: PresetCar): CarPhysics {
  const body = BODY_BY_CODE[mount.body];
  const offset: V3 = [...mount.acousticOffset];
  const axleX: [number, number] = [mount.axleXM[0] + offset[0], mount.axleXM[1] + offset[0]];
  // Le point d'attache est à la pleine compression : la roue à l'équilibre est plus bas du débattement.
  const wheelZ: [number, number] = [mount.attachment[0][2] - mount.bumpTravelM[0] + offset[2], mount.attachment[2][2] - mount.bumpTravelM[1] + offset[2]];
  const rimRadius = [0, 1].map((k) => {
    // Le rayon de roulement est le rayon libre moins le tiers de l'écrasement (chassis.cpp) ; wheelRadiusM (powertrain.cpp) le tire de la jante.
    const rolling = mount.tyreRadiusM[k] - (mount.tyreRadiusM[k] - wheelZ[k]) / 3;
    const inch = Math.round((rolling - 0.123) / 0.0107);
    return (inch * 0.0254) / 2;
  }) as [number, number];
  const rear = -mount.bodyLengthM / 2;
  // La source est à 0,61 rayon en aval de la bouche, elle-même 30 mm derrière la voiture (carAcousticsOf).
  const outlet = (p: V3): Outlet => {
    const radius = Math.max((rear - 0.03 - p[0]) / 0.61, 0.016);
    return { at: [p[0] + 0.61 * radius, p[1], p[2]], radius };
  };
  const dual = Math.abs(exhaust[0][1] - exhaust[1][1]) > 0.01;
  const tyreWidth = [0, 1].map((k) => Math.min(TYRE_WIDTH[body][k], 2 * (mount.bodyWidthM / 2 - mount.halfTrackM[k] - TYRE_INSET))) as [number, number];
  return {
    body,
    preset,
    offset,
    length: mount.bodyLengthM,
    width: mount.bodyWidthM,
    height: mount.bodyHeightM,
    front: mount.bodyLengthM / 2,
    rear,
    axleX,
    halfTrack: [...mount.halfTrackM],
    wheelZ,
    tyreRadius: [...mount.tyreRadiusM],
    tyreWidth,
    rimRadius,
    bump: [...mount.bumpTravelM],
    rebound: [...mount.reboundTravelM],
    maxSteer: mount.maxSteerRad,
    steeringRatio: mount.steeringRatio,
    wheelbase: mount.wheelbaseM,
    seat: [...mount.seat],
    suspension: SUSPENSIONS[body],
    outlets: dual ? [outlet(exhaust[0]), outlet(exhaust[1])] : [outlet(exhaust[0])],
    drive: (preset.drive as CarPhysics['drive']) ?? 'front',
    placement: (preset.placement as CarPhysics['placement']) ?? 'front',
  };
}
