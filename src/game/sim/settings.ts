import type { PlayerSettings } from './protocol.ts';

export const DEFAULT_SETTINGS: PlayerSettings = { manual: false, clutchFoot: false, shiftMode: 'sport', aids: { abs: true, traction: true, stability: true }, steeringAssist: true, autoReverse: true, tyre: 'auto', handling: 'sport', slides: true };
