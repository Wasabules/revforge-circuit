// Les réglages de l'image : ce qu'on choisit, les préréglages, et ce qu'on garde d'une visite à l'autre.
import type { ShadowLevel } from '../../maps/types.ts';

export const ANTIALIAS = ['off', 'fxaa', 'smaa', 'msaa2', 'msaa4', 'msaa8', 'taa', 'taau'] as const;
export type Antialias = (typeof ANTIALIAS)[number];
export const SHADOWS = ['off', 'low', 'medium', 'high'] as const satisfies readonly ShadowLevel[];
/** L'échelle de rendu : la part des pixels de l'écran, en long et en large, qui se calculent (au-delà de 1, plus qu'il n'y en a). */
export const SCALES = [0.5, 0.59, 0.67, 0.77, 0.85, 1, 1.25, 1.5, 2] as const;
export const ANISOTROPY = [1, 2, 4, 8, 16] as const;
export const RATES = [0, 60, 30] as const;

export interface Graphics {
  aa: Antialias;
  scale: number;
  /** Baisser l'échelle quand la carte graphique ne tient pas la cadence. */
  dynamic: boolean;
  /** La cadence : 0, celle de l'écran ; sinon, une limite (images par seconde), que l'échelle automatique vise aussi. */
  fps: number;
  sharpness: number;
  shadows: ShadowLevel;
  /** La voiture qu'on conduit : son modèle le plus fin, ou l'allégé. Toujours le même, quelle que soit la vitesse. */
  car: 'light' | 'fine';
  anisotropy: number;
  counter: boolean;
}

export type Scenery = 'low' | 'medium' | 'high';
export const PRESETS = ['low', 'medium', 'high', 'ultra'] as const;
export type Preset = (typeof PRESETS)[number];
type Chosen = Omit<Graphics, 'counter' | 'fps'> & { scenery: Scenery };

export const PRESET: Readonly<Record<Preset, Chosen>> = {
  low: { aa: 'taa', scale: 0.67, dynamic: true, sharpness: 0.5, shadows: 'low', car: 'light', anisotropy: 2, scenery: 'low' },
  medium: { aa: 'taa', scale: 0.85, dynamic: true, sharpness: 0.35, shadows: 'medium', car: 'fine', anisotropy: 4, scenery: 'medium' },
  high: { aa: 'taau', scale: 1, dynamic: true, sharpness: 0.2, shadows: 'high', car: 'fine', anisotropy: 8, scenery: 'high' },
  ultra: { aa: 'taau', scale: 1.25, dynamic: false, sharpness: 0.2, shadows: 'high', car: 'fine', anisotropy: 16, scenery: 'high' },
};

export const graphicsOf = (preset: Preset): Graphics => {
  const { scenery: _, ...g } = PRESET[preset];
  return { ...g, fps: 0, counter: false };
};

/** Le préréglage auquel ces réglages répondent, s'il y en a un. */
export function presetOf(g: Graphics, scenery: Scenery): Preset | null {
  return PRESETS.find((name) => {
    const p = PRESET[name];
    return p.scenery === scenery && (Object.keys(p) as (keyof Chosen)[]).every((k) => k === 'scenery' || p[k] === g[k]);
  }) ?? null;
}

/** Une puce graphique intégrée ou logicielle, à ce qu'en dit le navigateur : elle part du préréglage bas. */
export const modestGpu = (name: string): boolean => /intel|mali|adreno|powervr|videocore|swiftshader|llvmpipe|basic render/i.test(name) && !/arc/i.test(name);

const oneOf = <T>(values: readonly T[], v: unknown, otherwise: T): T => (values.includes(v as T) ? (v as T) : otherwise);

/** Des réglages gardés, ramenés à ce qui existe. */
export function sanitized(kept: unknown, base: Graphics): Graphics {
  const k = (kept && typeof kept === 'object' ? kept : {}) as Partial<Record<keyof Graphics, unknown>>;
  const yes = (v: unknown, otherwise: boolean): boolean => (typeof v === 'boolean' ? v : otherwise);
  return {
    aa: oneOf(ANTIALIAS, k.aa, base.aa),
    scale: oneOf<number>(SCALES, k.scale, base.scale),
    dynamic: yes(k.dynamic, base.dynamic),
    fps: oneOf<number>(RATES, k.fps, base.fps),
    sharpness: typeof k.sharpness === 'number' && k.sharpness >= 0 && k.sharpness <= 1 ? k.sharpness : base.sharpness,
    shadows: oneOf(SHADOWS, k.shadows, base.shadows),
    car: oneOf(['light', 'fine'] as const, k.car, base.car),
    anisotropy: oneOf<number>(ANISOTROPY, k.anisotropy, base.anisotropy),
    counter: yes(k.counter, base.counter),
  };
}

export const samplesOf = (aa: Antialias): number => (aa === 'msaa2' ? 2 : aa === 'msaa4' ? 4 : aa === 'msaa8' ? 8 : 0);
