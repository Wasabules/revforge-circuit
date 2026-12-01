import type { PlayerSettings } from './protocol.ts';

export const DEFAULT_SETTINGS: PlayerSettings = { manual: false, shiftMode: 'normal', aids: { abs: true, traction: true, stability: true }, steeringAssist: true, autoReverse: true, tyre: 'body' };
