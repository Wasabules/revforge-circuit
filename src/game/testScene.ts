// Le décor de la carte de secours : un sol texturé depuis le tracé, les murs, les plots, un ciel simple. Dessiné par le code, sans fichier.
import * as THREE from 'three';
import type { GameMap, MapScene, MapSceneOptions, ShadowLevel } from '../maps/types.ts';
import { testGround } from './testMap.ts';
import { groundSample } from './physics/wheelGround.ts';

const PX = 6;

function groundTexture(map: GameMap): THREE.CanvasTexture {
  const { x0, x1, y0, y1 } = map.bounds;
  const c = document.createElement('canvas');
  c.width = (x1 - x0) * PX;
  c.height = (y1 - y0) * PX;
  const g = c.getContext('2d')!;
  g.setTransform(PX, 0, 0, -PX, -x0 * PX, y1 * PX);
  g.fillStyle = '#4c5b38';
  g.fillRect(x0, y0, x1 - x0, y1 - y0);
  const s = groundSample();
  // Les revêtements, lus dans le sol lui-même, au demi-mètre ; les bords nets sont repeints par-dessus.
  const colors: Record<string, string> = { asphalt: '#3d4043', kerb: '#8d3b34', gravelTrap: '#a0937a', gravel: '#8a8272' };
  for (let x = x0; x < x1; x += 0.5) {
    for (let y = y0; y < y1; y += 0.5) {
      map.ground(x + 0.25, y + 0.25, s);
      const color = colors[s.surface];
      if (!color) continue;
      g.fillStyle = s.surface === 'kerb' ? (Math.floor(Math.atan2(y, x - Math.sign(x) * 110) * 30) % 2 ? '#b9372f' : '#d9d6cf') : s.height > 0.05 && s.height < 0.2 ? '#54575a' : color;
      g.fillRect(x, y, 0.52, 0.52);
    }
  }
  const { line, gates } = map.routes[0];
  g.lineJoin = 'round';
  for (const [w, color] of [[12, '#34373a']] as const) {
    g.strokeStyle = color;
    g.lineWidth = w;
    g.beginPath();
    line.forEach((p, k) => (k ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])));
    g.closePath();
    g.stroke();
  }
  for (const side of [5.75, -5.75]) {
    g.strokeStyle = '#c9c8c2';
    g.lineWidth = 0.14;
    g.beginPath();
    line.forEach((p, k) => {
      const q = line[(k + 1) % line.length];
      const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
      const x = p[0] - ((q[1] - p[1]) / l) * side, y = p[1] + ((q[0] - p[0]) / l) * side;
      if (k) g.lineTo(x, y);
      else g.moveTo(x, y);
    });
    g.closePath();
    g.stroke();
  }
  const a = line[gates[0]], b = line[(gates[0] + 1) % line.length];
  g.save();
  g.translate(a[0], a[1]);
  g.rotate(Math.atan2(b[1] - a[1], b[0] - a[0]));
  for (let i = 0; i < 24; i++) for (let j = 0; j < 2; j++) {
    g.fillStyle = (i + j) % 2 ? '#e6e5e0' : '#222426';
    g.fillRect(j * 0.5, -6 + i * 0.5, 0.5, 0.5);
  }
  g.restore();
  // Le grain, en deux passes de points.
  g.setTransform(1, 0, 0, 1, 0, 0);
  for (let k = 0; k < 160000; k++) {
    g.fillStyle = k % 2 ? 'rgba(0,0,0,.08)' : 'rgba(255,255,255,.05)';
    g.fillRect(Math.random() * c.width, Math.random() * c.height, 1.5, 1.5);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.generateMipmaps = true;
  return t;
}

/** Le côté de la carte d'ombre et la demi-largeur couverte (m) : une seule lumière, une seule carte. */
const SHADOWS: Record<Exclude<ShadowLevel, 'off'>, readonly [number, number]> = { low: [1024, 18], medium: [2048, 26], high: [4096, 30] };

export function createTestScene(map: GameMap, o: MapSceneOptions): MapScene {
  let level: ShadowLevel = o.shadows ?? o.quality;
  let sun: THREE.DirectionalLight | null = null;
  const applyShadows = (): void => {
    if (!sun) return;
    sun.castShadow = level !== 'off';
    if (level === 'off') return;
    const [n, half] = SHADOWS[level];
    // three garde la carte déjà faite, à son ancienne taille : elle se refait.
    if (sun.shadow.mapSize.x !== n && sun.shadow.map) {
      sun.shadow.map.depthTexture?.dispose();
      sun.shadow.map.dispose();
      sun.shadow.map = null;
    }
    sun.shadow.mapSize.set(n, n);
    Object.assign(sun.shadow.camera, { left: -half, right: half, top: half, bottom: -half, near: 1, far: 160 });
    sun.shadow.camera.updateProjectionMatrix();
  };
  const root = new THREE.Group();
  const { x0, x1, y0, y1 } = map.bounds;
  // Le sol : une grille d'un mètre ; les marches y sont un peu inclinées, l'image seulement.
  const nx = (x1 - x0) / 1, ny = (y1 - y0) / 1;
  const geo = new THREE.PlaneGeometry(x1 - x0, y1 - y0, nx, ny);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const s = groundSample();
  for (let k = 0; k < pos.count; k++) {
    const x = pos.getX(k) + (x0 + x1) / 2, y = pos.getY(k) + (y0 + y1) / 2;
    pos.setZ(k, testGround(x, y, s).height);
  }
  geo.computeVertexNormals();
  const ground = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: groundTexture(map), roughness: 0.95, metalness: 0 }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.set((x0 + x1) / 2, 0, -(y0 + y1) / 2);
  ground.receiveShadow = true;
  root.add(ground);
  const far = new THREE.Mesh(new THREE.CircleGeometry(1500, 48), new THREE.MeshStandardMaterial({ color: 0x46543a, roughness: 1 }));
  far.rotation.x = -Math.PI / 2;
  far.position.y = -0.4;
  root.add(far);
  const colors = { concrete: 0x9a9a96, rail: 0x9aa2a8, tyres: 0x1b1c1d, building: 0x8d7b6a, rock: 0x6d6a64, fence: 0x777b78 };
  for (const w of map.walls) {
    const n = w.closed ? w.points.length : w.points.length - 1;
    for (let k = 0; k < n; k++) {
      const a = w.points[k], b = w.points[(k + 1) % w.points.length];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const m = new THREE.Mesh(new THREE.BoxGeometry(l + w.thickness * 0.5, w.height, w.thickness), new THREE.MeshStandardMaterial({ color: colors[w.kind], roughness: 0.8, metalness: w.kind === 'rail' ? 0.6 : 0 }));
      m.position.set((a[0] + b[0]) / 2, (a[2] + b[2]) / 2 + w.height / 2, -(a[1] + b[1]) / 2);
      m.rotation.y = Math.atan2(b[1] - a[1], b[0] - a[0]);
      m.castShadow = m.receiveShadow = true;
      root.add(m);
    }
  }
  for (const p of map.posts) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(p.radius, p.radius, p.height, 12), new THREE.MeshStandardMaterial({ color: 0x8f8f8a, roughness: 0.6 }));
    m.position.set(p.at[0], p.at[2] + p.height / 2, -p.at[1]);
    m.castShadow = true;
    root.add(m);
  }
  const propMeshes = map.props.map((p) => {
    const g = new THREE.Group();
    const add = (geometry: THREE.BufferGeometry, color: number, y: number): THREE.Mesh => {
      const m = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color, roughness: 0.7 }));
      m.position.y = y;
      m.castShadow = true;
      g.add(m);
      return m;
    };
    if (p.kind === 'cone') {
      add(new THREE.BoxGeometry(0.36, 0.04, 0.36), 0x2a2a2a, 0.02);
      add(new THREE.CylinderGeometry(0.03, 0.14, 0.66, 20), 0xe2571a, 0.36);
      add(new THREE.CylinderGeometry(0.07, 0.095, 0.16, 20), 0xeeeeea, 0.4);
    } else if (p.kind === 'barrel') {
      add(new THREE.CylinderGeometry(0.28, 0.28, 0.88, 24), 0x2f5f86, 0.44);
      add(new THREE.CylinderGeometry(0.29, 0.29, 0.05, 24), 0x274e6e, 0.6);
    } else if (p.kind === 'tyre') add(new THREE.TorusGeometry(0.21, 0.1, 12, 24), 0x161718, 0.1).rotation.x = Math.PI / 2;
    else add(new THREE.BoxGeometry(0.05, 0.9, 1), 0xd9d6cf, 0.5);
    root.add(g);
    return g;
  });
  const scene: MapScene = {
    root,
    setProp(index, p, q) {
      const m = propMeshes[index];
      m.position.set(p[0], p[2], -p[1]);
      m.quaternion.set(q[1], q[3], -q[2], q[0]);
    },
    update() {},
    light(target, renderer) {
      if (target.userData.testLight) return;
      target.userData.testLight = true;
      const sky = new THREE.Scene();
      sky.add(new THREE.Mesh(new THREE.SphereGeometry(60, 32, 16), new THREE.ShaderMaterial({
        side: THREE.BackSide,
        vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
        fragmentShader: 'varying vec3 d; void main(){ float y = normalize(d).y; vec3 c = mix(vec3(.75,.80,.86), vec3(.22,.40,.72), smoothstep(0.,.55,y)); c = mix(c, vec3(.20,.22,.16), smoothstep(.01,-.05,y)); gl_FragColor = vec4(c*1.1,1.); }',
      })));
      const pmrem = new THREE.PMREMGenerator(renderer);
      target.environment = pmrem.fromScene(sky, 0.02).texture;
      pmrem.dispose();
      target.background = target.environment;
      target.fog = new THREE.Fog(0xbac6d4, 200, 1200);
      sun = new THREE.DirectionalLight(0xfff0dc, 2.6);
      sun.name = 'sun';
      applyShadows();
      sun.shadow.normalBias = 0.03;
      sun.shadow.bias = -0.0003;
      target.add(sun, sun.target);
    },
    dispose() {
      root.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          (o.material as THREE.Material).dispose();
        }
      });
    },
  };
  return {
    ...scene,
    setShadows(l) {
      level = l;
      applyShadows();
    },
    light(target, renderer, focus) {
      scene.light(target, renderer, focus);
      sun = target.getObjectByName('sun') as THREE.DirectionalLight;
      sun.target.position.set(focus[0], focus[2], -focus[1]);
      sun.position.set(focus[0] + 45, focus[2] + 60, -focus[1] + 30);
    },
  };
}
