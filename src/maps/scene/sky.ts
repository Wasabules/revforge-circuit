// Le ciel, le soleil et l'air d'une carte : un dôme calculé (dégradé, halo, nuages éclairés), son reflet sur les carrosseries, le soleil et ses
// ombres (sunShadows.ts), la brume et l'exposition. Repère de Revforge (z vers le haut), dans le groupe de la carte.
import * as THREE from 'three';
import type { V3 } from '../../cars/kit/vec.ts';
import type { ShadowLevel } from '../types.ts';
import type { AmbientUniforms } from './groundMaterial.ts';
import { SunShadows } from './sunShadows.ts';
import { noiseTexture } from './textures.ts';

export interface SkyStyle {
  /** Le soleil : cap (degrés, 0 vers +x, positif vers +y) et hauteur (degrés). */
  azimuth: number;
  elevation: number;
  sun: number;
  sunPower: number;
  /** Le halo autour du soleil : couleur et force. */
  glow: number;
  glowPower: number;
  zenith: number;
  mid: number;
  horizon: number;
  /** La couleur que le sol renvoie vers le haut (pour les reflets). */
  bounce: number;
  clouds: { cover: number; soft: number; light: number; dark: number; scale: number; alpha: number; high: number };
  /** Force du ciel (lumière ambiante et reflets). */
  ambient: number;
  fog: { color: number; density: number };
  exposure: number;
  /** Le disque du soleil visible. */
  disc?: number;
  /** La pénombre des ombres proches (m) : large sous un ciel voilé. */
  soft?: number;
  cloudSpeed?: number;
}

const lin = (hex: number): THREE.Color => new THREE.Color().setHex(hex, THREE.SRGBColorSpace);

export function sunDirection(s: SkyStyle): V3 {
  const a = (s.azimuth * Math.PI) / 180, e = (s.elevation * Math.PI) / 180;
  return [Math.cos(a) * Math.cos(e), Math.sin(a) * Math.cos(e), Math.sin(e)];
}

/** Une teinte ramenée vers son gris : l'ombre d'un ciel bleu n'est pas bleue à ce point. */
const muted = (c: THREE.Color, keep: number): THREE.Color => {
  const l = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  return new THREE.Color(l + (c.r - l) * keep, l + (c.g - l) * keep, l + (c.b - l) * keep);
};

const SKY_GLSL = /* glsl */ `
uniform vec3 uSun; uniform vec3 uSunTone; uniform vec3 uGlow; uniform float uGlowPower;
uniform vec3 uZenith; uniform vec3 uMid; uniform vec3 uHorizon; uniform vec3 uBounce;
uniform sampler2D uNoise; uniform vec4 uCloud; uniform vec3 uCloudLight; uniform vec3 uCloudDark; uniform float uTime; uniform float uDisc; uniform float uHigh;
float cloudAt(vec2 p) {
  float a = texture2D(uNoise, p * 0.043).r;
  float b = texture2D(uNoise, p * 0.107 + 0.13).g;
  float c = texture2D(uNoise, p * 0.23 + 0.71).r;
  float d = texture2D(uNoise, p * 0.61 + 0.33).r;
  return a * 0.46 + b * 0.28 + c * 0.17 + d * 0.09;
}
vec3 skyColor(vec3 dir, bool withDisc) {
  float h = dir.z;
  float up = max(h, 0.0);
  vec3 c = mix(uHorizon, uMid, 1.0 - exp(-up * 7.0));
  c = mix(c, uZenith, smoothstep(0.02, 0.75, up));
  float mu = max(dot(dir, uSun), 0.0);
  float low = 1.0 - smoothstep(0.0, 0.5, up);
  c += uGlow * uGlowPower * (0.55 * pow(mu, 6.0) * (0.35 + 0.65 * low) + 0.55 * pow(mu, 48.0) + 0.9 * pow(mu, 420.0));
  if (h > 0.004 && uCloud.w > 0.0) {
    vec2 p = dir.xy / (h + 0.13) * uCloud.z + vec2(uTime, uTime * 0.35);
    float n = cloudAt(p);
    float dens = smoothstep(uCloud.x, uCloud.x + uCloud.y, n);
    vec2 toward = uSun.xy / (length(uSun.xy) + 0.001) * (0.35 + 0.6 * (1.0 - uSun.z));
    float shadeN = texture2D(uNoise, (p + toward) * 0.043).r * 0.46 + texture2D(uNoise, (p + toward) * 0.107 + 0.13).g * 0.28 - n + 0.13;
    float thick = smoothstep(uCloud.x + 0.35 * uCloud.y, uCloud.x + 2.1 * uCloud.y, n);
    float light = clamp(0.8 - 3.2 * shadeN - 0.42 * thick, 0.0, 1.0);
    vec3 cc = mix(uCloudDark, uCloudLight, light);
    cc += uGlow * uGlowPower * (0.3 * pow(mu, 8.0) + 0.6 * pow(mu, 60.0)) * (1.0 - 0.7 * thick);
    cc = mix(mix(uHorizon, uMid, 0.3), cc, 0.15 + 0.85 * smoothstep(0.01, 0.26, h));
    c = mix(c, cc, dens * smoothstep(0.0, 0.07, h) * uCloud.w);
    // Des voiles, très haut.
    vec2 v = mat2(0.94, 0.34, -0.34, 0.94) * p;
    float hi = texture2D(uNoise, v * vec2(0.037, 0.094) + 0.4).r * 0.55 + texture2D(uNoise, v * vec2(0.11, 0.31) + 0.7).g * 0.45;
    c = mix(c, uCloudLight, uHigh * smoothstep(0.5, 0.85, hi) * smoothstep(0.06, 0.45, h) * (1.0 - dens * uCloud.w));
  }
  if (withDisc) c += uSunTone * uDisc * smoothstep(0.99985, 0.99996, dot(dir, uSun)) * 40.0;
  if (h < 0.0) c = mix(c, uBounce, smoothstep(0.0, -0.12, h));
  return c;
}`;

export class Sky {
  readonly root = new THREE.Group();
  readonly shadows: SunShadows;
  readonly direction: V3;
  private readonly dome: THREE.Mesh;
  private readonly uniforms: Record<string, THREE.IUniform>;
  private env: THREE.Texture | null = null;
  readonly style: SkyStyle;
  /** L'ambiance du ciel pour les matières qui n'ont pas de reflet (le sol, les feuilles). */
  readonly ambient: AmbientUniforms;
  private readonly speed: number;

  constructor(style: SkyStyle, shadows: ShadowLevel) {
    this.style = style;
    this.speed = style.cloudSpeed ?? 0.004;
    this.direction = sunDirection(style);
    const c = style.clouds;
    const up = lin(style.zenith).multiplyScalar(0.25).add(lin(style.mid).multiplyScalar(0.42)).add(lin(style.horizon).multiplyScalar(0.33)).add(lin(style.glow).multiplyScalar(0.12 * style.glowPower));
    up.lerp(lin(c.light).lerp(lin(c.dark), 0.5), 0.55 * c.alpha * Math.max(0, Math.min(1, (0.62 - c.cover) / 0.3)));
    const down = lin(style.bounce).multiplyScalar(0.55).add(lin(style.horizon).multiplyScalar(0.12));
    this.ambient = {
      uSkyUp: { value: muted(up, 0.55).multiplyScalar(style.ambient) },
      uSkyDown: { value: muted(down, 0.6).multiplyScalar(style.ambient) },
      uSkyRim: { value: muted(lin(style.horizon), 0.7).multiplyScalar(style.ambient) },
    };
    this.uniforms = {
      uSun: { value: new THREE.Vector3(...this.direction) },
      uSunTone: { value: lin(style.sun) },
      uGlow: { value: lin(style.glow) },
      uGlowPower: { value: style.glowPower },
      uZenith: { value: lin(style.zenith) },
      uMid: { value: lin(style.mid) },
      uHorizon: { value: lin(style.horizon) },
      uBounce: { value: lin(style.bounce) },
      uNoise: { value: noiseTexture() },
      uCloud: { value: new THREE.Vector4(c.cover, c.soft, c.scale, c.alpha) },
      uCloudLight: { value: lin(c.light) },
      uCloudDark: { value: lin(c.dark) },
      uHigh: { value: c.high },
      uTime: { value: 0 },
      uDisc: { value: style.disc ?? 1 },
    };
    this.dome = new THREE.Mesh(
      new THREE.SphereGeometry(1, 48, 32),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: this.uniforms,
        vertexShader: 'varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position * 1000.0, 1.0); gl_Position = p.xyww; gl_Position.z *= 0.99999; }',
        fragmentShader: `varying vec3 vDir;\n${SKY_GLSL}\nvoid main(){ vec3 c = skyColor(normalize(vDir), true); float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898,78.233)))*43758.5453); gl_FragColor = vec4(c + (n - 0.5) / 400.0, 1.0);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}`,
      }),
    );
    this.dome.frustumCulled = false;
    // Dessiné après tout ce qui est opaque : seulement où rien ne le cache.
    this.dome.renderOrder = 60;
    this.dome.name = 'ciel';
    this.root.add(this.dome);
    this.shadows = new SunShadows({ direction: this.direction, color: lin(style.sun), power: style.sunPower, soft: style.soft ?? 0.14, fog: style.fog.density });
    this.shadows.setLevel(shadows);
    this.root.add(this.shadows.root);
  }

  /** Le ciel suit l'œil ; les nuages avancent. `eye` : repère de la carte. */
  update(eye: THREE.Vector3, seconds: number): void {
    this.dome.position.copy(eye);
    this.uniforms.uTime.value = seconds * this.speed;
  }

  /** Le reflet du ciel, pour les carrosseries et l'ambiance. */
  environment(renderer: THREE.WebGLRenderer): THREE.Texture {
    if (this.env) return this.env;
    const scene = new THREE.Scene();
    const g = new THREE.Group();
    g.rotation.x = -Math.PI / 2;
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(50, 48, 32),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        uniforms: this.uniforms,
        vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        // Le soleil est une lumière à part : seul son halo se reflète ici.
        fragmentShader: `varying vec3 vDir;\n${SKY_GLSL}\nvoid main(){ vec3 c = min(skyColor(normalize(vDir), false), vec3(6.0)); gl_FragColor = vec4(mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, 0.55), 1.0); }`,
      }),
    );
    g.add(dome);
    scene.add(g);
    const pmrem = new THREE.PMREMGenerator(renderer);
    this.env = pmrem.fromScene(scene, 0, 0.1, 100, { size: 256 }).texture;
    pmrem.dispose();
    dome.geometry.dispose();
    (dome.material as THREE.Material).dispose();
    return this.env;
  }

  light(scene: THREE.Scene, renderer: THREE.WebGLRenderer): void {
    const s = this.style;
    if (scene.environment !== this.env || !this.env) scene.environment = this.environment(renderer);
    scene.environmentIntensity = s.ambient;
    scene.background = null;
    const fog = scene.fog;
    if (!(fog instanceof THREE.FogExp2) || fog.density !== s.fog.density) scene.fog = new THREE.FogExp2(lin(s.fog.color), s.fog.density);
    if (!renderer.shadowMap.enabled) {
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFShadowMap;
    }
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = s.exposure;
  }

  dispose(): void {
    this.env?.dispose();
    this.dome.geometry.dispose();
    (this.dome.material as THREE.Material).dispose();
    this.shadows.dispose();
  }
}
