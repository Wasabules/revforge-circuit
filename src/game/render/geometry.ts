// Les maillages d'une voiture en tableaux prêts pour la carte graphique : calculés dans un worker (un niveau fin prend deux secondes), assemblés
// dans la page. Le même compactage que `toGeometry` (src/cars/car.ts).
import { buildSoups } from '../../cars/car.ts';
import { CLOSED_DESIGNS } from '../../cars/designs/index.ts';
import { OPEN_DESIGNS } from '../../cars/open/index.ts';
import type { Lod } from '../../cars/body/kit.ts';
import { buildChassis, type Chassis, type ChassisSpec } from '../../cars/chassis/build.ts';
import { withoutSurfaces } from '../../cars/kit/geo.ts';
import type { Soup } from '../../cars/kit/soup.ts';
import { isOpen, type CarPhysics } from '../../cars/physics.ts';

export interface PackedMesh {
  position: Float32Array;
  normal: Int16Array;
  color: Uint16Array;
  surf: Uint8Array;
  index: Uint16Array | Uint32Array;
  skinIndex?: Uint8Array;
  skinWeight?: Uint16Array;
  triangles: number;
}
export interface PackedLod {
  lod: Lod;
  /** Absent d'un engin à ciel ouvert : son dessin rend son squelette lui-même. */
  spec: ChassisSpec | null;
  meshes: Record<string, PackedMesh>;
  ms: number;
}

function pack(s: Soup, skinned: boolean): PackedMesh {
  const n = s.vertices;
  const normal = new Int16Array(4 * n), color = new Uint16Array(4 * n), surf = new Uint8Array(4 * n);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) {
      normal[4 * i + k] = Math.round(Math.max(-1, Math.min(1, s.nor[3 * i + k])) * 32767);
      color[4 * i + k] = Math.round(Math.max(0, Math.min(1, s.col[3 * i + k])) * 65535);
      surf[4 * i + k] = Math.round(Math.max(0, Math.min(1, s.srf[4 * i + k])) * 255);
    }
    color[4 * i + 3] = 65535;
    surf[4 * i + 3] = s.srf[4 * i + 3];
  }
  const m: PackedMesh = { position: new Float32Array(s.pos), normal, color, surf, index: n > 65535 ? new Uint32Array(s.idx) : new Uint16Array(s.idx), triangles: s.triangles };
  if (skinned) {
    m.skinIndex = new Uint8Array(4 * n);
    m.skinWeight = new Uint16Array(4 * n);
    for (let i = 0; i < n; i++) {
      m.skinIndex[4 * i] = s.skinI[2 * i];
      m.skinIndex[4 * i + 1] = s.skinI[2 * i + 1];
      m.skinWeight[4 * i] = Math.round(s.skinW[2 * i] * 65535);
      m.skinWeight[4 * i + 1] = 65535 - m.skinWeight[4 * i];
    }
  }
  return m;
}

const specs = new Map<string, ChassisSpec>();

export function packLod(p: CarPhysics, lod: Lod): PackedLod {
  const t0 = performance.now();
  const { soups } = buildSoups(p, lod);
  const key = JSON.stringify(p);
  let spec = specs.get(key) ?? null;
  if (!spec && !isOpen(p.body)) {
    // Ce qu'il faut au squelette (roues, colonne, hauteurs) ne dépend pas du niveau : le plus simple suffit.
    spec = CLOSED_DESIGNS[p.body].build(p, 3).chassis;
    specs.set(key, spec);
  }
  const meshes: PackedLod['meshes'] = {};
  for (const [name, s] of Object.entries(soups)) if (s && s.triangles > 0) meshes[name] = pack(s, name === 'rig' || name === 'blur');
  return { lod, spec, meshes, ms: performance.now() - t0 };
}

/** Le squelette seul, refait dans la page. Celui d'une voiture fermée est le même aux niveaux 0 et 1, et aux niveaux 2 et 3 ; une moto et une monoplace
 *  en ont un par niveau, sauf aux deux premiers. */
export const rigLevel = (p: CarPhysics, lod: Lod): Lod => (lod <= 1 ? 1 : isOpen(p.body) ? lod : 3);
export const rigOf = (p: CarPhysics, spec: ChassisSpec | null, lod: Lod): Chassis => withoutSurfaces(() => (isOpen(p.body) ? OPEN_DESIGNS[p.body].build(p, rigLevel(p, lod)).chassis : buildChassis(p, spec!, rigLevel(p, lod))));

export const buffersOf = (p: PackedLod): ArrayBuffer[] => Object.values(p.meshes).flatMap((m) => [m.position, m.normal, m.color, m.surf, m.index, m.skinIndex, m.skinWeight].filter((a) => a !== undefined).map((a) => a.buffer as ArrayBuffer));
