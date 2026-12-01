// La teinte du sol autour de l'œil, vue de haut : la matière du sol elle-même, peinte sans lumière dans une image qui se déroule sous l'œil. Ce qui pousse
// y lit la couleur exacte du point d'où il sort (mêmes bruits, mêmes poids, mêmes tontes), quelle part y est de l'herbe, et dans sa profondeur, la hauteur
// du sol.
import * as THREE from 'three';
import type { LodTile } from './groundMesh.ts';

/** Le côté d'un pavé (m), et ses pixels. */
export const BLOCK = 32, PIXELS = 64;
/** Les hauteurs du sol tiennent entre plus et moins cela (m) : la profondeur de l'image va de l'une à l'autre. */
export const TALLEST = 2000;

/** Un rectangle de pavés à peindre : du pavé (i0, j0) au pavé (i1, j1) compris, sans passer un bord de l'image. */
export interface Patch {
  i0: number;
  j0: number;
  i1: number;
  j1: number;
}

/** Quels pavés l'image garde, et lesquels peindre pour couvrir `reach` autour de l'œil. Sans WebGL. */
export class TintWindow {
  readonly count: number;
  private readonly kept: Int32Array;
  constructor(readonly reach: number) {
    this.count = Math.ceil((2 * reach) / BLOCK) + 2;
    this.kept = new Int32Array(2 * this.count * this.count).fill(0x7fffffff);
  }
  private slot(i: number, j: number): number {
    const n = this.count;
    return (((j % n) + n) % n) * n + (((i % n) + n) % n);
  }
  has(i: number, j: number): boolean {
    const o = 2 * this.slot(i, j);
    return this.kept[o] === i && this.kept[o + 1] === j;
  }
  forget(): void {
    this.kept.fill(0x7fffffff);
  }
  /** Les rectangles à peindre, marqués peints. */
  missing(x: number, y: number, out: Patch[]): Patch[] {
    out.length = 0;
    const { count: n, reach } = this;
    const i0 = Math.floor((x - reach) / BLOCK), i1 = Math.floor((x + reach) / BLOCK), j0 = Math.floor((y - reach) / BLOCK), j1 = Math.floor((y + reach) / BLOCK);
    const edge = (v: number): boolean => ((v % n) + n) % n === n - 1;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      if (this.has(i, j)) continue;
      let a = i, b = j;
      while (a < i1 && !edge(a) && !this.has(a + 1, j)) a++;
      for (let grows = true; grows && b < j1 && !edge(b); ) {
        for (let k = i; k <= a && grows; k++) grows = !this.has(k, b + 1);
        if (grows) b++;
      }
      for (let q = j; q <= b; q++) for (let k = i; k <= a; k++) {
        const o = 2 * this.slot(k, q);
        this.kept[o] = k;
        this.kept[o + 1] = q;
      }
      out.push({ i0: i, j0: j, i1: a, j1: b });
    }
    return out;
  }
}

export class GroundTint {
  readonly window: TintWindow;
  /** La racine carrée de l'albédo, et la part d'herbe ; se lit à la place du point divisée par `span`, répétée. */
  readonly target: THREE.WebGLRenderTarget;
  readonly span: number;
  private readonly batch = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 2 * TALLEST);
  private readonly meshes: THREE.Mesh[] = [];
  private readonly patches: Patch[] = [];

  constructor(reach: number, tiles: readonly LodTile[], material: THREE.Material) {
    this.window = new TintWindow(reach);
    const size = this.window.count * PIXELS;
    this.span = this.window.count * BLOCK;
    this.target = new THREE.WebGLRenderTarget(size, size, { generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, depthBuffer: true });
    this.target.texture.name = 'teinte_du_sol';
    const d = (this.target.depthTexture = new THREE.DepthTexture(size, size, THREE.UnsignedIntType));
    d.minFilter = d.magFilter = THREE.NearestFilter;
    d.name = 'hauteur_du_sol';
    this.target.scissorTest = true;
    for (const t of tiles) {
      const m = new THREE.Mesh(t.finest, material);
      m.matrixAutoUpdate = m.matrixWorldAutoUpdate = false;
      this.meshes.push(m);
    }
    this.batch.matrixWorldAutoUpdate = false;
    (this.batch as { children: THREE.Object3D[] }).children = this.meshes;
  }

  /** `x`, `y` : l'œil, repère de la carte. Rend le nombre de rectangles peints. */
  update(r: THREE.WebGLRenderer, x: number, y: number): number {
    const todo = this.window.missing(x, y, this.patches);
    if (!todo.length) return 0;
    const { camera: c, target: t } = this, n = this.window.count;
    const was = r.getRenderTarget(), face = r.getActiveCubeFace(), mip = r.getActiveMipmapLevel(), auto = r.autoClear;
    r.autoClear = false;
    for (const p of todo) {
      const w = p.i1 - p.i0 + 1, h = p.j1 - p.j0 + 1;
      t.viewport.set((((p.i0 % n) + n) % n) * PIXELS, (((p.j0 % n) + n) % n) * PIXELS, w * PIXELS, h * PIXELS);
      t.scissor.copy(t.viewport);
      c.left = (-w * BLOCK) / 2;
      c.right = -c.left;
      c.bottom = (-h * BLOCK) / 2;
      c.top = -c.bottom;
      c.position.set((p.i0 + w / 2) * BLOCK, (p.j0 + h / 2) * BLOCK, TALLEST);
      c.updateProjectionMatrix();
      c.updateMatrixWorld();
      r.setRenderTarget(t);
      r.clear(true, true, false);
      r.render(this.batch, c);
    }
    r.setRenderTarget(was, face, mip);
    r.autoClear = auto;
    return todo.length;
  }

  dispose(): void {
    this.target.depthTexture?.dispose();
    this.target.dispose();
  }
}
