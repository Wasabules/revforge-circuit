// Les objets qu'on renverse : cônes, barils, pneus, panneaux légers. Le jeu donne leur pose ; un appel de dessin par sorte.
import * as THREE from 'three';
import type { V3 } from '../../cars/kit/vec.ts';
import type { Prop } from '../types.ts';
import type { Layer } from './base.ts';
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

/** La forme de chaque sorte, son origine au sol, au milieu. */
const SHAPES: Record<Prop['kind'], (p: Part) => void> = {
  cone: (p) => {
    block(p, -0.18, -0.18, 0, 0.18, 0.18, 0.03, 0x22262a);
    lathe(p, [[0.135, 0.03, 0xd9541e], [0.105, 0.17, 0xeceae2], [0.076, 0.31, 0xd9541e], [0.055, 0.4, 0xeceae2], [0.038, 0.48, 0xd9541e], [0.026, 0.5, 0xd9541e], [0.012, 0.5, 0x8a3212]], 14);
  },
  barrel: (p) => lathe(p, [[0.28, 0, 0xc23a2c], [0.29, 0.03, 0xc23a2c], [0.29, 0.28, 0xe8e6de], [0.29, 0.56, 0xc23a2c], [0.29, 0.82, 0xc23a2c], [0.28, 0.86, 0x9c2c22], [0.01, 0.86, 0x9c2c22]], 18),
  tyre: (p) => lathe(p, [[0.17, 0.02, 0x17181a], [0.29, 0, 0x1c1d1f], [0.32, 0.05, 0x1c1d1f], [0.32, 0.17, 0x1c1d1f], [0.29, 0.22, 0x1c1d1f], [0.17, 0.2, 0x111213], [0.17, 0.02, 0x111213]], 18),
  board: (p) => {
    block(p, -0.03, -0.7, 0.15, 0.03, 0.7, 1.05, 0xe9e6dc);
    block(p, -0.04, -0.7, 0.38, 0.04, 0.7, 0.62, 0xb5392c);
    block(p, -0.2, -0.62, 0, 0.2, -0.54, 0.16, 0x3a3d40);
    block(p, -0.2, 0.54, 0, 0.2, 0.62, 0.16, 0x3a3d40);
  },
};

export interface PropLayer extends Layer {
  set: (index: number, position: V3, quaternion: readonly [number, number, number, number]) => void;
}

export function propLayer(props: readonly Prop[]): PropLayer {
  const object = new THREE.Group();
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0 });
  const slot: { mesh: THREE.InstancedMesh; at: number }[] = [];
  const meshes: THREE.InstancedMesh[] = [];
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
    meshes.push(mesh);
    object.add(mesh);
  }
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
    },
    dispose: () => {
      for (const m of meshes) m.dispose();
      material.dispose();
    },
  };
}
