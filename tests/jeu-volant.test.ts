// Au volant, au clavier : un joueur simulé (il regarde devant, presse ou lâche une touche, avec un temps de réaction) fait un tour. Il ne dit pas si
// la voiture est plaisante ; il dit qu'elle se conduit.
import { expect, test } from 'vitest';
import { BODY_IDS, isTwoWheeler } from '../src/cars/physics.ts';
import { racingLine } from '../src/game/sim/line.ts';
import { GRAVITY } from '../src/game/physics/carHost.ts';
import { DEFAULT_SETTINGS, Simulation } from '../src/game/sim/simulation.ts';
import { STEP } from '../src/game/physics/world.ts';
import { createTestMap } from '../src/game/testMap.ts';
import type { GameMap } from '../src/maps/types.ts';
import { library } from './jeu-outils.ts';

const registry = import.meta.glob<{ MAPS?: { id: string; load(): Promise<GameMap> }[] }>('../src/maps/index.ts', { eager: true });
const REACTION = 0.14;
/** Le temps dont il regarde devant (s) : celui que met l’aide du clavier à inverser un virage. */
const LOOK = 1;
/** Une moto met plus de temps à se coucher qu'une voiture à braquer : on y regarde plus loin. */
const LOOK_BIKE = 1.7;

async function lap(map: GameMap, body: (typeof BODY_IDS)[number], pace: number): Promise<{ seconds: number; wide: number; rescues: number; slide: number; jerk: number; backs: number }> {
  const s = new Simulation(await library(), map, { cars: [{ body }], settings: { ...DEFAULT_SETTINGS } });
  const route = map.routes[0];
  // Le premier départ d'une carte n'est pas toujours sur son tracé (le bac à sable commence au milieu de sa place).
  const start = map.spawns.findIndex((p) => route.line.some((q) => Math.hypot(q[0] - p.position[0], q[1] - p.position[1]) < 6));
  if (start > 0) s.command({ name: 'start', spawn: start });
  const l = racingLine(map, route);
  const at = (k: number): number => ((k % l.n) + l.n) % l.n;
  let index = 0, wide = 0, slide = 0, jerk = 0, last = 0, stuck = 0, back = 0, backs = 0;
  const queue: { t: number; steer: number; throttle: number; brake: number }[] = [];
  const c = s.player;
  for (let t = 0; t < 480 && s.chrono!.laps < 1; t += STEP) {
    const b = c.body;
    let d2 = Infinity, near = index;
    for (let o = -4; o < 20; o++) {
      const k = at(index + o);
      const d = (l.x[k] - b.position[0]) ** 2 + (l.y[k] - b.position[1]) ** 2;
      if (d < d2) {
        d2 = d;
        near = k;
      }
    }
    index = near;
    const p = route.line[near];
    wide = Math.max(wide, Math.hypot(p[0] - b.position[0], p[1] - b.position[1]) - route.halfWidth[near]);
    const v = c.forwardSpeed;
    // Le virage que demande le point qu’il regarde, en accélération latérale, face à celui que la voiture fait.
    let ahead = Math.max(7, v * (c.bike ? LOOK_BIKE : LOOK)), k = near;
    while (ahead > 0) {
      ahead -= l.ds[k];
      k = at(k + 1);
    }
    const dx = l.x[k] - b.position[0], dy = l.y[k] - b.position[1];
    // Une moto penche : son cap se lit à plat, et le virage qui vient, à l'inclinaison qu'il a demandée, qu'elle met un instant à prendre.
    const flat = c.bike ? Math.hypot(b.axes[0], b.axes[1]) || 1 : 1;
    const fx = (dx * b.axes[0] + dy * b.axes[1]) / flat, fy = c.bike ? (dy * b.axes[0] - dx * b.axes[1]) / flat : dx * b.axes[3] + dy * b.axes[4];
    const want = (2 * fy * v * v) / Math.max(fx * fx + fy * fy, 4);
    const have = c.bike ? GRAVITY * Math.tan(c.out.rider!.leanTarget) : b.angular[2] * v;
    const e = want - have;
    const target = Math.min(l.speed[near], l.speed[at(near + 1)]) * pace;
    // Sur ce qui glisse (l.grip), il corrige plus tôt, et lève le pied dès que l'arrière part (dans une épingle au pas, la caisse est de travers sans glisser).
    const firm = 0.9 * Math.min(1, 0.25 + 0.75 * l.grip[near]), sliding = l.grip[near] < 0.8 && Math.abs(c.rearSlip) > 0.09;
    // Planté dans un bourrelet, gaz ouverts, il recule un instant et repart, comme un joueur.
    stuck = Math.abs(v) < 0.5 && t > 5 && back <= 0 && !c.out.rider?.fallen ? stuck + STEP : 0;
    if (stuck > 2) {
      back = 2.5;
      backs++;
    }
    back -= STEP;
    if (back > 0) queue.push({ t: t + REACTION, steer: 0, throttle: 0, brake: 1 });
    else queue.push({ t: t + REACTION, steer: e > firm ? 1 : e < -firm ? -1 : 0, throttle: v < target && !sliding ? 1 : 0, brake: v > target + 0.6 && !sliding ? 1 : 0 });
    while (queue.length && queue[0].t <= t) Object.assign(s.input, queue.shift());
    s.step();
    slide = Math.max(slide, Math.abs(c.out.sideslip));
    const acc = c.out.acceleration[2];
    if (t > 2) jerk = Math.max(jerk, Math.abs(acc - last));
    last = acc;
  }
  const out = { seconds: s.chrono!.last, wide, rescues: s.seats[0].rescues, backs, slide: (slide * 180) / Math.PI, jerk };
  s.destroy();
  return out;
}

test('un tour de l’anneau au clavier, chaque voiture', async () => {
  for (const body of BODY_IDS) {
    const r = await lap(createTestMap(), body, 0.85);
    console.log(body.padEnd(9), `tour ${r.seconds.toFixed(1)} s, écart au bord ${r.wide.toFixed(1)} m, dérive ${r.slide.toFixed(0)}°`);
    expect(r.seconds, body).toBeGreaterThan(20);
    expect(r.wide, body).toBeLessThan(1);
    expect(r.rescues).toBe(0);
  }
}, 120_000);

const LOOSE = new Set(['lac', 'carriere']);
for (const entry of Object.values(registry).flatMap((m) => m.MAPS ?? [])) {
  test(`un tour de la carte « ${entry.id} » au clavier`, async () => {
    const map = await entry.load();
    if (!map.routes[0]?.closed) return;
    for (const body of ['compact', 'supercar', 'retro', 'motorcycle', 'scooter', 'formula'] as const) {
      // Sur la neige et la terre, on ne roule pas à la limite au clavier.
      // En ville, ce conducteur sans finesse accroche un trottoir avec la supercar dès 74,5 % de la limite : un arrondi décidait de l'essai.
      const r = await lap(map, body, entry.id === 'ville' && body === 'supercar' ? 0.7 : (LOOSE.has(entry.id) ? 0.6 : 0.74) * (isTwoWheeler(body) ? (entry.id === 'ville' ? 0.8 : 0.9) : 1));
      console.log(entry.id, body.padEnd(9), `tour ${r.seconds.toFixed(1)} s, écart au bord ${r.wide.toFixed(1)} m, dérive ${r.slide.toFixed(0)}°, saut d'accélération verticale ${r.jerk.toFixed(0)} m/s²`);
      expect(r.seconds, body).toBeGreaterThan(20);
      // Sur la glace, le bord est un bourrelet de neige : on y mord sans s'y arrêter.
      expect(r.wide, body).toBeLessThan(entry.id === 'lac' ? 5 : 3);
      // Une moto qui touche un trottoir de la ville peut tomber, une fois ; à une allure voisine, au hasard d'un centimètre, deux ou trois.
      // Sur la glace, une moto n'a pas toujours de quoi grimper le bourrelet : elle recule une fois ; un scooter de 50 cm³ non plus, et le jeu peut l'en sortir.
      expect(r.backs, body).toBeLessThanOrEqual(isTwoWheeler(body) && entry.id === 'lac' ? 1 : 0);
      // Dans la carrière, une moto décolle sur la bosse : retombée sur sa roue avant un peu braquée, elle se couche (une allure sur douze).
      expect(r.rescues, body).toBeLessThanOrEqual((body === 'motorcycle' && (entry.id === 'ville' || entry.id === 'carriere')) || (body === 'scooter' && entry.id === 'lac') ? 1 : 0);
    }
  }, 400_000);
}
