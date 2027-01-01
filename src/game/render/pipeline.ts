// De la scène à l'écran : la scène se dessine dans une cible à l'échelle de rendu, l'anticrénelage la reprend, puis elle passe à la taille de
// l'écran, avec sa netteté.
//
// La cible garde exactement les couleurs de l'écran (courbe de tons et sRGB compris, huit bits) : c'est dans cet espace que l'œil voit les
// marches, donc là que MSAA, FXAA, SMAA et TAA doivent les fondre. three.js n'applique sa courbe qu'à l'écran ou à une cible de casque : la nôtre
// se présente comme telle (`isXRRenderTarget`), et rien d'autre n'en dépend.
//
// Le TAA accumule des images décalées d'une fraction de pixel. Chaque pixel sait où il était à l'image d'avant : par sa profondeur et les deux
// caméras pour le décor ; par la pose des voitures pour ceux qui sont dans leur boîte, car une voiture suivie ne bouge pas à l'écran. Ce qu'il
// rapporte est ramené à ce que montrent ses voisins : ce qui a disparu ne traîne pas. Deux tailles : « taa » accumule à l'échelle de rendu, pour une
// puce intégrée (en 2560 × 1440 sur une UHD 630, la reconstruction prendrait 16 ms à elle seule) ; « taau » accumule à la taille de l'écran et
// reconstruit le détail qu'une échelle réduite n'a pas.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';
import { samplesOf, type Antialias, type Graphics } from './graphics.ts';

/** Une voiture pour le TAA : son repère et sa boîte dedans (mètres). */
export interface RigidBox {
  matrix: THREE.Matrix4;
  min: THREE.Vector3;
  max: THREE.Vector3;
}

const CARS = 4;

const VERTEX = `
in vec3 position;
void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const TAA = `
precision highp float;
precision highp int;
precision highp sampler2D;
uniform sampler2D uColor;
uniform sampler2D uDepth;
uniform sampler2D uHistory;
uniform vec2 uIn;
uniform vec2 uOut;
uniform vec2 uJitter;
uniform vec2 uLens;
uniform float uNear;
uniform float uFar;
uniform float uReset;
uniform vec4 uWeight;
uniform mat4 uViewToPrev;
uniform int uCars;
uniform mat4 uViewToCar[${CARS}];
uniform mat4 uCarToPrev[${CARS}];
uniform vec3 uBoxMin[${CARS}];
uniform vec3 uBoxMax[${CARS}];
out vec4 color;
vec3 toY(vec3 c) { return vec3(dot(c, vec3(0.25, 0.5, 0.25)), 0.5 * (c.r - c.b), dot(c, vec3(-0.25, 0.5, -0.25))); }
vec3 fromY(vec3 c) { float t = c.x - c.z; return vec3(t + c.y, c.x + c.z, t - c.y); }
/** Catmull-Rom en cinq lectures : l'histoire relue à chaque image ne doit pas se flouter. */
vec3 history(vec2 uv) {
  vec2 p = uv * uOut, c = floor(p - 0.5) + 0.5, f = p - c;
  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f), w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f);
  vec2 w12 = w1 + w2, t0 = (c - 1.0) / uOut, t3 = (c + 2.0) / uOut, t12 = (c + w2 / w12) / uOut;
  vec4 s = vec4(0.0);
  s += vec4(texture(uHistory, vec2(t12.x, t0.y)).rgb, 1.0) * (w12.x * w0.y);
  s += vec4(texture(uHistory, vec2(t0.x, t12.y)).rgb, 1.0) * (w0.x * w12.y);
  s += vec4(texture(uHistory, t12).rgb, 1.0) * (w12.x * w12.y);
  s += vec4(texture(uHistory, vec2(t3.x, t12.y)).rgb, 1.0) * (w3.x * w12.y);
  s += vec4(texture(uHistory, vec2(t12.x, t3.y)).rgb, 1.0) * (w12.x * w3.y);
  return max(s.rgb / s.w, 0.0);
}
vec3 at(ivec2 q) { return toY(texelFetch(uColor, clamp(q, ivec2(0), ivec2(uIn) - 1), 0).rgb); }
void main() {
  vec2 uv = gl_FragCoord.xy / uOut;
  // Où ce pixel tombe dans l'image décalée.
  vec2 pos = uv * uIn + uJitter;
  ivec2 c = ivec2(floor(pos)), last = ivec2(uIn) - 1;
  vec3 m1, m2, lo, hi, now;
  float total;
#ifdef RECONSTRUCT
  vec2 ratio = max(uOut / uIn, vec2(1.0));
  vec3 sum = vec3(0.0);
  m1 = m2 = vec3(0.0);
  lo = vec3(9.0);
  hi = vec3(-9.0);
  total = 0.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    ivec2 q = c + ivec2(i, j);
    vec3 s = at(q);
    vec2 d = (vec2(q) + 0.5 - pos) * ratio;
    float w = exp(-2.29 * dot(d, d));
    sum += w * s;
    total += w;
    m1 += s;
    m2 += s * s;
    lo = min(lo, s);
    hi = max(hi, s);
  }
  now = sum / max(total, 1e-4);
  m1 /= 9.0;
  m2 /= 9.0;
#else
  // Une grille par pixel : le décalage est le même partout, les poids aussi.
  c = ivec2(gl_FragCoord.xy);
  vec3 s0 = at(c), s1 = at(c + ivec2(1, 0)), s2 = at(c - ivec2(1, 0)), s3 = at(c + ivec2(0, 1)), s4 = at(c - ivec2(0, 1));
  now = s0 * uWeight.x + s1 * uWeight.y + s2 * uWeight.z + s3 * uWeight.w + s4 * (1.0 - uWeight.x - uWeight.y - uWeight.z - uWeight.w);
  total = 1.0;
  m1 = 0.2 * (s0 + s1 + s2 + s3 + s4);
  m2 = 0.2 * (s0 * s0 + s1 * s1 + s2 * s2 + s3 * s3 + s4 * s4);
  lo = min(min(min(s0, s1), min(s2, s3)), s4);
  hi = max(max(max(s0, s1), max(s2, s3)), s4);
#endif
  // La profondeur la plus proche autour : le bord d'un objet suit l'objet, pas le fond.
  ivec2 k = clamp(c, ivec2(0), last);
  float depth = texelFetch(uDepth, k, 0).r;
  ivec2 best = k;
  for (int i = 0; i < 4; i++) {
    ivec2 q = clamp(k + ivec2((i & 1) * 2 - 1, (i >> 1) * 2 - 1), ivec2(0), last);
    float d = texelFetch(uDepth, q, 0).r;
    if (d < depth) { depth = d; best = q; }
  }
  vec2 ndc = 2.0 * (vec2(best) + 0.5 - uJitter) / uIn - 1.0;
  float z = uNear * uFar / (uFar - depth * (uFar - uNear));
  vec4 view = vec4(ndc * uLens * z, -z, 1.0);
  vec4 before = uViewToPrev * view;
  for (int i = 0; i < uCars; i++) {
    vec3 l = (uViewToCar[i] * view).xyz;
    if (all(greaterThan(l, uBoxMin[i])) && all(lessThan(l, uBoxMax[i]))) {
      before = uCarToPrev[i] * vec4(l, 1.0);
      break;
    }
  }
  vec2 moved = 0.5 * (ndc - before.xy / before.w);
  vec2 old = uv - moved;
  if (uReset > 0.5 || before.w <= 0.0 || any(lessThan(old, vec2(0.0))) || any(greaterThan(old, vec2(1.0)))) {
    color = vec4(texture(uColor, pos / uIn).rgb, 1.0);
    return;
  }
  // Ce que montrent les voisins : l'histoire n'en sort pas.
  vec3 dev = sqrt(max(m2 - m1 * m1, 0.0));
  float still = 1.0 - clamp(length(moved * uOut) / 24.0, 0.0, 1.0);
  vec3 half3 = dev * mix(1.0, 1.5, still) + 0.004;
  vec3 a = max(m1 - half3, lo - 0.002), b = min(m1 + half3, hi + 0.002);
  vec3 h = toY(history(old));
  vec3 mid = 0.5 * (a + b), ext = max(0.5 * (b - a), 1e-4);
  vec3 off = h - mid;
  float over = max(max(abs(off.x) / ext.x, abs(off.y) / ext.y), abs(off.z) / ext.z);
  if (over > 1.0) h = mid + off / over;
  // Loin d'un échantillon (image plus petite que l'écran), l'image du moment apprend moins.
  float learn = 0.1 * clamp(total, 0.08, 1.0);
  // Un pixel qui vient d'être ramené n'a pas d'histoire sûre ; un pixel calme l'accumule.
  learn = mix(learn, 0.25 * clamp(total, 0.3, 1.0), clamp(0.25 * (over - 1.0), 0.0, 1.0));
  color = vec4(fromY(mix(h, now, learn)), 1.0);
}`;

const OUTPUT = `
precision highp float;
precision highp sampler2D;
uniform sampler2D uColor;
uniform vec2 uIn;
uniform vec2 uOut;
uniform float uSharp;
uniform float uFit; // 0 : la même taille ; 1 : à agrandir ; 2 : à réduire
out vec4 color;
vec3 cubic(vec2 uv) {
  vec2 p = uv * uIn, c = floor(p - 0.5) + 0.5, f = p - c;
  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f), w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f);
  vec2 w12 = w1 + w2, t0 = (c - 1.0) / uIn, t3 = (c + 2.0) / uIn, t12 = (c + w2 / w12) / uIn;
  vec4 s = vec4(texture(uColor, vec2(t12.x, t0.y)).rgb, 1.0) * (w12.x * w0.y);
  s += vec4(texture(uColor, vec2(t0.x, t12.y)).rgb, 1.0) * (w0.x * w12.y);
  s += vec4(texture(uColor, t12).rgb, 1.0) * (w12.x * w12.y);
  s += vec4(texture(uColor, vec2(t3.x, t12.y)).rgb, 1.0) * (w3.x * w12.y);
  s += vec4(texture(uColor, vec2(t12.x, t3.y)).rgb, 1.0) * (w12.x * w3.y);
  return clamp(s.rgb / s.w, 0.0, 1.0);
}
void main() {
  vec2 uv = gl_FragCoord.xy / uOut;
  vec2 px = 1.0 / uOut;
  vec3 c;
  if (uFit < 0.5) c = texelFetch(uColor, ivec2(gl_FragCoord.xy), 0).rgb;
  else if (uFit < 1.5) c = cubic(uv);
  else {
    vec2 o = 0.25 * px;
    c = 0.25 * (texture(uColor, uv + o).rgb + texture(uColor, uv - o).rgb + texture(uColor, uv + vec2(o.x, -o.y)).rgb + texture(uColor, uv + vec2(-o.x, o.y)).rgb);
  }
  if (uSharp > 0.0) {
    // Netteté adaptée au contraste (à la manière de CAS) : les bords déjà francs n'en reçoivent pas.
    vec2 q = max(px, 1.0 / uIn);
    vec3 n = texture(uColor, uv + vec2(0.0, q.y)).rgb, s = texture(uColor, uv - vec2(0.0, q.y)).rgb, e = texture(uColor, uv + vec2(q.x, 0.0)).rgb, w = texture(uColor, uv - vec2(q.x, 0.0)).rgb;
    vec3 lo = min(c, min(min(n, s), min(e, w))), hi = max(c, max(max(n, s), max(e, w)));
    vec3 k = -0.2 * uSharp * sqrt(clamp(min(lo, 1.0 - hi) / max(hi, 1e-3), 0.0, 1.0));
    c = clamp((c + (n + s + e + w) * k) / (1.0 + 4.0 * k), 0.0, 1.0);
  }
  color = vec4(c, 1.0);
}`;

const halton = (i: number, b: number): number => {
  let f = 1, r = 0;
  for (; i > 0; i = Math.floor(i / b)) {
    f /= b;
    r += f * (i % b);
  }
  return r;
};

/** Une passe plein écran : un triangle, sans profondeur. */
class Pass {
  readonly mesh: THREE.Mesh;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.Camera();
  readonly uniforms: Record<string, THREE.IUniform>;
  constructor(fragment: string, uniforms: Record<string, THREE.IUniform>, defines: Record<string, number> = {}) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.uniforms = uniforms;
    const m = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VERTEX, fragmentShader: fragment, uniforms, defines, depthTest: false, depthWrite: false, toneMapped: false });
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.scene.add(this.mesh);
  }
  draw(renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget | null): void {
    renderer.setRenderTarget(target);
    renderer.render(this.scene, this.camera);
  }
  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

export class Pipeline {
  /** Ce que la scène seule a coûté en appels et en triangles (les passes n'y comptent pas). */
  readonly stats = { calls: 0, triangles: 0 };
  private aa: Antialias = 'off';
  private scale = 1;
  private sharpness = 0;
  private scene: THREE.WebGLRenderTarget | null = null;
  private filtered: THREE.WebGLRenderTarget | null = null;
  private readonly kept: (THREE.WebGLRenderTarget | null)[] = [null, null];
  private turn = 0;
  private index = 0;
  private fresh = true;
  private readonly out = new THREE.Vector2(1, 1);
  private readonly inside = new THREE.Vector2(1, 1);
  private readonly taa: Pass;
  private readonly rebuild: Pass;
  private readonly size = new THREE.Vector2(1, 1);
  private readonly output: Pass;
  private smaa: SMAAPass | null = null;
  private fxaa: { quad: FullScreenQuad; material: THREE.ShaderMaterial } | null = null;
  private readonly maxSamples: number;
  private readonly viewProj = new THREE.Matrix4();
  private readonly lastViewProj = new THREE.Matrix4();
  private readonly lastCars = new Map<THREE.Matrix4, THREE.Matrix4>();
  private readonly near: RigidBox[] = [];
  private readonly centre = new THREE.Vector3();

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    const gl = renderer.getContext() as WebGL2RenderingContext;
    this.maxSamples = gl.getParameter(gl.MAX_SAMPLES) as number;
    const mats = (): THREE.Matrix4[] => Array.from({ length: CARS }, () => new THREE.Matrix4());
    const vecs = (): THREE.Vector3[] => Array.from({ length: CARS }, () => new THREE.Vector3());
    const taa = {
      uColor: { value: null }, uDepth: { value: null }, uHistory: { value: null }, uIn: { value: this.inside }, uOut: { value: this.size }, uWeight: { value: new THREE.Vector4() }, uJitter: { value: new THREE.Vector2() }, uLens: { value: new THREE.Vector2(1, 1) },
      uNear: { value: 0.1 }, uFar: { value: 1000 }, uReset: { value: 1 }, uViewToPrev: { value: new THREE.Matrix4() }, uCars: { value: 0 }, uViewToCar: { value: mats() }, uCarToPrev: { value: mats() }, uBoxMin: { value: vecs() }, uBoxMax: { value: vecs() },
    };
    this.taa = new Pass(TAA, taa);
    this.rebuild = new Pass(TAA, taa, { RECONSTRUCT: 1 });
    this.output = new Pass(OUTPUT, { uColor: { value: null }, uIn: { value: new THREE.Vector2(1, 1) }, uOut: { value: this.out }, uSharp: { value: 0 }, uFit: { value: 0 } });
  }

  /** Les pixels calculés, en large et en haut. */
  get resolution(): THREE.Vector2 {
    return this.inside;
  }
  get screen(): THREE.Vector2 {
    return this.out;
  }

  /** Les réglages, et la part de l'échelle que tient la cadence (1 : toute). */
  configure(g: Pick<Graphics, 'aa' | 'scale' | 'sharpness'>, share = 1): void {
    this.sharpness = g.sharpness;
    const scale = g.scale * share;
    if (g.aa === this.aa && scale === this.scale) return;
    if (g.aa !== this.aa) this.drop();
    // Ses deux tables se décodent en tâche de fond : prêtes avant la première image.
    if (g.aa === 'smaa') this.smaa ??= new SMAAPass();
    this.aa = g.aa;
    this.scale = scale;
    this.resize();
  }

  /** La taille de la page a changé. */
  resize(): void {
    const { renderer, out } = this;
    const ratio = Math.min(devicePixelRatio, 2);
    if (renderer.getPixelRatio() !== ratio) renderer.setPixelRatio(ratio);
    const w = Math.max(1, Math.floor(innerWidth * ratio)), h = Math.max(1, Math.floor(innerHeight * ratio));
    if (renderer.domElement.width !== w || renderer.domElement.height !== h) renderer.setSize(innerWidth, innerHeight, false);
    if (out.x !== w || out.y !== h) {
      out.set(w, h);
      this.fresh = true;
    }
    this.inside.set(Math.max(16, Math.round(w * this.scale)), Math.max(16, Math.round(h * this.scale)));
  }

  /** L'image d'avant ne compte plus : la caméra a sauté. */
  cut(): void {
    this.fresh = true;
  }

  /** Une cible aux couleurs de l'écran. */
  private colour(name: string, samples: number, depth: boolean): THREE.WebGLRenderTarget {
    const { x, y } = this.inside;
    const t = new THREE.WebGLRenderTarget(x, y, { samples: Math.min(samples, this.maxSamples), depthBuffer: true, stencilBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false });
    t.texture.name = name;
    t.texture.colorSpace = THREE.SRGBColorSpace;
    // Les nuanceurs écrivent déjà du sRGB : un format simple, que la carte ne convertit pas.
    t.texture.internalFormat = 'RGBA8';
    Object.assign(t, { isXRRenderTarget: true });
    if (depth) {
      t.depthTexture = new THREE.DepthTexture(x, y, THREE.UnsignedIntType);
      t.depthTexture.minFilter = t.depthTexture.magFilter = THREE.NearestFilter;
    } else if (samples > 0) t.resolveDepthBuffer = false;
    return t;
  }

  private target(samples: number, depth: boolean): THREE.WebGLRenderTarget {
    if (this.scene && (this.scene.samples !== Math.min(samples, this.maxSamples) || (this.scene.depthTexture !== null) !== depth)) {
      this.scene.dispose();
      this.scene = null;
    }
    this.scene ??= this.colour('scène', samples, depth);
    if (this.scene.width !== this.inside.x || this.scene.height !== this.inside.y) this.scene.setSize(this.inside.x, this.inside.y);
    return this.scene;
  }

  private drop(): void {
    this.scene?.dispose();
    this.filtered?.dispose();
    for (const k of this.kept) k?.dispose();
    this.kept[0] = this.kept[1] = this.scene = this.filtered = null;
    this.fresh = true;
  }

  /** Ce qui se dessine tout seul (l'accueil) : dans une cible lissée, à cette part de la taille de l'écran, puis à l'écran. */
  page(draw: () => void, share = 1): void {
    const { renderer, inside, out } = this;
    this.resize();
    inside.copy(out).multiplyScalar(share).round();
    const target = this.target(4, false);
    renderer.setRenderTarget(target);
    draw();
    this.present(target.texture, inside, 0);
    this.fresh = true;
    this.resize();
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, cars: readonly RigidBox[]): void {
    const { renderer, inside, out, aa } = this;
    const taa = aa === 'taa' || aa === 'taau';
    const target = this.target(samplesOf(aa), taa);
    camera.updateMatrixWorld();
    const e = camera.projectionMatrix.elements;
    const jitter = this.taa.uniforms.uJitter.value as THREE.Vector2;
    const e8 = e[8], e9 = e[9];
    if (taa) {
      this.viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      // Plus l'image est petite, plus il faut de décalages pour couvrir chaque pixel de l'écran.
      const count = aa === 'taa' ? 8 : Math.max(8, Math.round(8 * Math.min(8, (out.x / inside.x) ** 2)));
      this.index = (this.index + 1) % count;
      jitter.set(halton(this.index + 1, 2) - 0.5, halton(this.index + 1, 3) - 0.5);
      // Un décalage de j pixels vers +x à l'écran : w = −z, donc −z·(2j/l) en coordonnées de coupe.
      e[8] = e8 - (2 * jitter.x) / inside.x;
      e[9] = e9 - (2 * jitter.y) / inside.y;
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    }
    renderer.setRenderTarget(target);
    renderer.info.autoReset = false;
    renderer.info.reset();
    renderer.render(scene, camera);
    this.stats.calls = renderer.info.render.calls;
    this.stats.triangles = renderer.info.render.triangles;
    renderer.info.autoReset = true;
    if (taa) {
      e[8] = e8;
      e[9] = e9;
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
      this.accumulate(target, camera, cars);
      return;
    }
    this.fresh = true;
    if (aa === 'fxaa') {
      this.fxaa ??= this.makeFxaa();
      const { quad, material } = this.fxaa;
      material.uniforms.tDiffuse.value = target.texture;
      (material.uniforms.resolution.value as THREE.Vector2).set(1 / inside.x, 1 / inside.y);
      renderer.setRenderTarget(this.filter());
      quad.render(renderer);
      this.present(this.filtered!.texture, inside, this.sharpness);
    } else if (aa === 'smaa') {
      this.smaa ??= new SMAAPass();
      this.smaa.setSize(inside.x, inside.y);
      this.smaa.render(renderer, this.filter(), target, 0, false);
      this.present(this.filtered!.texture, inside, this.sharpness);
    } else this.present(target.texture, inside, this.sharpness);
  }

  private filter(): THREE.WebGLRenderTarget {
    const { x, y } = this.inside;
    this.filtered ??= new THREE.WebGLRenderTarget(x, y, { depthBuffer: false });
    if (this.filtered.width !== x || this.filtered.height !== y) this.filtered.setSize(x, y);
    return this.filtered;
  }

  private makeFxaa(): { quad: FullScreenQuad; material: THREE.ShaderMaterial } {
    const material = new THREE.ShaderMaterial({ uniforms: THREE.UniformsUtils.clone(FXAAShader.uniforms), vertexShader: FXAAShader.vertexShader, fragmentShader: FXAAShader.fragmentShader, depthTest: false, depthWrite: false, toneMapped: false });
    return { quad: new FullScreenQuad(material), material };
  }

  private accumulate(target: THREE.WebGLRenderTarget, camera: THREE.PerspectiveCamera, cars: readonly RigidBox[]): void {
    const { renderer, size } = this;
    const full = this.aa === 'taau';
    size.copy(full ? this.out : this.inside);
    for (let k = 0; k < 2; k++) {
      if (!this.kept[k]) {
        // Dix bits par couleur, dans l'espace de l'écran : assez pour accumuler, deux fois moins lourd que des demi-flottants.
        const t = new THREE.WebGLRenderTarget(size.x, size.y, { type: 'UNSIGNED_INT_2_10_10_10_REV' as unknown as THREE.TextureDataType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false });
        t.texture.internalFormat = 'RGB10_A2';
        this.kept[k] = t;
        this.fresh = true;
      } else if (this.kept[k]!.width !== size.x || this.kept[k]!.height !== size.y) {
        this.kept[k]!.setSize(size.x, size.y);
        this.fresh = true;
      }
    }
    const u = this.taa.uniforms;
    const from = this.kept[this.turn]!, to = this.kept[1 - this.turn]!;
    this.turn = 1 - this.turn;
    u.uColor.value = target.texture;
    u.uDepth.value = target.depthTexture;
    u.uHistory.value = from.texture;
    u.uNear.value = camera.near;
    u.uFar.value = camera.far;
    u.uReset.value = this.fresh ? 1 : 0;
    const p = camera.projectionMatrix.elements;
    (u.uLens.value as THREE.Vector2).set(1 / p[0], 1 / p[5]);
    const world = camera.matrixWorld;
    (u.uViewToPrev.value as THREE.Matrix4).multiplyMatrices(this.fresh ? this.viewProj : this.lastViewProj, world);
    // Les voitures les plus proches ; une voiture qui vient d'arriver n'a pas de pose d'avant.
    this.near.length = 0;
    const eye = this.centre.setFromMatrixPosition(world);
    const far = (b: RigidBox): number => (b.matrix.elements[12] - eye.x) ** 2 + (b.matrix.elements[13] - eye.y) ** 2 + (b.matrix.elements[14] - eye.z) ** 2;
    for (const b of cars) if (far(b) < 120 * 120) this.near.push(b);
    this.near.sort((a, b) => far(a) - far(b));
    const n = Math.min(CARS, this.near.length);
    for (let k = 0; k < n; k++) {
      const b = this.near[k];
      (u.uViewToCar.value as THREE.Matrix4[])[k].copy(b.matrix).invert().multiply(world);
      (u.uCarToPrev.value as THREE.Matrix4[])[k].multiplyMatrices(this.fresh ? this.viewProj : this.lastViewProj, this.lastCars.get(b.matrix) ?? b.matrix);
      (u.uBoxMin.value as THREE.Vector3[])[k].copy(b.min);
      (u.uBoxMax.value as THREE.Vector3[])[k].copy(b.max);
    }
    u.uCars.value = n;
    if (!full) {
      // Le poids de chaque voisin, d'après le décalage de l'image.
      const j = u.uJitter.value as THREE.Vector2;
      const w = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].map(([x, y]) => Math.exp(-2.29 * ((x - j.x) ** 2 + (y - j.y) ** 2)));
      const total = w.reduce((p, q) => p + q, 0);
      (u.uWeight.value as THREE.Vector4).set(w[0] / total, w[1] / total, w[2] / total, w[3] / total);
    }
    (full ? this.rebuild : this.taa).draw(renderer, to);
    this.present(to.texture, size, this.sharpness);
    for (const b of cars) {
      const kept = this.lastCars.get(b.matrix);
      if (kept) kept.copy(b.matrix);
      else this.lastCars.set(b.matrix, b.matrix.clone());
    }
    this.lastViewProj.copy(this.viewProj);
    this.fresh = false;
  }

  private present(texture: THREE.Texture, size: THREE.Vector2, sharpness: number): void {
    const { out } = this;
    const u = this.output.uniforms;
    u.uColor.value = texture;
    (u.uIn.value as THREE.Vector2).copy(size);
    u.uSharp.value = sharpness;
    u.uFit.value = size.x === out.x && size.y === out.y ? 0 : size.x < out.x ? 1 : 2;
    this.output.draw(this.renderer, null);
  }

  /** Une autre partie : ses voitures ne sont plus les mêmes. */
  forget(): void {
    this.lastCars.clear();
    this.fresh = true;
  }

  dispose(): void {
    this.drop();
    this.taa.dispose();
    this.rebuild.dispose();
    this.output.dispose();
    this.smaa?.dispose();
    this.fxaa?.quad.dispose();
    this.fxaa?.material.dispose();
  }
}
