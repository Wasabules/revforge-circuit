// Le tunnel de l'accueil : sans fin, éclairé par sections qui viennent à la voiture, chacune avec son jeu de lumière. La même formule (`LAMPS`) dit où
// sont les lampes au mur, sur la route et dans la carrosserie : ce qui s'y reflète est ce qu'on voit passer. Tout est calculé, sans image chargée.
//
// Repère de three.js : x vers l'avant de la voiture, y vers le haut. C'est la route qui défile : un point de la route est à `x + uTravel`.
import * as THREE from 'three';
import { ARCH, CRUISE, VAULT } from '../sim/convoy.ts';

/** La coupe : une ellipse (demi-largeur, demi-hauteur) dont le centre est un peu au-dessus de la route. */
const { half: HALF, rise: RISE } = VAULT, CENTRE = 0.25;
const STEP = ARCH;
/** Une section : seize arceaux, donc quatre mesures. Cinq sections, puis la suite recommence. */
const ARCHES = 16, SECTIONS = 5;
export const PERIOD = STEP * ARCHES * SECTIONS;
/** Ce qu'on voit du tunnel devant et derrière la voiture (m) : autant, on peut tourner autour d'elle. */
const AHEAD = 171, BEHIND = 171;
const MAX_CARS = 4;

/** Les lampes. `s` : l'abscisse sur la route ; `a` : l'angle dans la coupe (0 et π au pied des murs, π/2 au plafond) ; `soft` : le flou (m, rad). */
const LAMPS = `
uniform float uTravel;
uniform float uTime;
uniform vec2 uWave;
uniform vec3 uBeat;
const float PACE = ${STEP}.0;
const float QUARTER = 1.5707963;
float archOf(float s) { return mod(floor(s / PACE), ${ARCHES * SECTIONS}.0); }
float hash1(float n) { return fract(sin(n * 91.3458) * 47453.5453); }
vec3 ember(float t) {
  return t < .5 ? mix(vec3(.9, .05, .015), vec3(1., .19, .035), t * 2.) : mix(vec3(1., .19, .035), vec3(1., .42, .17), t * 2. - 1.);
}
// La couleur et la force d'un arceau.
vec3 archLight(float k) {
  float section = floor(k / ${ARCHES}.0);
  if (section < .5) return ember(.30 + .45 * hash1(k)) * 1.1;
  if (section < 1.5) return mod(k, 4.) < .5 ? ember(.1) * 1.1 : vec3(0.);
  if (section < 2.5) return ember(.25 + .2 * sin(k)) * (.10 + 1.5 * pow(.5 + .5 * sin(k * .95 - uTime * 6.), 3.));
  if (section < 3.5) return vec3(.62, .80, 1.) * .9;
  return mod(k, 2.) < .5 ? ember(.45) * 1.15 : vec3(.30, .58, 1.) * 1.0;
}
// Les vagues : les lampes s'embrasent autour de la voiture qui arrive, et là où passe celle de la musique (uBeat : sa force à chaque instant, puis où est
// la vague, et la sienne).
float wave(float s) {
  float x = s - uTravel, q = (x - uWave.x) / 11., r = (x - uBeat.y) / 14.;
  return uBeat.x * (1. + uWave.y * exp(-q * q) + uBeat.z * exp(-r * r));
}
// Une bande de demi-largeur w, floutée : son énergie ne change pas.
float band(float d, float w, float soft) {
  return smoothstep(-soft, soft, d + w) - smoothstep(-soft, soft, d - w);
}
vec3 lamps(float s, float a, vec2 soft) {
  float k = archOf(s), section = floor(k / ${ARCHES}.0), d = (fract(s / PACE) - .5) * PACE;
  vec3 light = archLight(k);
  float up = abs(a - QUARTER);
  soft = max(soft, vec2(.012, .004));
  vec3 c = vec3(0.);
  if (section < .5) c = light * 9. * (band(d - .17, .045, soft.x) + band(d + .17, .045, soft.x));
  else if (section < 1.5) {
    c = light * 9. * band(d, .07, soft.x);
    // Deux lignes sans fin, le long des murs, et une fine au faîte.
    c += vec3(.80, .90, 1.) * 7. * (band(up - 1.02, .014, soft.y) + .55 * band(up - 1.13, .006, soft.y));
  } else if (section < 2.5) c = light * 10. * band(d, .10, soft.x);
  // Des dalles au plafond, et un fil de braise au pied des murs.
  else if (section < 3.5) c = light * 5.5 * band(d, 1.5, soft.x) * band(up, .20, soft.y) + ember(.2) * 5. * band(up - 1.36, .010, soft.y);
  // Des chevrons, qui pointent vers l'avant.
  else c = light * 9.5 * band(d + (up - .6) * 2.3, .09, soft.x) * smoothstep(1.42, 1.3, up);
  return c * wave(s);
}
// Ce que les arceaux voisins donnent en un point, vers n.
vec3 lampGlow(vec3 p, vec3 n) {
  float s = p.x + uTravel, k0 = floor(s / PACE);
  vec3 sum = vec3(0.);
  for (float i = -1.; i <= 1.; i++) {
    float dx = (k0 + i + .5) * PACE - s;
    vec3 to = vec3(dx, 3.4 - p.y * .5, 0.);
    float r2 = dot(to, to);
    sum += archLight(archOf((k0 + i + .5) * PACE)) * wave((k0 + i + .5) * PACE) * (.28 + .72 * max(dot(n, to) / sqrt(r2), 0.)) * 9. / (r2 + 6.);
  }
  float section = floor(archOf(s) / ${ARCHES}.0);
  if (section > .5 && section < 1.5) sum += vec3(.80, .90, 1.) * .30 * (.35 + .65 * abs(n.z));
  return sum;
}
// Où un rayon touche le tunnel : l'abscisse, l'angle, la distance. À partir d'un point du dedans.
vec3 tunnelHit(vec3 p, vec3 d) {
  vec2 o = vec2(p.z / ${HALF}, (p.y - ${CENTRE}) / ${RISE}), v = vec2(d.z / ${HALF}, d.y / ${RISE});
  float a = max(dot(v, v), 1e-6), b = dot(o, v), c = min(dot(o, o) - 1., 0.);
  float t = (-b + sqrt(b * b - a * c)) / a;
  vec2 at = o + v * t;
  return vec3(p.x + d.x * t + uTravel, atan(at.y, at.x), t);
}
// Ce qu'un reflet voit du tunnel : les lampes, floutées selon la rugosité et la distance, puis le sol sombre.
vec3 tunnelSeen(vec3 p, vec3 d, float rough) {
  vec3 h = tunnelHit(p, d);
  float spread = .012 + rough * rough * 1.1;
  vec3 c = lamps(h.x, h.y, vec2(min(h.z * spread, PACE * .45), spread)) * exp(-h.z * .018);
  return mix(c, vec3(.020, .017, .015), smoothstep(.02, -.05, h.y) + smoothstep(3.1216, 3.1916, h.y));
}
`;

/** La flamme d'un échappement, dans l'air du tunnel : ce qu'elle jette en un point, vers n. Sa caisse en cache une partie devant elle. */
const BLAST = `
uniform vec4 uBlast;
vec3 blast(vec3 p, vec3 n) {
  if (uBlast.w <= 0.) return vec3(0.);
  vec3 to = uBlast.xyz - p;
  float r2 = dot(to, to);
  return vec3(1., .38, .10) * uBlast.w * (.25 + .75 * max(dot(n, to) / sqrt(r2), 0.)) / (r2 + 1.6) * mix(1., .30, smoothstep(-.1, 2.2, p.x - uBlast.x));
}
`;

/** La courbe : le tunnel part un peu de côté en s'éloignant, et n'a donc jamais de bout. */
const BEND = `
uniform vec2 uBend;
vec3 bend(vec3 p) { float q = p.x * p.x; return vec3(p.x, p.y + uBend.y * q, p.z + uBend.x * q); }
`;

const NOISE = `
float cell(vec2 i) { i.x = mod(i.x, 2048.); return fract(sin(dot(i, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(cell(i), cell(i + vec2(1, 0)), f.x), mix(cell(i + vec2(0, 1)), cell(i + vec2(1, 1)), f.x), f.y); }
`;
/** L'enrobé. Un bruit qui se répète avec la suite des lampes : quand la route revient à son début, rien ne saute. */
const ASPHALT = `
uniform float uStretch;
float pave(vec2 i, float every) { i.x = mod(i.x, every); return fract(sin(dot(i, vec2(127.1, 311.7))) * 43758.5453); }
// along, across : combien de grains par mètre, le long de la route et en travers.
float paved(float s, float z, float along, float across) {
  float every = floor(${PERIOD}. * along + .5);
  vec2 p = vec2(s * every / ${PERIOD}., z * across), i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(pave(i, every), pave(i + vec2(1, 0), every), f.x), mix(pave(i + vec2(0, 1), every), pave(i + vec2(1, 1), every), f.x), f.y);
}
// Les granulats : en roulant, chacun s'étire de ce que la route avance pendant une image. Plus fins qu'un pixel, ils se fondent.
float stones(float s, float z, float across) {
  float along = across / max(uStretch * across, 1.);
  return mix(paved(s, z, along, across), .5, smoothstep(.35, 1.1, max(fwidth(z) * across, fwidth(s) * along)));
}
`;
const END = `
#include <tonemapping_fragment>
#include <colorspace_fragment>
gl_FragColor.rgb += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5) / 255.;
`;
/** La brume, d'après l'écart à la place de la voiture (m). */
const FOG = 'vec3 fog(vec3 c, float x) { float d = max(abs(x) - 12., 0.); return mix(vec3(.0100, .0062, .0045), c, exp(-d * d * .00013 - d * .006)); }';

/** Les murs, arceau par arceau : un pas se répète, et le maillage n'avance que de ce qui dépasse. */
function wallGeometry(): THREE.BufferGeometry {
  // Dans un pas, du mur à la nervure et retour ; `face` : 0 le mur, 1 le dessus de la nervure, 2 ses flancs.
  const profile: readonly (readonly [number, number, number])[] = [[0, 0, 0], [STEP / 2 - 0.42, 0, 0], [STEP / 2 - 0.42, 0, 2], [STEP / 2 - 0.34, 0.2, 2], [STEP / 2 - 0.34, 0.2, 1], [STEP / 2 + 0.34, 0.2, 1], [STEP / 2 + 0.34, 0.2, 2], [STEP / 2 + 0.42, 0, 2], [STEP / 2 + 0.42, 0, 0], [STEP, 0, 0]];
  const around = 56, from = -0.06, to = Math.PI + 0.06;
  const position: number[] = [], face: number[] = [], angle: number[] = [], index: number[] = [];
  for (let x0 = -BEHIND; x0 < AHEAD; x0 += STEP) {
    for (const [dx, inset, f] of profile) for (let j = 0; j <= around; j++) {
      const a = from + ((to - from) * j) / around;
      position.push(x0 + dx, CENTRE + Math.sin(a) * (RISE - inset), Math.cos(a) * (HALF - inset));
      face.push(f);
      angle.push(a);
    }
    const first = position.length / 3 - profile.length * (around + 1);
    for (let i = 0; i + 1 < profile.length; i++) {
      if (profile[i][2] !== profile[i + 1][2]) continue;
      for (let j = 0; j < around; j++) {
        const p = first + i * (around + 1) + j, q = p + around + 1;
        index.push(p, q, p + 1, q, q + 1, p + 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('face', new THREE.Float32BufferAttribute(face, 1));
  g.setAttribute('angle', new THREE.Float32BufferAttribute(angle, 1));
  g.setIndex(index);
  return g;
}

interface Uniforms { uBlast: { value: THREE.Vector4 }; uTravel: { value: number }; uStretch: { value: number }; uTime: { value: number }; uWave: { value: THREE.Vector2 }; uBeat: { value: THREE.Vector3 }; uBend: { value: THREE.Vector2 } }

export class Tunnel {
  readonly root = new THREE.Group();
  readonly uniforms: Uniforms = { uBlast: { value: new THREE.Vector4(0, 0.3, 0, 0) }, uTravel: { value: 0 }, uStretch: { value: 0 }, uTime: { value: 0 }, uWave: { value: new THREE.Vector2() }, uBeat: { value: new THREE.Vector3(1, 0, 0) }, uBend: { value: new THREE.Vector2() } };
  private readonly walls: THREE.Mesh;
  private readonly road: THREE.Mesh;
  private readonly cars: { uCars: { value: THREE.Vector4[] }; uBody: { value: THREE.Vector4[] } };
  private clock = 0;

  constructor() {
    this.walls = new THREE.Mesh(wallGeometry(), new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: this.uniforms as unknown as Record<string, THREE.IUniform>,
      vertexShader: `attribute float face; attribute float angle; varying vec3 vP; varying float vFace; varying float vAngle; ${BEND}
void main() { vec4 w = modelMatrix * vec4(position, 1.); vP = w.xyz; vFace = face; vAngle = angle; gl_Position = projectionMatrix * viewMatrix * vec4(bend(w.xyz), 1.); }`,
      fragmentShader: `varying vec3 vP; varying float vFace; varying float vAngle; ${LAMPS} ${BLAST} ${NOISE} ${FOG}
void main() {
  float s = vP.x + uTravel, up = abs(vAngle - QUARTER), d = (fract(s / PACE) - .5) * PACE;
  vec3 n = normalize(vec3(0., -sin(vAngle) / ${RISE}, -cos(vAngle) / ${HALF}));
  // Des panneaux de béton peint, sombres ; une bande plus claire au pied ; des joints.
  float grain = noise(vec2(s * .9, vAngle * 9.)) * .6 + noise(vec2(s * 4., vAngle * 40.)) * .4;
  vec3 base = mix(vec3(.050, .047, .045), vec3(.085, .080, .076), grain);
  base = mix(base, vec3(.16, .15, .145) * (.7 + .5 * grain), smoothstep(1.20, 1.22, up) * .8);
  float joint = min(abs(fract(vAngle * 3.8197 + .5) - .5) * 1.8, abs(fract(s / 3.) - .5) < .497 ? 1. : 0.);
  base *= .55 + .45 * smoothstep(0., .03, joint);
  float rib = step(.5, vFace);
  base = mix(base, vec3(.03, .029, .028), rib);
  vec3 c = base * (lampGlow(vP, n) * 1.5 + blast(vP, n) * 170.) * (vFace > 1.5 ? .45 : 1.);
  // La lumière que chaque lampe étale autour d'elle, et elle-même.
  float away = max(fwidth(s), .002);
  c += lamps(s, vAngle, vec2(1.5, .16)) * (.05 + base * .9) * (rib > .5 ? .5 : 1.);
  c += lamps(s, vAngle, vec2(.20, .035)) * .035;
  c += lamps(s, vAngle, vec2(away, fwidth(vAngle))) * (vFace > 1.5 ? .0 : 1.);
  // L'assise du mur, à l'ombre.
  c *= smoothstep(-.06, .10, min(vAngle, 3.14159 - vAngle)) * .75 + .25;
  gl_FragColor = vec4(fog(c, vP.x), 1.); ${END}
}`,
    }));
    this.walls.frustumCulled = false;
    this.cars = { uCars: { value: Array.from({ length: MAX_CARS }, () => new THREE.Vector4(0, 0, 0, 0)) }, uBody: { value: Array.from({ length: MAX_CARS }, () => new THREE.Vector4(2.2, 0.9, 0, 0)) } };
    const floor = new THREE.PlaneGeometry(AHEAD + BEHIND, 2 * HALF, 114, 1);
    floor.rotateX(-Math.PI / 2);
    floor.translate((AHEAD - BEHIND) / 2, 0, 0);
    this.road = new THREE.Mesh(floor, new THREE.ShaderMaterial({
      uniforms: { ...this.uniforms, ...this.cars } as unknown as Record<string, THREE.IUniform>,
      vertexShader: `varying vec3 vP; varying vec3 vEye; ${BEND}
void main() { vP = position; vec3 w = bend(position); vEye = w - cameraPosition; gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.); }`,
      fragmentShader: `varying vec3 vP; varying vec3 vEye;
uniform vec4 uCars[${MAX_CARS}]; uniform vec4 uBody[${MAX_CARS}]; ${LAMPS} ${BLAST} ${ASPHALT} ${FOG}
void main() {
  float s = vP.x + uTravel, z = vP.z, px = fwidth(z), ps = fwidth(s);
  // Un enrobé sec : des granulats pris dans le bitume, des taches plus larges, et ce que le trafic en a fait.
  float fine = .55 * stones(s, z, 84.) + .45 * stones(s + 7., z, 150.), coarse = stones(s, z, 41.), blotch = paved(s, z, 1.5, 3.1), broad = paved(s, z, .15, .6);
  float tone = .78 + 1.15 * (fine - .5) + .9 * smoothstep(.64, .92, fine) + .34 * (coarse - .5) + .22 * (blotch - .5) + .30 * (broad - .5);
  vec3 base = vec3(.090, .091, .092);
  // Trois voies. Les pneus y noircissent deux traces, et l'huile goutte au milieu.
  float lane = z - 3.75 * clamp(floor(z / 3.75 + .5), -1., 1.), track = (abs(lane) - .78) / .30;
  tone *= 1. - .20 * exp(-track * track) - .13 * exp(-lane * lane * 9.);
  // Une reprise : un rectangle d'enrobé plus neuf, son bord au bitume.
  float n = mod(floor(s / 45.), ${PERIOD / 45}.), dice = hash1(n + 3.);
  vec2 q = abs(vec2(mod(s, 45.) - 9. - 26. * hash1(n + 11.), z - 3.75 * (floor(dice * 3.) - 1.))) - vec2(1.6 + 3.4 * fract(dice * 7.), 1.45);
  float patch_ = max(q.x, q.y);
  tone *= 1. - .30 * smoothstep(ps, -ps, patch_);
  float seal = 1. - smoothstep(.022, .022 + max(px, .5 * ps), abs(patch_));
  // Des fissures bouchées : une en travers, de loin en loin, et le joint entre deux bandes, qui ondule un peu.
  float m = mod(floor(s / 20.), ${PERIOD / 20}.);
  float across = abs(mod(s, 20.) - 4. - 12. * hash1(m + 5.) - .9 * paved(m * 20., z, 1., .8) - .16 * paved(m * 20., z, 1., 5.));
  seal = max(seal, (1. - smoothstep(.02, .02 + ps, across)) * step(.45, hash1(m + 8.)));
  seal = max(seal, .8 * (1. - smoothstep(.010, .010 + px, abs(z - 2.16 - .05 * paved(s, 0., .5, 1.)))));
  tone *= 1. - .55 * seal;
  // La peinture, mangée là où passent les roues.
  float edge = abs(abs(z) - 5.6), middle = abs(abs(z) - 1.9), worn = .5 * fine + .3 * coarse + .2 * blotch;
  float paint = (1. - smoothstep(.07, .07 + px, edge)) + (1. - smoothstep(.06, .06 + px, middle)) * step(fract(s / 9.), .38);
  paint = clamp(paint, 0., 1.) * (.86 - .55 * smoothstep(.50, .74, worn));
  base = mix(base * max(tone, .12), vec3(.42, .41, .39) * (.8 + .4 * blotch), paint);
  // Le trottoir de service : du béton, et l'ombre de sa bordure.
  float kerb = smoothstep(6.25, 6.25 + px, abs(z));
  base = mix(base, vec3(.12, .116, .11) * (.75 + .5 * blotch) * (.4 + .6 * smoothstep(6.26, 6.42, abs(z))), kerb);
  base *= 1. - .35 * smoothstep(5.9, 6.25, abs(z)) * (1. - kerb);
  // Les lampes l'éclairent, et la clarté que se renvoient les murs ; l'œil s'est fait à leur couleur, et le gris reste un gris.
  vec3 glow = lampGlow(vec3(vP.x, 0., z), vec3(0., 1., 0.));
  glow = mix(vec3(dot(glow, vec3(.42, .48, .10)) * 1.15), glow, .22) * 1.35 + vec3(.50, .49, .48);
  // Sec, il ne reflète aucune forme : rasante, sa surface s'éclaircit seulement, inégale comme ses granulats.
  float facing = max(-normalize(vEye).y, 0.);
  vec3 sheen = glow * .022 * pow(1. - facing, 4.) * (.5 + fine) * (1. - .6 * kerb);
  float shade = 1.;
  vec3 beams = vec3(0.);
  for (int i = 0; i < ${MAX_CARS}; i++) {
    vec4 car = uCars[i], body = uBody[i];
    if (car.w <= 0.) continue;
    vec2 at = vec2(vP.x - car.x, z - car.y);
    vec2 e = abs(at) - body.xy + .3;
    float away = length(max(e, 0.)) + min(max(e.x, e.y), 0.) - .3;
    // Son ombre : noire dessous, et douce autour, toutes les lampes étant larges.
    shade *= (1. - .90 * smoothstep(.22, -.42, away)) * (1. - .42 * smoothstep(1.5, -.1, away));
    // Ses phares devant elle, ses feux derrière.
    float f = at.x - body.x;
    float fore = max(f, 0.), cone = at.y / (1.1 + fore * .17);
    beams += vec3(1., .95, .87) * car.z * 1.5 * smoothstep(0., 3.5, f) * exp(-fore * .085 - cone * cone);
    float b = -at.x - body.x;
    beams += vec3(1., .035, .02) * (.16 + body.z * .6) * smoothstep(-.1, .5, b) * exp(-max(b, 0.) * .8 - at.y * at.y * .7);
  }
  // La flamme éclaire sous la caisse aussi : son ombre à elle n'y peut rien.
  vec3 c = (base * (glow + beams * 1.1) + sheen) * shade + base * blast(vec3(vP.x, 0., z), vec3(0., 1., 0.)) * 58.;
  gl_FragColor = vec4(fog(c, vP.x), 1.); ${END}
}`,
    }));
    this.road.frustumCulled = false;
    this.root.add(this.walls, this.road);
  }

  /** Le tunnel avance : `speed` en m/s. */
  update(dt: number, speed: number): void {
    const u = this.uniforms;
    u.uTravel.value = (u.uTravel.value + speed * dt) % PERIOD;
    this.clock += dt * Math.min(speed / CRUISE, 1);
    u.uTime.value = this.clock;
    u.uStretch.value = speed * 0.008;
    this.walls.position.x = -(u.uTravel.value % STEP);
    // La route tourne lentement, d'un côté puis de l'autre.
    u.uBend.value.set(0.0022 * Math.sin(this.clock * 0.11 + 0.9), 0.00045 * Math.sin(this.clock * 0.083));
  }

  /** L'écart de la route à l'abscisse `x` : de côté, en hauteur, et son cap. */
  at(x: number): { z: number; y: number; heading: number; slope: number } {
    const b = this.uniforms.uBend.value;
    return { z: b.x * x * x, y: b.y * x * x, heading: Math.atan(-2 * b.x * x), slope: Math.atan(2 * b.y * x) };
  }

  /** Une voiture sur la route : sa place, ses demi-dimensions, ses phares et ses freins (0 à 1). `on` à faux l'enlève. */
  setCar(slot: number, on: boolean, x = 0, z = 0, half: readonly [number, number] = [2.2, 0.9], head = 1, brake = 0): void {
    this.cars.uCars.value[slot].set(x, z, head, on ? 1 : 0);
    this.cars.uBody.value[slot].set(half[0], half[1], brake, 0);
  }

  /** La flamme d'un échappement : où, et sa force (0 : éteinte). */
  blast(at: THREE.Vector3, power: number): void {
    this.uniforms.uBlast.value.set(at.x, Math.max(at.y, 0.12), at.z, power);
  }

  /** La vague de lumière : où, et de combien les lampes montent. */
  wave(x: number, power: number): void {
    this.uniforms.uWave.value.set(x, power);
  }

  /** Ce que la musique fait aux lampes : leur force (1 : d'origine), et une vague qui les parcourt (où, de combien). */
  beat(level: number, x = 0, power = 0): void {
    this.uniforms.uBeat.value.set(level, x, power);
  }
  /** L'arceau au-dessus de la voiture : un nombre entier quand il la survole. */
  get arch(): number {
    return this.uniforms.uTravel.value / STEP - 0.5;
  }
  set arch(k: number) {
    this.uniforms.uTravel.value = ((((k + 0.5) * STEP) % PERIOD) + PERIOD) % PERIOD;
  }

  /** Les lampes se reflètent dans ce matériau, l'éclairent, et la brume l'efface au loin comme les murs. `inside` : l'habitacle, à l'ombre de son toit. */
  shine(m: THREE.Material, inside: boolean): void {
    const before = m.onBeforeCompile.bind(m), key = m.customProgramCacheKey.call(m);
    m.onBeforeCompile = (s, r) => {
      before(s, r);
      Object.assign(s.uniforms, { uTravel: this.uniforms.uTravel, uTime: this.uniforms.uTime, uWave: this.uniforms.uWave, uBeat: this.uniforms.uBeat });
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>\n${LAMPS}\n${FOG.replace('vec3 fog(', 'vec3 tunnelFog(')}`)
        // L'œil est sept mètres devant sa place.
        .replace('#include <opaque_fragment>', 'outgoingLight = tunnelFog(outgoingLight, max(1. / gl_FragCoord.w - 7., 0.));\n#include <opaque_fragment>')
        .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
{
  vec3 tunnelP = (vec4(-vViewPosition, 0.0) * viewMatrix).xyz + cameraPosition;
  iblIrradiance += lampGlow(tunnelP, inverseTransformDirection(geometryNormal, viewMatrix)) * ${inside ? '0.35' : '1.9'};
  ${inside ? '' : `radiance += tunnelSeen(tunnelP, inverseTransformDirection(reflect(-geometryViewDir, geometryNormal), viewMatrix), material.roughness);
  #ifdef USE_CLEARCOAT
  clearcoatRadiance += tunnelSeen(tunnelP, inverseTransformDirection(reflect(-geometryViewDir, geometryClearcoatNormal), viewMatrix), material.clearcoatRoughness);
  #endif`}
}`);
    };
    m.customProgramCacheKey = () => `${key}|tunnel${inside ? '-dedans' : ''}`;
    m.needsUpdate = true;
  }

  dispose(): void {
    for (const m of [this.walls, this.road]) {
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
  }
}

/** Ce que le tunnel donne sans ses lampes : une pénombre tiède, plus claire au plafond. */
export function tunnelEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const scene = new THREE.Scene();
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide,
    vertexShader: 'varying vec3 d; void main() { d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `varying vec3 d; void main() {
  vec3 n = normalize(d); float h = n.y;
  vec3 c = mix(vec3(.050, .044, .040), vec3(.115, .104, .098), smoothstep(-.05, .8, h));
  c += vec3(.20, .17, .15) * smoothstep(.16, .0, abs(h - .62)) * smoothstep(.2, .7, abs(n.z));
  c = mix(c, vec3(.012, .011, .010), smoothstep(.01, -.06, h));
  gl_FragColor = vec4(c, 1.); }`,
  })));
  const pmrem = new THREE.PMREMGenerator(renderer);
  const t = pmrem.fromScene(scene, 0.01, 0.1, 30, { size: 256 }).texture;
  pmrem.dispose();
  return t;
}

/** L'éclat d'un phare vu de face : une tache et un trait, tournés vers l'œil, qui grossissent un peu de loin. */
export class HeadlightFlare {
  readonly mesh: THREE.Mesh;
  private readonly power = { value: 0 };
  constructor() {
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      // De la lumière en plus, sans rien cacher.
      premultipliedAlpha: true,
      uniforms: { uPower: this.power },
      vertexShader: `varying vec2 p; varying float face;
void main() {
  p = position.xy;
  vec4 c = modelViewMatrix * vec4(0., 0., 0., 1.);
  vec3 forward = normalize((modelViewMatrix * vec4(1., 0., 0., 0.)).xyz);
  face = pow(max(dot(forward, normalize(-c.xyz)), 0.), 6.);
  float size = .34 + .020 * length(c.xyz);
  c.xy += p * vec2(size * 2.6, size);
  // Devant l'optique : la caisse ne le coupe pas.
  c.xyz *= 1. - .25 / max(length(c.xyz), 1.);
  gl_Position = projectionMatrix * c;
}`,
      fragmentShader: `varying vec2 p; varying float face; uniform float uPower;
void main() {
  float r = length(p * vec2(2.6, 1.));
  float a = .55 * exp(-r * r * 9.) + .10 * exp(-r * 2.8) + .22 * exp(-abs(p.y) * 26.) * exp(-p.x * p.x * 5.);
  gl_FragColor = vec4(vec3(1., .94, .86) * a * face * uPower * smoothstep(1., .7, max(abs(p.x), abs(p.y))), 0.);
}`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
  }
  set(power: number): void {
    this.power.value = power;
    this.mesh.visible = power > 0.01;
  }
  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
