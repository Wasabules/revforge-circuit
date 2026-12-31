// Là où l'on démarre devant la ligne d'un parcours fermé, le premier passage doit lancer le chrono : posée sur la ligne même, la voiture le lançait ou non, à un arrondi près.
import { expect, test } from 'vitest';
import { MAPS } from '../src/maps/index.ts';

test('aucun départ n’est posé sur la ligne', async () => {
  for (const entry of MAPS) {
    const map = await entry.load(), route = map.routes[0];
    if (!route) continue;
    const { line, gates } = route, n = line.length, g = gates[0];
    const a = line[(g + n - 1) % n], b = line[(g + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const [x, y] = map.spawns[0].position;
    const past = ((x - line[g][0]) * (b[0] - a[0]) + (y - line[g][1]) * (b[1] - a[1])) / l;
    expect(Math.abs(past), entry.id).toBeGreaterThan(4);
  }
}, 120_000);
