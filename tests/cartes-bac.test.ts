import { beforeAll, describe, expect, test } from 'vitest';
import * as THREE from 'three';
import type { BodyId } from '../src/cars/physics.ts';
import { PROP_SHAPES } from '../src/game/physics/shapes.ts';
import { Statics } from '../src/game/physics/statics.ts';
import { STEP } from '../src/game/physics/world.ts';
import { DEFAULT_SETTINGS, Simulation } from '../src/game/sim/simulation.ts';
import { bowlTiles, rampTile } from '../src/maps/bac/build.ts';
import { buildBac, dunes, paved, type BacMap } from '../src/maps/bac/map.ts';
import { DOMINOS } from '../src/maps/bac/objects.ts';
import { BANDS, BAND_LIST, BOWL, DUNES, DUNE_TILES, ICE_GRIP, LANES, LINE, LOOP, PAD, PITCH, RAMPS, SNOW_GRIP, WET_GRIP, bandY, type BandId } from '../src/maps/bac/plan.ts';
import { ARCHES, BRAKING, MARKERS, SIGNS } from '../src/maps/bac/signs.ts';
import { GLYPHS } from '../src/maps/kit/glyphs.ts';
import { ribbonExtent, ribbonTiles, terrainTiles } from '../src/maps/scene/groundMesh.ts';
import { alongRoad, callTime, continuity, drawnError, everywhere, holes, newSample, profile, type GroundFn } from './cartes-outils.ts';
import { library } from './cartes-pilote.ts';

let map: BacMap;
let ground: GroundFn;
beforeAll(() => {
  map = buildBac();
  ground = map.ground;
});
const at = (x: number, y: number) => ground(x, y, newSample());
const ramp = (id: string) => map.ramps.find((r) => r.spec.id === id)!;
/** Sur un relief posé, ou au ras de son bord : là, une marche est voulue. */
const raised = (x: number, y: number): boolean =>
  map.ramps.some((r) => x > r.box.x0 - 0.1 && x < r.box.x1 + 0.1 && y > r.box.y0 - 0.1 && y < r.box.y1 + 0.1) || (Math.hypot(x - BOWL.x, y - BOWL.y) < 125 && x > BOWL.x - 80);

describe('le Bac à sable, son sol', () => {
  test('hors des rampes et de la cuvette, ni marche ni cassure', () => {
    const lap = continuity(ground, alongRoad(map.track, 1.7, 0.41));
    expect(lap.jump, `en ${lap.jumpAt}`).toBeLessThan(5e-6);
    expect(lap.turn, `en ${lap.turnAt}`).toBeLessThan(0.02);
    const rest = continuity(ground, [...everywhere(map.bounds, 200000)].filter(([x, y]) => !raised(x, y)));
    expect(rest.jump, `en ${rest.jumpAt}`).toBeLessThan(5e-6);
    expect(rest.turn, `en ${rest.turnAt}`).toBeLessThan(0.02);
    // La cuvette, elle, n'a aucune marche : on y monte de partout.
    const bowl = continuity(ground, everywhere({ x0: BOWL.x - 80, x1: BOWL.x + 130, y0: -130, y1: 130 }, 60000));
    expect(bowl.jump, `en ${bowl.jumpAt}`).toBeLessThan(1e-4);
  });
  test('la ligne droite : plus de 3 km, plus de 30 m de large, plate, et de quoi faire demi-tour aux deux bouts', () => {
    expect(LINE.x1 - LINE.x0).toBeGreaterThan(3000);
    expect(2 * LINE.half).toBeGreaterThan(30);
    for (let x = LINE.x0; x <= LINE.x1; x += 5) for (const y of [-16.5, -7, 0, 7, 16.5]) {
      const s = at(x, y);
      expect(s.surface, `${x}, ${y}`).toBe('asphalt');
      expect(s.height).toBeCloseTo(0, 3);
    }
    for (let a = 0; a < 6.28; a += 0.2) expect(at(LOOP.x + 40 * Math.cos(a), LOOP.y + 40 * Math.sin(a)).surface).toBe('asphalt');
    // La cuvette monte tout autour, sauf du côté d'où l'on vient.
    for (let a = -1.8; a <= 1.8; a += 0.2) expect(at(BOWL.x + 74 * Math.cos(a), BOWL.y + 74 * Math.sin(a)).height).toBeGreaterThan(3);
    for (let y = -16; y <= 16; y += 2) expect(at(BOWL.x - 74, y).height).toBeCloseTo(0, 6);
  });
  test('les reliefs annoncés : quatre sauts et plus, une table, des vagues, un mur', () => {
    const lip = (id: string): { up: number; drop: number; land: number } => {
      const r = ramp(id), k = r.spec.knots.findIndex((q, i) => i + 1 < r.spec.knots.length && r.spec.knots[i + 1][0] - q[0] < 0.2);
      const u = r.spec.knots[k][0], h = (d: number): number => at(...(r.world(d, 0) as [number, number])).height;
      // La réception descend, en pente douce, jusqu'au sol.
      const end = r.spec.knots.at(-1)![0];
      return { up: h(u - 0.01), drop: h(u - 0.01) - h(u + 0.2), land: (h(u + 0.6 * (end - u)) - h(end)) / (0.4 * (end - u)) };
    };
    const tops = ['puce', 'saut', 'grand', 'geant'].map((id) => lip(id));
    tops.forEach((t, i) => {
      expect(t.up).toBeGreaterThan(i ? 1.2 * tops[i - 1].up : 0.4);
      expect(t.drop).toBeGreaterThan(0.2);
    });
    for (const t of tops.slice(1)) {
      expect(t.land).toBeGreaterThan(0.03);
      expect(t.land).toBeLessThan(0.4);
    }
    // La table : un plateau, sans marche.
    const table = ramp('table'), mid = table.profile.length / 2, z = (u: number): number => at(...(table.world(u, 0) as [number, number])).height;
    expect(z(mid)).toBeGreaterThan(1);
    expect(Math.abs(z(mid + 2) - z(mid - 2))).toBeLessThan(0.05);
    // Les vagues : des bosses qu'on compte.
    const waves = ramp('vagues');
    let crests = 0;
    for (let u = 0.2; u < waves.profile.length - 0.2; u += 0.1) {
      const [a, b, c] = [-0.1, 0, 0.1].map((d) => at(...(waves.world(u + d, 0) as [number, number])).height);
      if (b > a && b >= c && b > 0.1) crests++;
    }
    expect(crests).toBeGreaterThanOrEqual(8);
    // Le mur : on le monte depuis la place.
    expect(at(0, 152 + 19).height).toBeGreaterThan(4);
    expect(RAMPS.length).toBeGreaterThanOrEqual(6);
  });
  test('derrière chaque saut, assez de place pour retomber et freiner', () => {
    for (const [id, y] of [['puce', LANES.small], ['saut', LANES.small], ['table', LANES.middle], ['grand', LANES.middle], ['geant', LANES.big]] as const) {
      const r = ramp(id), c = Math.cos(r.spec.heading);
      for (let u = r.profile.length; u < r.profile.length + (id === 'puce' ? 25 : 90); u += 2) expect(at(r.spec.x + c * u, y).surface, `${id}, ${u} m`).toBe('asphalt');
    }
  });
  test('sept bandes côte à côte, chacune sa matière et son adhérence, assez longues', () => {
    const want: Record<BandId, [string, number, 'snow' | 'ice' | null]> = {
      dry: ['asphalt', 1, null], wet: ['asphalt', WET_GRIP, null], gravel: ['gravel', 1, null], grass: ['grass', 1, null], trap: ['gravelTrap', 1, null],
      snow: ['gravel', SNOW_GRIP, 'snow'], ice: ['gravel', ICE_GRIP, 'ice'],
    };
    expect(BANDS.x1 - BANDS.x0).toBeGreaterThan(250);
    for (const b of BAND_LIST) for (let x = BANDS.x0 + 2; x < BANDS.x1 - 2; x += 7) for (const v of [-6, 0, 6]) {
      const s = at(x, bandY(b.id) + v), [surface, grip, cold] = want[b.id];
      expect(s.surface, `${b.id} en ${x}`).toBe(surface);
      expect(s.grip).toBeCloseTo(grip, 6);
      // La glace est une part de la neige.
      expect(s.snow ?? 0, b.id).toBe(cold ? 1 : 0);
      expect(s.ice ?? 0, b.id).toBe(cold === 'ice' ? 1 : 0);
    }
    // Un échantillon qui a vu la neige ne la garde pas une fois ailleurs.
    const s = newSample();
    ground(-100, bandY('ice'), s);
    ground(0, 60, s);
    expect([s.snow ?? 0, s.ice ?? 0]).toEqual([0, 0]);
  });
  test('le rond, la place et le terrain de ballon sont plats ; les dunes ondulent', () => {
    for (let a = 0; a < 6.28; a += 0.3) for (const r of [10, 30, 58]) expect(at(PAD.x + r * Math.cos(a), PAD.y + r * Math.sin(a))).toMatchObject({ surface: 'asphalt' });
    for (const [x, y] of [[0, 40], [-140, 100], [140, 140], [PITCH.x, PITCH.y], [PITCH.x - 60, PITCH.y - 30], [PAD.x, PAD.y]]) expect(at(x, y).height).toBeCloseTo(0, 6);
    let hi = 0;
    for (const [x, y] of everywhere(DUNES, 20000)) hi = Math.max(hi, dunes(x, y));
    expect(hi).toBeGreaterThan(0.85 * DUNES.height);
  });
  test('un appel coûte peu', () => {
    const us = callTime(ground, map.track), s = newSample();
    let best = Infinity;
    for (let k = 0; k < 5; k++) {
      const t = performance.now();
      for (let i = 0; i < 100000; i++) ground(-320 + (i % 5000) * 0.1, -258 + (i % 390), s);
      best = Math.min(best, (performance.now() - t) / 100);
    }
    console.log(`bac : ${us.toFixed(2)} µs sur le circuit, ${best.toFixed(2)} µs au milieu`);
    expect(us).toBeLessThan(4);
    expect(best).toBeLessThan(4);
  });
  test('ce qu’on voit est le sol : rampes, cuvette, circuit, plaine, dunes', () => {
    const m = new THREE.MeshBasicMaterial();
    const inside = (e: number): boolean => e < -0.01;
    const ramps = map.ramps.map((r, k) => drawnError(ground, [rampTile(map.groundModel, r, k, m)], inside).worst);
    // Ses bouts sont dans les mailles du bord : on ne regarde qu'entre eux.
    const bowl = drawnError(ground, bowlTiles(map.groundModel, map.bowl, 9, m).slice(1, -1), inside);
    const cover = { ground: (_x: number, _y: number, _z: number, _s: number, out: Float32Array) => out.fill(1) };
    const extent = ribbonExtent(map.groundModel, 0, 3);
    const lap = drawnError(ground, ribbonTiles(map.plain, 0, extent, cover, m), (e) => e <= 0.001);
    const plain: GroundFn = (x, y, s) => map.plain.sample(x, y, s);
    const flat = drawnError(plain, terrainTiles(map.plain, [], DUNE_TILES, { ...cover, cell: 2, tile: 64 }, m), () => true);
    console.log(`bac : dessiné à ${ramps.map((v) => (v * 1000).toFixed(0)).join(', ')} mm près (rampes), ${(bowl.worst * 1000).toFixed(0)} (cuvette), ${(lap.worst * 1000).toFixed(0)} (circuit, en ${lap.at.map((v) => v.toFixed(0))}), ${(flat.worst * 1000).toFixed(0)} (dunes)`);
    for (const w of ramps) expect(w).toBeLessThan(0.012);
    expect(bowl.worst).toBeLessThan(0.03);
    // Le plus grand écart est à l'entrée du virage relevé, où le dévers tourne.
    expect(lap.worst).toBeLessThan(0.018);
    expect(flat.worst).toBeLessThan(0.025);
  });
});

describe('le Bac à sable, ce qu’il y a dessus', () => {
  test('des centaines d’objets, posés au sol ou les uns sur les autres, aucun dans un mur', () => {
    const kinds = new Map<string, number>();
    const statics = new Statics(map);
    for (const p of map.props) {
      const [x, y, z] = p.pose.position;
      kinds.set(p.kind, (kinds.get(p.kind) ?? 0) + 1);
      expect(z - at(x, y).height, `${p.kind} en ${x}, ${y}`).toBeGreaterThan(-1e-6);
      expect(x > map.bounds.x0 && x < map.bounds.x1 && y > map.bounds.y0 && y < map.bounds.y1).toBe(true);
      expect(statics.clearShare(x - 0.3, y, z + 0.4, 0.6, 0, 0, 0.1), `${p.kind} en ${x}, ${y}`).toBeGreaterThan(0.999);
    }
    expect(map.props.length).toBeGreaterThan(400);
    for (const k of Object.keys(PROP_SHAPES)) expect(kinds.get(k) ?? 0, k).toBeGreaterThan(0);
  });
  test('les nouveaux objets pèsent ce que pèsent les vrais, ou presque', () => {
    const { pin, ball, crate, domino } = PROP_SHAPES;
    for (const s of [pin, ball, crate, domino]) {
      expect(s.mass).toBeGreaterThan(4);
      expect(s.mass).toBeLessThan(15);
    }
  });
  test('devant chaque départ, 25 m sans rien de dur ; le premier est au milieu, face à la pyramide', () => {
    const statics = new Statics(map);
    map.spawns.forEach((p, k) => {
      const c = Math.cos(p.heading), n = Math.sin(p.heading);
      for (const side of [-0.9, 0.9]) expect(statics.clearShare(p.position[0] - n * side, p.position[1] + c * side, p.position[2] + 0.6, 25 * c, 25 * n, 0, 0.1), `départ ${k}`).toBeGreaterThan(0.999);
      expect(p.position[2]).toBeCloseTo(at(p.position[0], p.position[1]).height, 6);
    });
    expect(map.spawns.length).toBeGreaterThanOrEqual(6);
    const [x, y] = map.spawns[0].position;
    expect(map.props.filter((q) => q.kind === 'crate' && Math.hypot(q.pose.position[0] - x, q.pose.position[1] - y - 52) < 8).length).toBeGreaterThan(15);
  });
  test('ni mur ni poteau en travers des pistes : la ligne droite, les sauts, le circuit', () => {
    for (const p of map.posts) {
      const [x, y] = p.at;
      if (Math.abs(x) < 1690) expect(Math.abs(y), `poteau en ${x}, ${y}`).toBeGreaterThan(LINE.half + p.radius);
      const e = map.groundModel.branches(x, y).reduce((d, b) => Math.min(d, Math.abs(b.d) - b.half), 1e9);
      expect(e, `poteau en ${x}, ${y}`).toBeGreaterThan(1);
      for (const lane of [LANES.small, LANES.middle, LANES.big]) if (x > -480 && x < 480) expect(Math.abs(y - lane), `poteau en ${x}, ${y}`).toBeGreaterThan(6);
    }
    for (const w of map.walls) for (const [x, y] of w.points) expect(paved(x, y) > -0.5 || Math.abs(x - PITCH.x) < 70, `${x}, ${y}`).toBe(true);
  });
  test('les repères de freinage sont à leur distance, des deux côtés, dans les deux sens', () => {
    for (const m of BRAKING) {
      const at = MARKERS.filter((q) => q.metres === m);
      expect(at.length).toBe(4);
      for (const q of at) expect(Math.min(Math.abs(LINE.x1 - q.x), Math.abs(q.x - LINE.x0))).toBeCloseTo(m, 6);
    }
  });
  test('tout ce qui est écrit l’est en français et en anglais, avec des lettres qui existent', () => {
    for (const s of SIGNS) for (const t of [s.fr, s.en]) {
      expect(t.length).toBeGreaterThan(2);
      for (const c of t) expect(c === ' ' || c in GLYPHS, `« ${t} »`).toBe(true);
    }
    for (const a of ARCHES) for (const t of [a.fr, a.en, ...(a.back ?? [])]) for (const c of t) expect(c === ' ' || c in GLYPHS, `« ${t} »`).toBe(true);
    for (const b of BAND_LIST) for (const c of b.fr + b.en) expect(c === ' ' || c in GLYPHS).toBe(true);
  });
  test('d’où qu’on demande à être remis, on repart d’un endroit plat et libre', () => {
    const statics = new Statics(map);
    for (const [x, y] of everywhere(map.bounds, 500)) {
      const p = map.rescue(x, y), [u, v, z] = p.position, s = at(u, v);
      expect(z).toBeCloseTo(s.height, 5);
      expect(s.normal[2], `de ${x}, ${y} : ${u}, ${v}`).toBeGreaterThan(0.9);
      for (let a = 0; a < 6.28; a += 0.8) expect(statics.clearShare(u, v, z + 0.6, 2.2 * Math.cos(a), 2.2 * Math.sin(a), 0, 0.1), `de ${x}, ${y} : ${u}, ${v}`).toBeGreaterThan(0.999);
    }
  });
});

describe('le Bac à sable, le circuit', () => {
  test('fermé, sans trou, un virage relevé, une épingle', () => {
    expect(map.routes[0].closed).toBe(true);
    expect(map.routes[1].closed).toBe(false);
    const p = profile(map.track);
    expect(p.length).toBeGreaterThan(2000);
    expect(p.bank).toBeGreaterThan(0.33);
    expect(Math.min(...map.track.align.turns.map((t) => t.radius))).toBeLessThan(30);
    expect(holes(ground, map.track, ['asphalt'])).toBe(0);
    // Aucun saut obligatoire : le tracé ne passe sur aucune rampe.
    for (const [x, y] of map.routes[0].line) expect(raised(x, y), `${x}, ${y}`).toBe(false);
  });
  test('trois adversaires le bouclent sans se perdre', async () => {
    const s = new Simulation(await library(), map, { cars: (['compact', 'supercar', 'coupe', 'van'] as const).map((body) => ({ body })), settings: { ...DEFAULT_SETTINGS } });
    // Le joueur reste sur la place, hors de leur chemin : c'est là que commence la carte.
    s.input.handbrake = 1;
    const far = s.seats.map(() => 0);
    let wide = 0;
    const line = map.routes[0].line;
    for (let k = 0; k * STEP < 125; k++) {
      s.step();
      s.seats.forEach((q, j) => { far[j] += Math.abs(q.car.forwardSpeed) * STEP; });
      if (k % 60 === 0) for (const q of s.seats.slice(1)) {
        const [x, y] = q.car.body.position;
        wide = Math.max(wide, line.reduce((d, p) => Math.min(d, Math.hypot(p[0] - x, p[1] - y)), 1e9));
      }
    }
    console.log(`bac : en 125 s, ${far.slice(1).map((v) => (v / map.track.length).toFixed(2)).join(', ')} tour, écart ${wide.toFixed(1)} m`);
    for (const f of far.slice(1)) expect(f).toBeGreaterThan(0.9 * map.track.length);
    expect(wide).toBeLessThan(6);
    expect(s.seats.slice(1).map((q) => q.rescues)).toEqual([0, 0, 0]);
    s.destroy();
  }, 120000);
});

describe('le Bac à sable, au volant', () => {
  /** Lancé tout droit sur une rampe : le plus long vol, et comment on en sort. */
  async function jump(id: string, body: BodyId, kmh: number): Promise<{ air: number; low: number; up: number; hit: number; rescues: number }> {
    const s = new Simulation(await library(), map, { cars: [{ body }], settings: { ...DEFAULT_SETTINGS } }), r = ramp(id), b = s.player.body;
    const [x, y] = r.world(-25, 0), out = newSample();
    s.player.place(x, y, r.spec.heading, kmh / 3.6);
    let air = 0, run = 0, low = 9, up = 1, hit = 0;
    for (let t = 0; t < 7; t += STEP) {
      const past = (b.position[0] - r.spec.x) * Math.cos(r.spec.heading) + (b.position[1] - r.spec.y) * Math.sin(r.spec.heading);
      s.input.throttle = s.player.forwardSpeed < kmh / 3.6 && past < r.profile.length ? 0.8 : 0;
      s.input.brake = past > r.profile.length + 50 ? 0.6 : 0;
      s.step();
      run = s.player.out.wheels.some((w) => w.contact) ? 0 : run + STEP;
      air = Math.max(air, run);
      low = Math.min(low, b.position[2] - ground(b.position[0], b.position[1], out).height);
      up = Math.min(up, b.axes[8]);
      hit = Math.max(hit, b.impact);
    }
    const o = { air, low, up, hit, rescues: s.seats[0].rescues };
    s.destroy();
    return o;
  }
  test('chaque rampe se saute : on décolle, on retombe sur ses roues, jamais sous le sol', async () => {
    const lines: string[] = [];
    for (const [id, speeds, air] of [['puce', [50, 100], 0.2], ['saut', [50, 60, 100, 150], 0.3], ['grand', [50, 60, 100, 150], 0.45], ['table', [100, 150], 0.8], ['geant', [60, 120, 180], 0.7]] as const) {
      for (const body of ['compact', 'supercar', 'van'] as const) for (const kmh of speeds) {
        const r = await jump(id, body, kmh), what = `${id}, ${body}, ${kmh} km/h`;
        lines.push(`${what} : ${r.air.toFixed(2)} s, choc ${r.hit.toFixed(1)}`);
        expect(r.air, what).toBeGreaterThan(air);
        expect(r.up, what).toBeGreaterThan(0.8);
        expect(r.low, what).toBeGreaterThan(-0.05);
        expect(r.hit, what).toBeLessThan(10);
        expect(r.rescues, what).toBe(0);
      }
    }
    console.log(`bac, les sauts :\n  ${lines.join('\n  ')}`);
  }, 240000);
  test('la ligne droite suffit à la supercar pour atteindre sa pointe, puis freiner', async () => {
    const s = new Simulation(await library(), map, { cars: [{ body: 'supercar' }], settings: { ...DEFAULT_SETTINGS } }), b = s.player.body;
    s.command({ name: 'start', spawn: 1 });
    let top = 0;
    for (let t = 0; t < 80 && !(b.position[0] > 1150 && s.player.forwardSpeed < 1); t += STEP) {
      const x = b.position[0], heading = Math.atan2(b.axes[1], b.axes[0]);
      s.input.throttle = x < 1150 ? 1 : 0;
      s.input.brake = x < 1150 ? 0 : 1;
      // Il se remet au milieu, sans à-coup.
      s.input.steer = Math.max(-0.3, Math.min(0.3, -2.5 * (heading + 0.004 * (b.position[1] + 7))));
      s.step();
      top = Math.max(top, s.player.forwardSpeed * 3.6);
    }
    console.log(`bac, la ligne droite : ${top.toFixed(0)} km/h, arrêtée à x = ${b.position[0].toFixed(0)} m`);
    expect(top).toBeGreaterThan(300);
    expect(b.position[0]).toBeLessThan(LINE.x1);
    expect(Math.abs(b.position[1])).toBeLessThan(LINE.half);
    s.destroy();
  }, 120000);
  test('foncer dans les tas : tout vole, rien n’est refusé, le pas reste bref', async () => {
    for (const [name, x, y, heading, kmh] of [['pyramide', 0, 40, Math.PI / 2, 110], ['barils', 60, 40, Math.PI / 2, 160], ['porcelaine', -118, 30, Math.PI / 2, 120]] as const) {
      const s = new Simulation(await library(), map, { cars: [{ body: 'supercar' }], settings: { ...DEFAULT_SETTINGS } });
      s.player.place(x, y, heading, kmh / 3.6);
      let sum = 0, n = 0;
      for (let t = 0; t < 4; t += STEP) {
        s.input.throttle = t < 1 ? 1 : 0;
        const t0 = performance.now();
        s.step();
        sum += performance.now() - t0;
        n++;
      }
      const moved = s.world.props.list.filter((p) => Math.hypot(p.body.position[0] - p.home[0], p.body.position[1] - p.home[1]) > 1).length;
      console.log(`bac, ${name} à ${kmh} km/h : ${moved} objets déplacés, ${(sum / n).toFixed(2)} ms par pas`);
      expect(moved, name).toBeGreaterThan(12);
      expect(s.world.solver.dropped, name).toBe(0);
      // Le pas dispose de 4,17 ms ; large, pour une machine chargée.
      expect(sum / n, name).toBeLessThan(4);
      s.destroy();
    }
  }, 120000);
  test('le premier domino poussé, tous tombent', async () => {
    const s = new Simulation(await library(), map, { cars: [{ body: 'compact' }], settings: { ...DEFAULT_SETTINGS } });
    const [x, y, a] = DOMINOS[0], list = s.world.props.list.filter((p) => p.shape === PROP_SHAPES.domino);
    s.player.place(x - 6 * Math.cos(a), y - 6 * Math.sin(a), a, 5);
    const down = (): number => list.filter((p) => p.body.axes[8] < 0.8).length;
    let t = 0;
    for (; t < 60 && down() < list.length; t += STEP) {
      s.input.handbrake = t > 1.3 ? 1 : 0;
      s.step();
    }
    console.log(`bac : ${down()} dominos sur ${list.length} en ${t.toFixed(0)} s`);
    expect(list.length).toBe(DOMINOS.length);
    expect(down()).toBe(list.length);
    s.destroy();
  }, 120000);
  test('le ballon reste sur son terrain', async () => {
    const s = new Simulation(await library(), map, { cars: [{ body: 'compact' }], settings: { ...DEFAULT_SETTINGS } });
    s.player.place(PITCH.x - 30, PITCH.y, 0, 14);
    const balls = s.world.props.list.filter((p) => p.shape === PROP_SHAPES.ball && Math.abs(p.home[0] - PITCH.x) < PITCH.hx && Math.abs(p.home[1] - PITCH.y) < PITCH.hy);
    const goal: boolean[] = [];
    for (let t = 0; t < 14; t += STEP) {
      s.input.throttle = t < 2 ? 1 : 0;
      s.input.brake = t > 2.6 ? 1 : 0;
      s.step();
      goal.push(balls.some((p) => p.body.position[0] > PITCH.x + PITCH.hx + 0.9));
    }
    expect(balls.length).toBeGreaterThan(2);
    for (const p of balls) {
      const [x, y, z] = p.body.position;
      expect(z).toBeGreaterThan(0);
      expect(Math.abs(y - PITCH.y), `${x}, ${y}`).toBeLessThan(PITCH.hy + 1.5);
    }
    console.log(`bac : ${goal.some(Boolean) ? 'but' : 'pas de but'}`);
    s.destroy();
  }, 60000);
});
