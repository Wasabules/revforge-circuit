// Les réverbères d'une carte de nuit, en données : où ils sont, ce qu'ils éclairent. La carte en fait des poteaux, le décor des flaques de lumière.
import type { V3 } from '../../cars/kit/vec.ts';

export type LampKind = 'mast' | 'lantern' | 'twin' | 'arm' | 'ceiling' | 'spill' | 'flood';

export interface Lamp {
  kind: LampKind;
  /** Le pied, et le cap vers lequel porte la crosse. */
  at: V3;
  heading: number;
  /** L'ampoule. */
  head: V3;
  /** Teinte (sRVB), puissance (celle d'un mât de rue : 1), portée (m). */
  color: number;
  power: number;
  reach: number;
  /** Une lumière sans poteau ni point lumineux visible (une vitrine). */
  hidden?: boolean;
}

export const LAMP_TONES = { sodium: 0xffb46a, warm: 0xffdcb0, white: 0xfff0dc, cold: 0xdce8ff, tunnel: 0xffe2b8 } as const;
