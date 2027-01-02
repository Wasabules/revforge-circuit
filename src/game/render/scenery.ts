// Le décor tel qu'il est dessiné, pour qui s'y pose sans rouler dessus : près d'une falaise, la roche affichée avance de plusieurs mètres devant le
// sol de la physique, et une caméra posée sur ce sol-là filmait le dessous du décor. On ne lit que les maillages autour du rayon.
import * as THREE from 'three';

interface Solid {
  geometry: THREE.BufferGeometry;
  /** Du monde au maillage. */
  inverse: THREE.Matrix4;
  centre: THREE.Vector3;
  radius: number;
  /** La boîte de chaque paquet de triangles, calculée au premier rayon qui s'en approche. */
  boxes: Float32Array | null;
}
/** Triangles par paquet : ils se suivent dans un maillage, et un paquet reste petit. */
const PACK = 48;

export class Scenery {
  private solids: Solid[] | null = null;
  private readonly o = new THREE.Vector3();
  private readonly d = new THREE.Vector3();
  /** Le rayon a-t-il touché la face par derrière ? */
  private behind = false;

  constructor(private readonly root: THREE.Object3D) {}

  /** Dans la roche, sous la terre ou dans un volume plein : la première surface au-dessus regarde vers le haut. À moins de 0,35 m de l'une, aussi. */
  inside(x: number, y: number, z: number): boolean {
    return this.cast(x, y - 0.35, z, 0, 80, 0) < 1 && this.behind;
  }

  /** Quelque chose de dessiné et d'opaque entre ces deux points. */
  between(x: number, y: number, z: number, tx: number, ty: number, tz: number): boolean {
    return this.cast(x, y, z, tx - x, ty - y, tz - z) < 0.97;
  }

  /** La part du segment jusqu'à la première face touchée ; 1, aucune. */
  private cast(x: number, y: number, z: number, dx: number, dy: number, dz: number): number {
    const l2 = dx * dx + dy * dy + dz * dz;
    let nearest = 1;
    for (const s of (this.solids ??= this.gather())) {
      const t = Math.min(Math.max(((s.centre.x - x) * dx + (s.centre.y - y) * dy + (s.centre.z - z) * dz) / l2, 0), 1);
      if (Math.hypot(x + t * dx - s.centre.x, y + t * dy - s.centre.y, z + t * dz - s.centre.z) > s.radius) continue;
      const o = this.o.set(x, y, z).applyMatrix4(s.inverse), d = this.d.set(x + dx, y + dy, z + dz).applyMatrix4(s.inverse).sub(o);
      const boxes = (s.boxes ??= boxesOf(s.geometry)), P = s.geometry.attributes.position, I = s.geometry.index, n = I ? I.count : P.count;
      for (let p = 0, first = 0; p < boxes.length; p += 6, first += 3 * PACK) {
        // Le segment, face à la boîte du paquet.
        let from = 0, to = nearest;
        for (let axis = 0; axis < 3 && from <= to; axis++) {
          const start = axis === 0 ? o.x : axis === 1 ? o.y : o.z, step = axis === 0 ? d.x : axis === 1 ? d.y : d.z;
          if (Math.abs(step) < 1e-9) {
            if (start < boxes[p + axis] || start > boxes[p + 3 + axis]) to = -1;
            continue;
          }
          const t0 = (boxes[p + axis] - start) / step, t1 = (boxes[p + 3 + axis] - start) / step;
          from = Math.max(from, Math.min(t0, t1));
          to = Math.min(to, Math.max(t0, t1));
        }
        if (from > to) continue;
        for (let k = first, end = Math.min(first + 3 * PACK, n); k + 2 < end; k += 3) {
          const a = I ? I.getX(k) : k, b = I ? I.getX(k + 1) : k + 1, c = I ? I.getX(k + 2) : k + 2;
          // Möller et Trumbore, des deux côtés de la face ; dans le repère du maillage, un décor en miroir garde ses faces à l'endroit.
          const ax = P.getX(a), ay = P.getY(a), az = P.getZ(a), ux = P.getX(b) - ax, uy = P.getY(b) - ay, uz = P.getZ(b) - az, vx = P.getX(c) - ax, vy = P.getY(c) - ay, vz = P.getZ(c) - az;
          const px = d.y * vz - d.z * vy, py = d.z * vx - d.x * vz, pz = d.x * vy - d.y * vx, det = ux * px + uy * py + uz * pz;
          if (Math.abs(det) < 1e-12) continue;
          const sx = o.x - ax, sy = o.y - ay, sz = o.z - az, u = (sx * px + sy * py + sz * pz) / det;
          if (u < 0 || u > 1) continue;
          const qx = sy * uz - sz * uy, qy = sz * ux - sx * uz, qz = sx * uy - sy * ux, v = (d.x * qx + d.y * qy + d.z * qz) / det;
          if (v < 0 || u + v > 1) continue;
          const hit = (vx * qx + vy * qy + vz * qz) / det;
          if (hit <= 1e-4 || hit >= nearest) continue;
          nearest = hit;
          this.behind = det < 0;
        }
      }
    }
    return nearest;
  }

  /** La terre, la route, les murs et les bâtiments : tout ce qui est plein. Ni les plantes ni les objets répétés, qui laissent voir. */
  private gather(): Solid[] {
    const out: Solid[] = [];
    this.root.updateMatrixWorld(true);
    this.root.traverse((m) => {
      if (!(m instanceof THREE.Mesh) || m instanceof THREE.InstancedMesh || m instanceof THREE.SkinnedMesh || m instanceof THREE.BatchedMesh) return;
      const geometry = m.geometry as THREE.BufferGeometry, material = m.material as THREE.Material | THREE.Material[];
      if (!geometry.attributes.position || (Array.isArray(material) ? material : [material]).some((w) => w.transparent || w.alphaTest > 0 || !w.depthWrite || !w.visible)) return;
      if (!geometry.boundingSphere) geometry.computeBoundingSphere();
      const sphere = geometry.boundingSphere!.clone().applyMatrix4(m.matrixWorld);
      if (sphere.radius > 0) out.push({ geometry, inverse: m.matrixWorld.clone().invert(), centre: sphere.center, radius: sphere.radius, boxes: null });
    });
    return out;
  }
}

function boxesOf(geometry: THREE.BufferGeometry): Float32Array {
  const P = geometry.attributes.position, I = geometry.index, n = 3 * Math.floor((I ? I.count : P.count) / 3);
  const boxes = new Float32Array(6 * Math.ceil(n / 3 / PACK));
  for (let i = 0; i < n; i++) {
    const v = I ? I.getX(i) : i, p = 6 * Math.floor(i / 3 / PACK), fresh = i % (3 * PACK) === 0, x = P.getX(v), y = P.getY(v), z = P.getZ(v);
    boxes[p] = fresh ? x : Math.min(boxes[p], x);
    boxes[p + 1] = fresh ? y : Math.min(boxes[p + 1], y);
    boxes[p + 2] = fresh ? z : Math.min(boxes[p + 2], z);
    boxes[p + 3] = fresh ? x : Math.max(boxes[p + 3], x);
    boxes[p + 4] = fresh ? y : Math.max(boxes[p + 4], y);
    boxes[p + 5] = fresh ? z : Math.max(boxes[p + 5], z);
  }
  return boxes;
}
