// Le contrat entre une carte et le jeu. Deux moitiés : le sol et les murs (`GameMap`, sans DOM ni three.js : la physique les lit, au besoin dans
// un worker, et les essais sous Node), et le décor (`MapScene`, three.js). Les deux viennent de la même description : ce qu'on voit est ce sur
// quoi on roule.
//
// Repère : celui de Revforge, x et y au sol, z vers le haut, en mètres ; cap en radians, 0 vers +x, positif vers la gauche.
import type { Group, PerspectiveCamera, Scene, WebGLRenderer } from 'three';
import type { GroundName } from '#revforge';
import type { V3 } from '../cars/kit/vec.ts';

export type MapId = 'circuit' | 'col' | 'aerodrome' | 'essais' | 'foret' | 'ville' | 'port' | 'lac' | 'corniche' | 'carriere' | 'bac' | 'record';

/** Le sol à la verticale d'un point. Réutilisé d'un appel à l'autre : `ground` n'alloue pas. */
export interface GroundSample {
  height: number;
  /** Unitaire, vers le haut. */
  normal: V3;
  surface: GroundName;
  /** Ce que la carte ajoute au revêtement (mouillé, glace) : 1, rien. */
  grip: number;
  /** La part de neige, et dans cette neige celle de glace, sous ce point (0 à 1) : les pneus du jeu n'y tiennent pas tous pareil. Absentes : rien. */
  snow?: number;
  ice?: number;
}

export interface Pose {
  position: V3;
  heading: number;
}

/** Un mur, un rail, une glissière : une ligne brisée à hauteur constante au-dessus de ses points, d'épaisseur `thickness`. */
export interface Wall {
  points: V3[];
  closed: boolean;
  height: number;
  thickness: number;
  kind: 'concrete' | 'rail' | 'tyres' | 'building' | 'rock' | 'fence';
}

/** Un objet rond qu'on ne traverse pas : un arbre, un poteau. */
export interface Post {
  at: V3;
  radius: number;
  height: number;
}

/** Un objet qu'on renverse : le jeu lui donne sa physique, le décor dessine `kind` à sa pose. */
export interface Prop {
  pose: Pose;
  kind: 'cone' | 'barrel' | 'tyre' | 'board' | 'bin' | 'pin' | 'ball' | 'crate' | 'domino';
}

/** Le tracé à suivre, pour le chronomètre, le retour sur la piste et la mini-carte. */
export interface Route {
  /** Le tracé moyen, un point tous les 2 à 5 m. */
  line: V3[];
  closed: boolean;
  /** Demi-largeur roulable à chaque point. */
  halfWidth: Float32Array;
  /** Les portes du chronomètre : des indices de `line`, la première étant le départ ; l'arrivée est la dernière (ouvert) ou la première (fermé). */
  gates: number[];
}

export interface GameMap {
  id: MapId;
  /** Le sol, partout : jamais de trou. Pur, déterministe, sans allocation ; appelé des milliers de fois par seconde. */
  ground(x: number, y: number, out: GroundSample): GroundSample;
  bounds: { x0: number; x1: number; y0: number; y1: number };
  walls: Wall[];
  posts: Post[];
  props: Prop[];
  /** La première est celle où l'on apparaît. */
  spawns: Pose[];
  routes: Route[];
  /** Où reposer une voiture perdue : sur le tracé, dans son sens. `heading` : son cap, pour une piste qui se prend dans les deux sens. */
  rescue(x: number, y: number, heading?: number): Pose;
  /** Sous cette hauteur (m), une voiture est dans l'eau : le jeu la repose. Absent : pas d'eau. */
  water?: number;
  /** La hauteur de la voûte au-dessus d'un point (m, celle de la carte) ; Infinity à ciel ouvert. Les caméras restent dessous. Absent : rien de couvert. */
  ceiling?(x: number, y: number): number;
  /** Ses tunnels, pour ce que leurs parois renvoient du son : la voûte (demi-largeur et hauteur, m), et de combien un point est dedans (0 : dehors, 1 : au
   *  cœur). Une carte n'a qu'une voûte. Absent : rien ne résonne. */
  tunnel?: { half: number; rise: number; inside(x: number, y: number): number };
}

/** Ce que soulèvent les pneus à un endroit, et la trace qu'ils y laissent (couleurs linéaires, 0 à 1). */
export interface Trail {
  /** La poussière (ou la poudre), les éclats, la trace. */
  dust: V3;
  chip: V3;
  track: V3;
  /** Combien se soulève, et l'opacité de la trace : 1, ce que fait une piste de gravier. */
  puff: number;
  mark: number;
}

export interface MapScene {
  root: Group;
  /** La pose d'un objet renversable (indice dans `props`). */
  setProp(index: number, position: V3, quaternion: readonly [number, number, number, number]): void;
  /** À chaque image. */
  update(camera: PerspectiveCamera, seconds: number): void;
  /** Pose le ciel, le brouillard, le soleil et l'exposition de la carte. `focus` : où l'ombre portée doit être fine. */
  light(scene: Scene, renderer: WebGLRenderer, focus: V3): void;
  dispose(): void;
  /** Les voitures viennent d'entrer dans la scène : la carte peut donner sa lumière à leurs matières (une nuit de réverbères), avant qu'elles ne se compilent. */
  adopt?(scene: Scene): void;
  /** Change les ombres portées sans reconstruire le décor. */
  setShadows?(level: ShadowLevel): void;
  /** Ce que les pneus soulèvent en ce point (repère de la carte), s'il diffère de ce que dit le revêtement ; null, le revêtement décide. Sans allocation. */
  trail?(x: number, y: number, surface: GroundName): Trail | null;
  /** Ce que le sol dessiné a de plus que celui de la physique en ce point (m ; de la poudreuse) : les traces s'y posent. Absent, rien. */
  skin?(x: number, y: number): number;
  /** La carte est sombre (nuit, sous-bois) : le jeu allume les phares. Absent, il en juge à la lumière posée. */
  dark?: boolean;
}

/** Les ombres portées : aucune, puis de plus en plus fines et de plus en plus loin. */
export type ShadowLevel = 'off' | 'low' | 'medium' | 'high';

export interface MapSceneOptions {
  quality: 'low' | 'medium' | 'high';
  /** Par défaut, celles de la qualité. */
  shadows?: ShadowLevel;
}

/** Ce qu'exporte le registre (`src/maps/index.ts`) : le sol d'abord, le décor à la demande. */
export interface MapEntry {
  id: MapId;
  load(): Promise<GameMap>;
  loadScene(map: GameMap, options: MapSceneOptions): Promise<MapScene>;
}
