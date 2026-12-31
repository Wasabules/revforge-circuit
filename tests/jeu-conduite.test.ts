// La conduite du jeu : ce que les styles ajoutent à la physique de Revforge, les pneus de chaque terrain, l'anneau relevé, et le mélange des sons.
// Ces essais disent que la voiture tient et répond ; qu'elle soit plaisante, c'est au volant que ça se juge.
import { expect, test } from 'vitest';
import type { BodyId } from '../src/cars/physics.ts';
import { engineMix, MIX_PARTS, mixOf } from '../src/game/audio/mix.ts';
import { GAME_TYRES, gripFactor, HANDLING, HANDLINGS, keyStick, speedShare, TYRES, tyreFor, type Handling, type RealTyre } from '../src/game/sim/handling.ts';
import { DEFAULT_SETTINGS, Simulation } from '../src/game/sim/simulation.ts';
import { STEP } from '../src/game/physics/world.ts';
import type { GameMap } from '../src/maps/types.ts';
import { bareMap, library } from './jeu-outils.ts';

const G = 9.81;

async function driving(map: GameMap, body: BodyId, handling: Handling, tyre: RealTyre = 'body'): Promise<Simulation> {
  return new Simulation(await library(), map, { cars: [{ body }], settings: { ...DEFAULT_SETTINGS, handling, tyre } });
}
function motion(s: Simulation): { v: number; slip: number; lateral: number } {
  const b = s.player.body, a = b.axes, u = b.velocity;
  const v = u[0] * a[0] + u[1] * a[1] + u[2] * a[2], side = u[0] * a[3] + u[1] * a[4] + u[2] * a[5];
  const yaw = b.angular[0] * a[6] + b.angular[1] * a[7] + b.angular[2] * a[8];
  return { v, slip: (Math.atan2(side, Math.max(Math.abs(v), 0.5)) * 180) / Math.PI, lateral: (yaw * v) / G };
}
function play(s: Simulation, seconds: number, drive: (t: number) => { steer?: number; throttle?: number; brake?: number }, each?: (t: number) => void): void {
  for (let k = 0; k * STEP < seconds; k++) {
    Object.assign(s.input, { keys: true, steer: 0, throttle: 0, brake: 0, handbrake: 0, shift: 0 }, drive(k * STEP));
    s.step(STEP);
    each?.((k + 1) * STEP);
  }
}
/** Une touche tenue trois secondes à vitesse tenue : le virage établi (g), la plus forte dérive (°), et le temps pour faire un demi-g. */
async function corner(map: GameMap, body: BodyId, handling: Handling, kmh: number, tyre: RealTyre = 'body', brake = false): Promise<{ held: number; slip: number; half: number }> {
  const s = await driving(map, body, handling, tyre), v = kmh / 3.6;
  const pedal = (): { throttle: number } => ({ throttle: motion(s).v < v ? 1 : 0 });
  s.player.place(0, 0, 0, v);
  play(s, 1, pedal);
  let sum = 0, n = 0, slip = 0, half = Infinity;
  play(s, 3, () => ({ steer: 1, ...(brake ? { brake: 1 } : pedal()) }), (t) => {
    const m = motion(s);
    if (m.lateral > 0.5 && t < half) half = t;
    slip = Math.max(slip, Math.abs(m.slip));
    if (brake ? t < 1.5 : t > 2) {
      sum += m.lateral;
      n++;
    }
  });
  s.destroy();
  return { held: sum / n, slip, half };
}

test('« Simulation » n’ajoute rien : l’adhérence, l’appui et la touche de Revforge', () => {
  const h = HANDLING.real;
  expect([h.downforce, h.fast, h.keyS, h.keyFastS, h.keep, h.level, h.catchYaw]).toEqual([0, 0, 0, 0, 0, 0, 0]);
  for (const t of ['body', 'touring', 'summer', 'sport', 'semislick', 'drag'] as const) expect(gripFactor(t, 'real', 'asphalt')).toBe(1);
});

test('du plus réaliste au plus tolérant, chaque style tient mieux, sur la route et en dehors', () => {
  for (const ground of ['asphalt', 'gravel', 'grass', 'gravelTrap'] as const) {
    const [arcade, sport, real] = HANDLINGS.map((h) => gripFactor('body', h, ground));
    expect(arcade).toBeGreaterThan(sport);
    expect(sport).toBeGreaterThan(real);
  }
  expect(speedShare(0)).toBe(0);
  expect(speedShare(200 / 3.6)).toBeCloseTo(1, 9);
  expect(speedShare(200)).toBe(2);
});

test('chaque terrain a son pneu : la terre, la neige, la glace', () => {
  const real = GAME_TYRES.filter((t): t is RealTyre => t !== 'auto');
  expect(Object.keys(TYRES).sort()).toEqual([...real].sort());
  const best = (score: (t: RealTyre) => number): RealTyre => real.reduce((a, b) => (score(b) > score(a) ? b : a));
  expect(best((t) => gripFactor(t, 'sport', 'gravel'))).toBe('rally');
  expect(best((t) => gripFactor(t, 'sport', 'grass'))).toBe('rally');
  expect(best((t) => gripFactor(t, 'sport', 'gravel', 1, 0))).toBe('studded');
  expect(best((t) => gripFactor(t, 'sport', 'gravel', 1, 1))).toBe('studded');
  expect(gripFactor('winter', 'sport', 'gravel', 1, 0)).toBeGreaterThan(1.8 * gripFactor('body', 'sport', 'gravel', 1, 0));
  // Automatique : la carte choisit ; un choix du joueur passe devant.
  expect(tyreFor('auto', 'lac')).toBe('studded');
  expect(tyreFor('auto', 'foret')).toBe('rally');
  expect(tyreFor('auto', 'essais')).toBe('body');
  expect(tyreFor('semislick', 'lac')).toBe('semislick');
});

test('une touche tenue va à fond dans le temps du style, et repart de zéro lâchée ou inversée', () => {
  let x = 0, t = 0;
  while (x < 1 && t < 2) {
    x = keyStick(x, 1, 14, 'sport', STEP);
    t += STEP;
  }
  expect(t).toBeCloseTo(HANDLING.sport.keyS + 0.2 * (HANDLING.sport.keyFastS - HANDLING.sport.keyS), 1);
  expect(keyStick(1, 0, 20, 'sport', STEP)).toBe(0);
  expect(keyStick(1, -1, 20, 'sport', STEP)).toBeLessThan(0);
});

test.each<[BodyId, number]>([['compact', 80], ['compact', 160], ['coupe', 120], ['supercar', 200], ['retro', 100]])('Sport, touche tenue : %s à %i km/h tourne franchement et tout de suite, sans partir', async (body, kmh) => {
  const c = await corner(bareMap(), body, 'sport', kmh);
  expect(c.held).toBeGreaterThan(0.9);
  expect(c.half).toBeLessThan(0.45);
  expect(c.slip).toBeLessThan(12);
});

test('freiner à fond en tournant laisse tourner, là où la simulation va tout droit', async () => {
  const sport = await corner(bareMap(), 'compact', 'sport', 140, 'body', true), real = await corner(bareMap(), 'compact', 'real', 140, 'body', true);
  expect(sport.held).toBeGreaterThan(0.45);
  expect(sport.held).toBeGreaterThan(1.5 * real.held);
});

test('pied au plancher, les gaz reviennent toujours : ni un dérapage au pas ni une épingle ne les laissent coupés', async () => {
  const s = await driving(bareMap(undefined, { surface: 'gravel' }), 'compact', 'sport');
  s.player.place(0, 0, 0, 9);
  // Un tête-à-queue au frein à main, gaz ouverts, jusqu'au pas ; puis tout droit.
  play(s, 2.5, () => ({ steer: 1, throttle: 1 }));
  for (let k = 0; k < 6 / STEP && motion(s).v > 1.5; k++) {
    Object.assign(s.input, { keys: true, steer: 1, throttle: 1, brake: 0, handbrake: 1 });
    s.step(STEP);
  }
  play(s, 5, () => ({ throttle: 1 }));
  expect(motion(s).v).toBeGreaterThan(12);
  // Une épingle au pas : la caisse est de travers de 10 à 15°, rien ne glisse, et le moteur tire.
  s.player.place(0, 0, 0, 5);
  let slip = 0, open = 0, n = 0;
  play(s, 2.5, () => ({ steer: 1, throttle: motion(s).v < 6 ? 1 : 0 }), () => {
    slip = Math.max(slip, Math.abs(motion(s).slip));
    if (s.input.throttle > 0) {
      open += s.player.controls.throttle;
      n++;
    }
  });
  s.destroy();
  expect(slip).toBeGreaterThan(8);
  expect(open / Math.max(n, 1)).toBeGreaterThan(0.45);
}, 30_000);

test('hors de la route et sur la neige, la voiture tourne encore', async () => {
  const snow = bareMap(undefined, { surface: 'gravel', grip: 0.38 / 0.7 }), ground = snow.ground.bind(snow);
  snow.ground = (x, y, out) => {
    ground(x, y, out);
    out.snow = 1;
    out.ice = 0;
    return out;
  };
  const [grass, dirt, bald, studded] = await Promise.all([
    corner(bareMap(undefined, { surface: 'grass' }), 'compact', 'sport', 60),
    corner(bareMap(undefined, { surface: 'gravel' }), 'compact', 'sport', 60, 'rally'),
    corner(snow, 'compact', 'sport', 60),
    corner(snow, 'compact', 'sport', 60, 'studded'),
  ]);
  expect(grass.held).toBeGreaterThan(0.42);
  expect(dirt.held).toBeGreaterThan(0.8);
  expect(studded.held).toBeGreaterThan(0.55);
  expect(studded.held).toBeGreaterThan(2 * bald.held);
});

test.each<[BodyId]>([['compact'], ['coupe'], ['supercar']])('un anneau relevé se tient à 180 km/h, au clavier : %s', async (body) => {
  // L'anneau du terrain d'essai : 170 m de rayon, penché de 0,5 rad.
  const R = 170, slope = Math.tan(0.5), v = 180 / 3.6;
  const s = await driving(bareMap((x, y) => (Math.hypot(x, y) - R) * slope), body, 'sport');
  s.player.place(0, -R, 0, v * 0.9);
  const radius = (): number => Math.hypot(s.player.body.position[0], s.player.body.position[1]);
  let wide = 0;
  play(s, 20, () => {
    // Il vise la ligne, une seconde devant, et presse la touche si la voiture tourne trop peu, ou trop.
    const { position: p, axes: a, angular } = s.player.body, now = motion(s).v, at = Math.atan2(p[1], p[0]) + now / R;
    const dx = R * Math.cos(at) - p[0], dy = R * Math.sin(at) - p[1], fx = dx * a[0] + dy * a[1], fy = dx * a[3] + dy * a[4];
    const more = (2 * fy * now * now) / (fx * fx + fy * fy) - angular[2] * now;
    return { steer: more > 0.9 ? 1 : more < -0.9 ? -1 : 0, throttle: now < v ? 1 : 0 };
  }, () => { wide = Math.max(wide, Math.abs(radius() - R)); });
  const end = motion(s);
  s.destroy();
  expect(wide).toBeLessThan(9);
  expect(end.v).toBeGreaterThan(0.9 * v);
});

test('le mélange gardé d’une autre visite est ramené à ce qui existe', () => {
  const plain = mixOf(undefined);
  expect(Object.keys(plain)).toEqual([...MIX_PARTS]);
  expect(Object.values(plain).every((x) => x === 1)).toBe(true);
  const kept = mixOf({ wind: 0, tyres: 0.5, exhaust: -1, turbo: Number.NaN, intake: 'fort', engine: 99, inconnu: 3 });
  expect(kept).toEqual({ ...plain, wind: 0, tyres: 0.5 });
  expect(engineMix(kept)).not.toHaveProperty('others');
});
