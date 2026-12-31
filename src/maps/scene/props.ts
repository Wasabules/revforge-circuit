// Les objets qu'on renverse : cônes, barils, pneus, panneaux légers. Le jeu donne leur pose ; un appel de dessin par sorte.
import * as THREE from 'three';
import type { V3 } from '../../cars/kit/vec.ts';
import type { Prop } from '../types.ts';
import type { Layer } from './base.ts';
import { toLight, touches, type Spot } from './cascades.ts';
import { casterMaterial } from './decor.ts';
import type { ShadowSource } from './sunShadows.ts';
import { clamp } from '../kit/num.ts';

interface Part {
  pos: number[];
  nor: number[];
  col: number[];
  idx: number[];
}

const color = new THREE.Color();
function lathe(p: Part, profile: readonly (readonly [number, number, number])[], sides: number): void {
  // [rayon, hauteur, couleur] ; la couleur vaut jusqu'au point suivant.
  for (let i = 0; i + 1 < profile.length; i++) {
    const [r0, z0, c] = profile[i], [r1, z1] = profile[i + 1];
    color.setHex(c, THREE.SRGBColorSpace);
    const nz = r0 - r1, nr = z1 - z0, l = Math.hypot(nz, nr) || 1;
    const base = p.pos.length / 3;
    for (let k = 0; k <= sides; k++) {
      const a = (2 * Math.PI * k) / sides, cs = Math.cos(a), sn = Math.sin(a);
      for (const [r, z] of [[r0, z0], [r1, z1]]) {
        p.pos.push(r * cs, r * sn, z);
        p.nor.push((cs * nr) / l, (sn * nr) / l, nz / l);
        p.col.push(color.r, color.g, color.b);
      }
    }
    for (let k = 0; k < sides; k++) {
      const a = base + 2 * k;
      p.idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  }
}
function block(p: Part, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, c: number): void {
  color.setHex(c, THREE.SRGBColorSpace);
  const face = (q: number[][], n: number[]): void => {
    const base = p.pos.length / 3;
    for (const v of q) {
      p.pos.push(...v);
      p.nor.push(...n);
      p.col.push(color.r, color.g, color.b);
    }
    p.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  face([[x0, y1, z0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1]], [-1, 0, 0]);
  face([[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]], [1, 0, 0]);
  face([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [0, -1, 0]);
  face([[x1, y1, z0], [x0, y1, z0], [x0, y1, z1], [x1, y1, z1]], [0, 1, 0]);
  face([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1]);
  face([[x0, y1, z0], [x1, y1, z0], [x1, y0, z0], [x0, y0, z0]], [0, 0, -1]);
}

/** Une boule posée au sol, en fuseaux de couleurs. */
function gores(p: Part, r: number, colors: readonly number[], rows: number): void {
  const sides = 2 * colors.length;
  const base = p.pos.length / 3;
  // Un fuseau a ses propres sommets : sa couleur est franche.
  for (let k = 0; k < sides; k++) for (const e of [0, 0.5, 1]) {
    color.setHex(colors[k % colors.length], THREE.SRGBColorSpace);
    const a = (2 * Math.PI * (k + e)) / sides;
    for (let j = 0; j <= rows; j++) {
      const b = (Math.PI * j) / rows, n = [Math.sin(b) * Math.cos(a), Math.sin(b) * Math.sin(a), -Math.cos(b)];
      p.pos.push(r * n[0], r * n[1], r + r * n[2]);
      p.nor.push(...n);
      p.col.push(color.r, color.g, color.b);
    }
  }
  const row = rows + 1;
  for (let k = 0; k < sides; k++) for (const h of [0, 1]) for (let j = 0; j < rows; j++) {
    const a = base + (3 * k + h) * row + j, b = a + row;
    if (j > 0) p.idx.push(a, b, b + 1);
    if (j + 1 < rows) p.idx.push(a, b + 1, a + 1);
  }
}

/** La forme de chaque sorte, son origine au sol, au milieu. */
const SHAPES: Record<Prop['kind'], (p: Part) => void> = {
  cone: (p) => {
    block(p, -0.18, -0.18, 0, 0.18, 0.18, 0.03, 0x22262a);
    lathe(p, [[0.135, 0.03, 0xd9541e], [0.105, 0.17, 0xeceae2], [0.076, 0.31, 0xd9541e], [0.055, 0.4, 0xeceae2], [0.038, 0.48, 0xd9541e], [0.026, 0.5, 0xd9541e], [0.012, 0.5, 0x8a3212]], 14);
  },
  barrel: (p) => lathe(p, [[0.28, 0, 0xc23a2c], [0.29, 0.03, 0xc23a2c], [0.29, 0.28, 0xe8e6de], [0.29, 0.56, 0xc23a2c], [0.29, 0.82, 0xc23a2c], [0.28, 0.86, 0x9c2c22], [0.01, 0.86, 0x9c2c22]], 18),
  bin: (p) => lathe(p, [[0.21, 0, 0x22352c], [0.23, 0.03, 0x2c4538], [0.28, 0.84, 0x2c4538], [0.3, 0.86, 0x1a2620], [0.3, 0.93, 0x3a5a4a], [0.2, 0.99, 0x3a5a4a], [0.01, 1.0, 0x3a5a4a]], 14),
  tyre: (p) => lathe(p, [[0.17, 0.02, 0x17181a], [0.29, 0, 0x1c1d1f], [0.32, 0.05, 0x1c1d1f], [0.32, 0.17, 0x1c1d1f], [0.29, 0.22, 0x1c1d1f], [0.17, 0.2, 0x111213], [0.17, 0.02, 0x111213]], 18),
  board: (p) => {
    block(p, -0.03, -0.7, 0.15, 0.03, 0.7, 1.05, 0xe9e6dc);
    block(p, -0.04, -0.7, 0.38, 0.04, 0.7, 0.62, 0xb5392c);
    block(p, -0.2, -0.62, 0, 0.2, -0.54, 0.16, 0x3a3d40);
    block(p, -0.2, 0.54, 0, 0.2, 0.62, 0.16, 0x3a3d40);
  },
  pin: (p) => lathe(p, [[0.2, 0, 0x2a2c30], [0.26, 0.05, 0xf2efe6], [0.33, 0.35, 0xf2efe6], [0.37, 0.7, 0xf2efe6], [0.34, 1, 0xf2efe6], [0.25, 1.26, 0xc4262b], [0.2, 1.38, 0xf2efe6], [0.165, 1.5, 0xc4262b], [0.15, 1.62, 0xf2efe6], [0.16, 1.76, 0xf2efe6], [0.2, 1.9, 0xf2efe6], [0.2, 2.02, 0xf2efe6], [0.15, 2.13, 0xf2efe6], [0.01, 2.18, 0xf2efe6]], 16),
  ball: (p) => gores(p, 0.9, [0xe23b3b, 0xf4f1e8, 0xf2b61f, 0x2f7fd0], 12),
  crate: (p) => {
    block(p, -0.445, -0.445, 0.005, 0.445, 0.445, 0.895, 0xc49a66);
    // Le ruban adhésif, et l'ombre des rabats.
    block(p, -0.449, -0.05, 0.55, 0.449, 0.05, 0.899, 0xe3cb9c);
    block(p, -0.447, -0.012, 0.002, 0.447, 0.012, 0.549, 0x8f6c42);
    block(p, -0.25, -0.449, 0.18, 0.05, 0.449, 0.4, 0xeee7d6);
  },
  domino: (p) => {
    block(p, -0.25, -0.7, 0, 0.25, 0.7, 2.5, 0xffffff);
    block(p, -0.254, -0.54, 1.23, 0.254, 0.54, 1.27, 0x2a2c30);
    for (const [y, z] of [[-0.34, 2.05], [0.34, 1.7], [0, 0.625], [-0.34, 0.95], [0.34, 0.3]]) block(p, -0.254, y - 0.1, z - 0.1, 0.254, y + 0.1, z + 0.1, 0x2a2c30);
  },
};

/** Les teintes de celles qui en changent d'un objet à l'autre, dans l'ordre où la carte les pose. */
const TINTS: Partial<Record<Prop['kind'], readonly number[]>> = {
  crate: [0xffffff, 0xf0e6d6, 0xfff4e2, 0xe6dac6],
  domino: [0xe5483f, 0xf08a2c, 0xf2c230, 0x59b04a, 0x2f9fb8, 0x3f6fd0, 0x8a55c4],
};

export interface PropLayer extends Layer {
  collect: ShadowSource['collect'];
  loose: NonNullable<ShadowSource['loose']>;
  set: (index: number, position: V3, quaternion: readonly [number, number, number, number]) => void;
}

export function propLayer(props: readonly Prop[]): PropLayer {
  const object = new THREE.Group();
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0 });
  const slot: { mesh: THREE.InstancedMesh; at: number }[] = [];
  const meshes: THREE.InstancedMesh[] = [];
  // L'ombre des objets encore en place, dans la deuxième cascade : ils y sont fixes jusqu'à ce qu'on les renverse.
  const still: THREE.InstancedMesh[] = [], stillMaterial = casterMaterial();
  const at = props.map((p) => [...p.pose.position] as [number, number, number]);
  const moved = new Set<number>(), fresh = new Set<number>(), gone = new THREE.Matrix4().makeScale(0, 0, 0);
  for (const kind of Object.keys(SHAPES) as Prop['kind'][]) {
    const mine = props.map((p, i) => ({ p, i })).filter((x) => x.p.kind === kind);
    if (!mine.length) continue;
    const part: Part = { pos: [], nor: [], col: [], idx: [] };
    SHAPES[kind](part);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(part.pos), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(part.nor), 3));
    g.setAttribute('color', new THREE.BufferAttribute(Uint8Array.from(part.col, (v) => Math.round(255 * clamp(v, 0, 1))), 3, true));
    g.setIndex(part.idx);
    const mesh = new THREE.InstancedMesh(g, material, mine.length);
    mesh.name = `objets_${kind}`;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    const m = new THREE.Matrix4();
    mine.forEach(({ p, i }, k) => {
      m.makeRotationZ(p.pose.heading).setPosition(...p.pose.position);
      mesh.setMatrixAt(k, m);
      slot[i] = { mesh, at: k };
    });
    const tints = TINTS[kind];
    if (tints) mine.forEach((_, k) => mesh.setColorAt(k, color.setHex(tints[k % tints.length], THREE.SRGBColorSpace)));
    meshes.push(mesh);
    object.add(mesh);
    const shadow = new THREE.InstancedMesh(g, stillMaterial, mine.length);
    shadow.instanceMatrix.copy(mesh.instanceMatrix);
    shadow.frustumCulled = false;
    shadow.matrixAutoUpdate = shadow.matrixWorldAutoUpdate = false;
    shadow.matrixWorld.makeRotationX(-Math.PI / 2);
    shadow.name = `ombre_objets_${kind}`;
    still.push(shadow);
  }
  const spot: Spot = { u: 0, v: 0, w: 0 };
  const matrix = new THREE.Matrix4(), quat = new THREE.Quaternion();
  return {
    object,
    set: (index, position, q) => {
      const s = slot[index];
      if (!s) return;
      quat.set(q[1], q[2], q[3], q[0]);
      matrix.makeRotationFromQuaternion(quat).setPosition(position[0], position[1], position[2]);
      s.mesh.setMatrixAt(s.at, matrix);
      s.mesh.instanceMatrix.needsUpdate = true;
      // Se tasser de quelques centimètres n'est pas quitter sa place.
      const p = at[index];
      if (!moved.has(index) && Math.hypot(position[0] - p[0], position[1] - p[1], position[2] - p[2]) < 0.05) return;
      for (let i = 0; i < 3; i++) p[i] = position[i];
      if (moved.has(index)) return;
      moved.add(index);
      fresh.add(index);
      const shadow = still[meshes.indexOf(s.mesh)];
      shadow.setMatrixAt(s.at, gone);
      shadow.instanceMatrix.needsUpdate = true;
    },
    loose: (each) => {
      for (const i of moved) each(at[i], fresh.has(i));
      fresh.clear();
    },
    collect: (k, size, box, axes, out) => {
      if (k !== 1 || !props.some((p) => touches(size, box, toLight(axes, ...p.pose.position, spot).u, spot.v, 1))) return;
      out.push(...still);
    },
    dispose: () => {
      for (const m of [...meshes, ...still]) m.dispose();
      stillMaterial.dispose();
      material.dispose();
    },
  };
}
