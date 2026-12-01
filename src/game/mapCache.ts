// Les cartes en réserve : le sol et le décor de la dernière demandée, préparés d'avance quand on ne touche à rien, gardés d'une partie à l'autre.
import { prepareTextures } from '../maps/scene/textures.ts';
import type { GameMap, MapScene } from '../maps/types.ts';
import { mapEntry, type MapKey } from './maps.ts';
import type { Quality } from './session.ts';

export class MapCache {
  private readonly grounds = new Map<MapKey, Promise<GameMap>>();
  private kept: { key: MapKey; quality: Quality; scene: Promise<MapScene> } | null = null;

  /** Le sol d'une carte (sans décor). */
  ground(key: MapKey): Promise<GameMap> {
    let g = this.grounds.get(key);
    if (!g) {
      g = mapEntry(key).load();
      g.catch(() => this.grounds.delete(key));
      this.grounds.set(key, g);
      // Deux sols au plus : celui qu'on quitte et celui qu'on prend.
      if (this.grounds.size > 2) this.grounds.delete(this.grounds.keys().next().value!);
    }
    return g;
  }

  async scene(key: MapKey, quality: Quality): Promise<{ map: GameMap; scene: MapScene }> {
    const map = await this.ground(key);
    if (this.kept?.key !== key || this.kept.quality !== quality) {
      const old = this.kept;
      const scene = prepareTextures().then(() => mapEntry(key).loadScene(map, { quality }));
      this.kept = { key, quality, scene };
      scene.catch(() => {
        this.kept = null;
      });
      void old?.scene.then((s) => s.dispose()).catch(() => undefined);
    }
    return { map, scene: await this.kept.scene };
  }

  has(key: MapKey, quality: Quality): boolean {
    return this.kept?.key === key && this.kept.quality === quality;
  }
}
