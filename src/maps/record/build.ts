// Ce qui est debout sur la Grande Droite : les portiques, les bornes et les panneaux de freinage en mousse, les balises du bord, les bottes de foin, et les
// éoliennes, dont les pales tournent.
import * as THREE from 'three';
import type { V3 } from '../../cars/kit/vec.ts';
import type { Ground } from '../kit/ground.ts';
import type { Layer } from '../scene/base.ts';
import { deepen } from '../scene/deep.ts';
import { Decor, paint } from '../scene/decor.ts';
import { GANTRY, LENGTH, LINE, POSTS_Y, TONES, TURBINE, TURBINES, type Gantry } from './plan.ts';

const STEEL = paint(0xc3c8cb, 0.45, 0.3), WHITE = paint(0xf6f4ec, 0.6), DARK = paint(0x2a2f34, 0.6);

/** Un portique : deux pylônes en treillis, une poutre en treillis, un bandeau écrit des deux côtés. */
export function gantry(d: Decor, ground: Ground, g: Gantry): void {
  const { half, z } = GANTRY, h = 4.6, top = z + h, at: V3 = [g.x, 0, ground.height(g.x, 0)];
  d.frame(at, -Math.PI / 2);
  for (const s of [-1, 1]) {
    const c = s * half, P = (u: number, v: number, w: number): number[] => [c + u, v, w];
    d.box(c - 1.1, -1.1, -0.4, c + 1.1, 1.1, 0.5, paint(0xa9a59b, 0.9), 'z');
    for (const u of [-0.8, 0.8]) for (const v of [-0.8, 0.8]) d.bar(P(u, v, 0.3), P(u, v, top), 0.2, STEEL);
    for (let w = 0.5, k = 0; w + 1.9 <= top; w += 1.9, k++) {
      const q = k % 2 ? 1 : -1;
      for (const v of [-0.8, 0.8]) d.bar(P(-0.8 * q, v, w), P(0.8 * q, v, w + 1.9), 0.1, STEEL);
      for (const u of [-0.8, 0.8]) d.bar(P(u, 0.8 * q, w), P(u, -0.8 * q, w + 1.9), 0.1, STEEL);
    }
  }
  for (const v of [-0.8, 0.8]) for (const w of [z, top]) d.bar([-half, v, w], [half, v, w], 0.24, STEEL);
  const bays = 20, wide = (2 * half) / bays;
  for (let k = 0; k < bays; k++) {
    const a = -half + k * wide, q = k % 2;
    for (const v of [-0.8, 0.8]) d.bar([a, v, q ? z : top], [a + wide, v, q ? top : z], 0.12, STEEL);
    d.bar([a, -0.8, z], [a, 0.8, z], 0.1, STEEL);
  }
  const tone = paint(g.tone, 0.55), glow = paint(0xfff3d6, 0.5, 0, 0.5);
  for (const [turn, [fr, en]] of [[-1, g.east], [1, g.west]] as const) {
    d.frame(at, (turn * Math.PI) / 2);
    const w = en ? 26 : 13;
    d.box(-w, -1.02, z - 0.3, w, -0.84, top + 0.3, tone);
    d.box(-w, -1.1, z - 0.55, w, -0.84, z - 0.3, glow);
    if (en) {
      d.text(fr, 0, -1.04, z + 2, 2.3, WHITE, { align: 'center' });
      d.text(en, 0, -1.04, z + 0.25, 1.15, WHITE, { align: 'center' });
    } else d.text(fr, 0, -1.04, z + 0.9, 2.8, WHITE, { align: 'center' });
  }
  d.world();
}

/** Une borne : les mètres parcourus depuis le départ de chaque sens, un de chaque côté. */
export function milestone(d: Decor, x: number, y: number, z: number): void {
  const tone = paint(TONES.board, 0.6);
  for (const [turn, m] of [[-1, x - LINE.x0], [1, LINE.x1 - x]] as const) {
    d.frame([x, y, z], (turn * Math.PI) / 2);
    d.box(-3.3, -0.16, 0, 3.3, 0, 2.9, tone, 'zY');
    d.box(-3.3, -0.17, 0, 3.3, -0.16, 0.35, paint(0xf2b61f, 0.6), 'zYxX');
    d.text(`${m} M`, 0, -0.175, 0.95, 1.2, WHITE, { align: 'center' });
  }
  d.world();
}

/** Ce qui reste avant le bout de la droite : une barre rouge tous les 200 m, et la distance. */
export function brakeBoard(d: Decor, x: number, y: number, z: number, way: 1 | -1, metres: number): void {
  d.frame([x, y, z], (-way * Math.PI) / 2);
  const red = paint(0xc4262b, 0.6), bars = metres / 200;
  d.box(-1.9, -0.14, 0, 1.9, 0, 5, WHITE, 'zY');
  d.box(-1.9, 0, 0, 1.9, 0.14, 5, paint(0x6f767b, 0.8), 'zy');
  for (let k = 0; k < bars; k++) {
    const w = 0.35 + 0.62 * k;
    d.face([[-1.7, -0.15, w], [1.7, -0.15, w + 0.34], [1.7, -0.15, w + 0.68], [-1.7, -0.15, w + 0.34]], red);
  }
  d.text(String(metres), 0, -0.155, 3.8, 0.95, DARK, { align: 'center' });
  d.world();
}

/** Les balises du bord, tous les 50 m : blanches et rouges à l'approche des bouts, blanches et bleues ailleurs. Souples : la voiture passe au travers. */
export function edgePosts(d: Decor, ground: Ground): void {
  const red = paint(0xd23a2c, 0.5), blue = paint(0x2763a8, 0.5);
  for (let s = 0; s <= LENGTH; s += 50) for (const y of [-POSTS_Y, POSTS_Y]) {
    const x = LINE.x0 + s, band = Math.abs(x) > 2000 ? red : blue;
    d.frame([x, y, ground.height(x, y)]);
    d.box(-0.07, -0.07, 0, 0.07, 0.07, 0.7, WHITE, 'zZ');
    d.box(-0.07, -0.07, 0.7, 0.07, 0.07, 1.05, band, 'z');
  }
  d.world();
}

/** Une botte de foin ronde, couchée. */
export function bale(d: Decor, x: number, y: number, z: number, heading: number): void {
  const n = 10, r = 0.72, l = 0.62, side = paint(0xc9a95e, 0.95), face = paint(0xa98a48, 0.95);
  d.frame([x, y, z + r - 0.05], heading);
  const P = (k: number, v: number): number[] => [r * Math.cos((2 * Math.PI * k) / n), v, r * Math.sin((2 * Math.PI * k) / n)];
  for (let k = 0; k < n; k++) d.face([P(k, l), P(k + 1, l), P(k + 1, -l), P(k, -l)], side, { normals: [k, k + 1, k + 1, k].map((q) => [Math.cos((2 * Math.PI * q) / n), 0, Math.sin((2 * Math.PI * q) / n)]) });
  d.face(Array.from({ length: n }, (_, k) => P(k, -l)), face);
  d.face(Array.from({ length: n }, (_, k) => P(n - k, l)), face);
  d.world();
}

/** Les éoliennes : deux appels de dessin, aussi loin qu'on les voie. */
export function turbines(ground: Ground): Layer {
  const { h, blade } = TURBINE, n = TURBINES.length;
  const material = deepen(new THREE.MeshStandardMaterial({ color: 0xe6e9ea, roughness: 0.55 }), 'eoliennes');
  const tower = new THREE.LatheGeometry([[2.1, -1], [1.9, 2], [1.2, h - 1.4], [0.02, h - 1.2]].map(([r, z]) => new THREE.Vector2(r, z)), 14).rotateX(Math.PI / 2);
  const masts = new THREE.InstancedMesh(tower, material, n), nacelles = new THREE.InstancedMesh(new THREE.BoxGeometry(7, 3, 3).translate(1.2, 0, 0), material, n);
  // Le rotor tourne autour de x, sa face au vent : trois pales vrillées, effilées, et leur moyeu.
  const pos: number[] = [], idx: number[] = [];
  for (let k = 0; k < 3; k++) {
    const a = (2 * Math.PI * k) / 3, c = Math.cos(a), s = Math.sin(a), base = pos.length / 3;
    for (const [r, chord, twist] of [[0, 1.3, 0.6], [0.16 * blade, 3, 0.45], [0.55 * blade, 1.9, 0.18], [blade, 0.5, 0.02]]) {
      for (const [u, v] of [[0.5, 0], [0, 0.11], [-0.5, 0], [0, -0.11]]) {
        const p = chord * (u * Math.cos(twist) - v * Math.sin(twist)), q = chord * (u * Math.sin(twist) + v * Math.cos(twist));
        pos.push(q, p * c - r * s, p * s + r * c);
      }
    }
    for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) {
      const p = base + 4 * i + j, q = base + 4 * i + ((j + 1) % 4);
      idx.push(p, p + 4, q, q, p + 4, q + 4);
    }
  }
  const sails = new THREE.BufferGeometry();
  sails.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  sails.setIndex(idx);
  sails.computeVertexNormals();
  const both = material.clone();
  both.side = THREE.DoubleSide;
  deepen(both, 'pales');
  const rotors = new THREE.InstancedMesh(sails, both, n), group = new THREE.Group();
  const m = new THREE.Matrix4(), turn = new THREE.Matrix4(), yaw = 2.5;
  const heads = TURBINES.map(([x, y], k) => {
    const z = ground.height(x, y);
    masts.setMatrixAt(k, m.makeTranslation(x, y, z));
    const head = new THREE.Matrix4().makeRotationZ(yaw + 0.05 * Math.sin(k * 3)).setPosition(x, y, z + h);
    nacelles.setMatrixAt(k, head);
    return head.multiply(new THREE.Matrix4().makeTranslation(5, 0, 0));
  });
  for (const [mesh, name] of [[masts, 'mats'], [nacelles, 'nacelles'], [rotors, 'pales']] as const) {
    mesh.name = `eoliennes_${name}`;
    mesh.frustumCulled = false;
    group.add(mesh);
  }
  const update = (seconds: number): void => {
    for (let k = 0; k < n; k++) rotors.setMatrixAt(k, m.multiplyMatrices(heads[k], turn.makeRotationX(1.25 * seconds * (1 + 0.06 * Math.sin(5 * k)) + k)));
    rotors.instanceMatrix.needsUpdate = true;
  };
  update(0);
  return {
    object: group,
    update: (_eye, _camera, seconds) => update(seconds),
    dispose: () => {
      for (const mesh of [masts, nacelles, rotors]) mesh.dispose();
      material.dispose();
      both.dispose();
    },
  };
}
