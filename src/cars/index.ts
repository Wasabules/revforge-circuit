// L'entrée du module : ce dont se servent le showroom et le futur jeu.
export { CarModel, Garage, LODS, buildSoups, type CarOptions, type CarStats } from './car.ts';
export { CLOSED_DESIGNS, DESIGNS, paintsOf, type Design } from './designs/index.ts';
export { CAR_ENGINES, CAR_PRESETS, engineFor, loadLibrary, physicsFor, presetOf, readAllPhysics, readPhysics } from './library.ts';
export type { PaintSpec } from './materials.ts';
export { BODY_IDS, CLOSED_BODIES, OPEN_BODIES, SUSPENSIONS, TWO_WHEELERS, isOpen, isTwoWheeler, physicsOf, styled, type BodyId, type ClosedBodyId, type OpenBodyId, type CarPhysics, type Outlet, type SuspensionKind } from './physics.ts';
export { bodyCamber, heatDiscs, poseState, restState, stateFromOutput, type CarVisualState, type WheelVisual } from './state.ts';
