// Du repère de Revforge (x, y au sol, z vers le haut) à celui de three.js (y vers le haut).
import type { Object3D, Quaternion, Vector3 } from 'three';

export const toThree = (out: Vector3, x: number, y: number, z: number): Vector3 => out.set(x, z, -y);
export const quatToThree = (out: Quaternion, q: ArrayLike<number>, at = 0): Quaternion => out.set(q[at + 1], q[at + 3], -q[at + 2], q[at]);
export function poseThree(o: Object3D, a: ArrayLike<number>, p: number, q: number): void {
  o.position.set(a[p], a[p + 2], -a[p + 1]);
  o.quaternion.set(a[q + 1], a[q + 3], -a[q + 2], a[q]);
}
