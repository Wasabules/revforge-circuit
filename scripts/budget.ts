// Le budget : triangles et appels de dessin de chaque voiture, à chaque niveau de détail. Lancé par `npm run budget` (vitest, sans navigateur).
import { test } from 'vitest';
import { BODY_IDS, LODS, buildSoups } from '../src/cars/index.ts';
import { allPhysics } from '../tests/outils.ts';

test('budget', async () => {
  const physics = await allPhysics();
  const lines = ['| Voiture | Niveau | Triangles | Appels de dessin | Peinture | Garnitures | Mécanique | Verres | Habitacle et plateforme | Sommets | Mémoire | Construction |', '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |'];
  for (const id of BODY_IDS) for (const lod of LODS) {
    const t0 = performance.now();
    const { soups } = buildSoups(physics[id], lod);
    const ms = performance.now() - t0;
    const n = (k: keyof typeof soups): number => soups[k]?.triangles ?? 0;
    const used = Object.entries(soups).filter(([k, s]) => k !== 'blur' && s!.triangles > 0);
    const total = used.reduce((a, [, s]) => a + s!.triangles, 0);
    const vertices = used.reduce((a, [, s]) => a + s!.vertices, 0);
    const bytes = used.reduce((a, [k, s]) => a + s!.vertices * (12 + 8 + 8 + 4 + (k === 'rig' ? 12 : 0)) + s!.idx.length * (s!.vertices > 65535 ? 4 : 2), 0);
    lines.push(`| ${id} | ${lod} | ${total} | ${used.length} | ${n('paint') + n('accent')} | ${n('trim')} | ${n('rig')} | ${n('glass') + n('lens')} | ${n('cabin') + n('platform')} | ${vertices} | ${(bytes / 1e6).toFixed(1)} Mo | ${ms.toFixed(0)} ms |`);
  }
  console.log(lines.join('\n'));
});
