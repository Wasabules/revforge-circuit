# Revforge Circuit : notes techniques

[English](technical.md)

Le jeu, les voitures et les cartes, du côté du code. Pour jouer, voir le [README](../README.fr.md).

Sept voitures, une moto, un scooter et une monoplace, une par carrosserie de Revforge, entièrement générées par du code (aucun fichier de modèle, aucune texture, aucune image) : des
dessins faits pour le jeu, sans marque ; la berline a les proportions d'une familiale des années 90. Dimensions, voies, empattement, roues, garde au sol, débattements, sorties
d'échappement et place du conducteur viennent de la bibliothèque (`RevforgeVehicle.mount`, les sources du son, le préréglage).

## Lancer

```bash
npm ci
npm run dev            # http://127.0.0.1:4195/ : le showroom ; /plateau.html : huit voitures ; /atelier.html : une voiture nue, pour dessiner
npm run build          # vérifie les types, puis construit dist/
npm run preview        # sert dist/ sur le port 4195
npm test               # maillages, passages de roue, liaisons, dimensions, textes : sans navigateur
npm run test:e2e       # fumée Playwright du showroom construit, muette, port 4195 (REVFORGE_CIRCUIT_PORT en choisit un autre) ; après npm run build
npm run budget         # le tableau ci-dessous
node scripts/mesure-plateau.mjs 8        # le temps d'une image à huit voitures (serveur lancé)
node scripts/captures.mjs dossier        # les captures ; node scripts/film.mjs banc.mp4 supercar bumps frontAxle pour un film du banc (ffmpeg)
```

`scripts/site.sh` construit le site publié (le jeu à la racine, le showroom dans `showroom.html`, les licences). Seul `jeu.html` joue du son, après un geste. Aucune page ne charge quoi que ce soit d'ailleurs.

## Le paquet de Revforge

`vendor/revforge` contient le paquet npm construit (`index.js`, `index.d.ts`, `revforge.wasm` et sa variante vectorielle `revforge-simd.wasm`), `presets.json` et la révision d'où il vient
(`SOURCE`). Le code l'importe par `#revforge` (`imports` de `package.json`), que Node, Vite et TypeScript lisent pareil. Pour le
reconstruire depuis le dépôt d'à côté, dans une copie (rien n'est écrit chez lui) : `npm run paquet`, ou `scripts/paquet.sh dépôt révision`.

## Comment une voiture est faite

- `src/cars/kit` : courbes, volumes (champs fondus), maillages de base, la « soupe » (un maillage dont chaque sommet porte sa matière et son os).
- `src/cars/body` : la carrosserie est un volume F(x, y, z) lisse (`shape.ts`, une caisse basse et un habitacle raccordés). Des nappes y sont
  tendues (`sheets.ts`), puis découpées par des fonctions de l'espace (`panel.ts`) : portes, vitres, optiques, passages de roue. Les
  normales viennent de F : les reflets passent d'une tôle à l'autre. `arch.ts` tire le passage de roue de la physique (le plus petit qui
  laisse passer la roue sur tout son débattement et tout son braquage). `details.ts` : optiques, calandres, rétroviseurs, poignées…
- `src/cars/designs` : les sept dessins, un fichier chacun. Un dessin peut avoir plusieurs présentations (`styles`) : la berline en a trois, la normale, la
  sport et celle de record (`sedan-record.ts`), que son préréglage impose (`ownStyle`, `physics.ts`) avec ses propres teintes et un toit plus bas
  (`LOWERED`). `kit.refine` resserre le maillage là où passe une découpe, et seulement là.
- `src/cars/open` : la moto, le scooter, leur pilote et la monoplace, sans tôlerie à découper : des volumes assemblés autour du montage. Le pilote est un squelette de
  plus, posé sur ce que la physique dit de lui (buste, pied à terre, guidon) ; ses coudes et ses genoux se calculent. Après une chute, un pantin le remplace.
  Les deux-roues partagent leurs os (`bikeBones`) et leur pilote ; `Perch` dit où il est assis, combien il se tient droit. `isTwoWheeler`
  (`physics.ts`) est le seul test qui les désigne. Un variateur à galets n'a pas de marche arrière : `CarHost.walk` pousse la caisse au pas, comme des pieds.
  Un deux-roues retombé là où on vient de le relever, ou planté gaz ouverts (`STUCK_SECONDS`, `simulation.ts`), revient sur le tracé.
- `src/cars/wheel`, `chassis`, `cabin` : roues, liaisons au sol (les trains de `core/src/chassis.cpp`), plateforme, habitacle.
- `src/cars/chassis/rig.ts` : le squelette. Toute la mécanique est un seul maillage dont les os sont calculés à chaque image des états de la
  physique. Ressorts, barres antiroulis, traverse de torsion, soufflets et flexibles sont portés par deux os : ils se compriment et se
  vrillent sans calcul de plus.
- `src/cars/car.ts` : la voiture dans three.js. Rien de `src/cars` ne touche au DOM.

## L'interface pour le jeu

```ts
import { CarModel, DESIGNS, Garage, heatDiscs, loadLibrary, physicsFor, stateFromOutput } from './src/cars/index.ts';

const library = await loadLibrary(wasmUrl);
const garage = new Garage();                                   // partage les maillages entre voitures de même carrosserie
const vehicle = library.createVehicle({ preset: 'v12' });
const physics = physicsFor(library, vehicle, 'v12');           // montage, sorties d'échappement, transmission
const car = new CarModel(physics, garage, { paint: DESIGNS[physics.body].paints[0], lod: 1 });
scene.add(car.root);

// à chaque image, après le pas de physique :
out = vehicle.output(out);
stateFromOutput(physics, out, car.state, { throttle, brake, reverse, orientation, position });   // la pose de la caisse du jeu
heatDiscs(car.state, dt);                                      // facultatif : la lueur des disques
car.setPose(position, orientation);                            // repère de Revforge (z vers le haut, quaternion w x y z)
car.selectLod(camera, viewportHeight);
car.update(car.state);

car.exhaustOutlets[0];   // `exhaust_outlet_0` : un Object3D à la bouche, +x dans le sens du jet, `userData.radius` ; pour les flammes
car.setGhost(1); car.setExplode(1); car.setPaint(spec); car.dispose();
```

`CarVisualState` (`src/cars/state.ts`) est tout ce que le dessin lit ; un rejeu ou un autre moteur physique peut la remplir lui-même.
`CarOptions.shadowLod` (2) : l'ombre d'une voiture proche est portée par un niveau plus simple. La lueur des feux est émissive : un bloom
dans le jeu la fera déborder.

### Les moteurs

Une carrosserie a un dessin, et autant de moteurs que Revforge a de préréglages pour elle : `CAR_ENGINES` (`src/cars/library.ts`) les lit dans
`presets.json`, celui d'origine (`CAR_PRESETS`) d'abord. Un préréglage est une voiture entière : `physicsFor` en donne les jantes, les pneus, la
transmission et les sorties d'échappement, et `Garage` fait un maillage par `CarPhysics` différent. Le moteur dessiné sous la carrosserie
transparente suit l'architecture et le nombre de cylindres du préréglage. L'électrique manque, chaque dessin ayant un moteur et une ligne
d'échappement. Un préréglage de plus demande ses deux textes `engine.<id>` (`src/game/ui/i18n.ts`), son nom français (`src/game/garage/fleet.ts`),
sa fiche et son montage mesurés d'avance (`FICHES=1 npx vitest run tests/parc.test.ts`) ; `tests/jeu-moteurs.test.ts` fait
faire à chacun le tour de l'anneau d'essai. Dans une adresse : `jeu.html?car=coupe&engine=iron_six_warhorse`. Un meilleur tour se garde par
carte, par carrosserie et par moteur, à part pour une voiture réglée.

### Les réglages d'une voiture

`src/cars/tuning.ts`, sans DOM, recopie de `web/src/lib/config.ts` du dépôt de Revforge les champs, les valeurs, les bornes et les défauts d'une voiture :
`tests/reglages.test.ts` les compare quand ce dépôt est à côté (`REVFORGE=/chemin` pour dire où). Une voiture réglée n'est que ses écarts à son
préréglage (`Changes`) : revenir à l'origine, c'est les effacer, et un préréglage qui change emporte ce qu'on n'a pas touché. `settingsOf` dit quels
réglages ont un objet sur ce moteur, `valuesOf` et `boundsOf` lesquelles de leurs valeurs ; `coherent` ramène une configuration qui n'existe pas à
celle qui existe. `carJson` est le seul endroit qui fait le JSON que lit la bibliothèque : `CarSetup.tuning` y passe pour la physique, `readPhysics`
pour le dessin (jantes, sorties, moteur), et le son se fait des octets du véhicule, donc de la même voiture. Une voiture
sans pneus à elle (`tyre: 'body'`) a ceux de sa carrosserie ; carrosserie et électrique n'y sont pas.

L'écran (`src/game/ui/tuning.ts`, ses textes dans `tuningTexts.ts`) s'ouvre de l'accueil. Sa fiche est mesurée, dans un worker (`src/game/garage`) :
`measure.ts` fait rouler la voiture, pied au plancher, sur le châssis de référence de la bibliothèque. Les réglages (par préréglage) et les voitures
gardées sous un nom sont dans `localStorage` (`revforge-circuit.tuning`) ; `store.ts` relit tout champ par champ et laisse ce qu'il ne comprend pas.

Une voiture du simulateur se monte par son lien de partage : dans l'adresse (`jeu.html#m=…`, ce que fait le bouton « Conduire dans le jeu 3D » du site),
ou collé dans « Mes voitures ». `src/cars/link.ts` le lit et part du préréglage de cette carrosserie où il y a le moins à changer : un préréglage
revient donc tel quel. Il ne reste de l'état au départ que ce qui n'est pas « une nuit dehors », le défaut du site, et des pneus que ce qui n'est pas
« toutes saisons ». `tests/liens.json` garde des liens écrits et relus par le simulateur lui-même ; à refaire s'il gagne un réglage.

## Le budget

Triangles et appels de dessin, une voiture seule (le flou des roues ajoute un appel au-delà de 20 km/h environ ; l'ombre d'une voiture proche, trois
ou quatre) :

| Voiture | Niveau | Triangles | Appels de dessin | Peinture | Garnitures | Mécanique | Verres | Habitacle et plateforme | Sommets | Mémoire |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Citadine | 0 | 242 316 | 8 | 46812 | 57348 | 106864 | 8484 | 22808 | 197746 | 9.5 Mo |
| Citadine | 1 | 57 236 | 8 | 6160 | 12936 | 26202 | 1812 | 10126 | 51906 | 2.3 Mo |
| Citadine | 2 | 20 426 | 5 | 2082 | 7958 | 9852 | 534 | 0 | 18081 | 0.8 Mo |
| Citadine | 3 | 5 108 | 5 | 1138 | 2572 | 1136 | 262 | 0 | 5597 | 0.2 Mo |
| Compacte | 0 | 259 118 | 8 | 60642 | 67968 | 98248 | 9420 | 22840 | 219991 | 10.3 Mo |
| Compacte | 1 | 62 197 | 8 | 8354 | 20737 | 21042 | 2008 | 10056 | 61192 | 2.6 Mo |
| Compacte | 2 | 19 234 | 5 | 2850 | 7860 | 7964 | 560 | 0 | 17790 | 0.8 Mo |
| Compacte | 3 | 5 226 | 5 | 1384 | 2450 | 1136 | 256 | 0 | 5457 | 0.2 Mo |
| Coupé | 0 | 266 322 | 8 | 55012 | 68964 | 108704 | 8204 | 25438 | 225126 | 10.6 Mo |
| Coupé | 1 | 62 210 | 8 | 8106 | 18468 | 23076 | 1704 | 10856 | 60551 | 2.6 Mo |
| Coupé | 2 | 17 970 | 5 | 2518 | 7236 | 7804 | 412 | 0 | 16855 | 0.7 Mo |
| Coupé | 3 | 5 424 | 5 | 1312 | 2788 | 1136 | 188 | 0 | 5711 | 0.2 Mo |
| Supercar | 0 | 258 620 | 8 | 53068 | 69202 | 113176 | 6566 | 16608 | 225678 | 11.1 Mo |
| Supercar | 1 | 65 084 | 8 | 7354 | 24038 | 24688 | 1322 | 7682 | 67247 | 2.9 Mo |
| Supercar | 2 | 17 174 | 5 | 2402 | 6166 | 8236 | 370 | 0 | 16899 | 0.7 Mo |
| Supercar | 3 | 5 712 | 5 | 1140 | 3268 | 1136 | 168 | 0 | 5835 | 0.2 Mo |
| Fourgon | 0 | 266 964 | 7 | 60932 | 72936 | 105200 | 6098 | 21798 | 219055 | 10.3 Mo |
| Fourgon | 1 | 62 566 | 7 | 6992 | 19178 | 26794 | 1398 | 8204 | 58471 | 2.6 Mo |
| Fourgon | 2 | 21 062 | 4 | 3782 | 6954 | 9788 | 538 | 0 | 18736 | 0.8 Mo |
| Fourgon | 3 | 6 094 | 4 | 1548 | 3184 | 1136 | 226 | 0 | 6313 | 0.2 Mo |
| Rétro | 0 | 272 488 | 7 | 50588 | 76336 | 115832 | 7432 | 22300 | 223633 | 11.1 Mo |
| Rétro | 1 | 66 704 | 7 | 6928 | 17288 | 31782 | 1598 | 9108 | 60738 | 2.7 Mo |
| Rétro | 2 | 23 850 | 4 | 2264 | 9036 | 12124 | 426 | 0 | 21467 | 1.0 Mo |
| Rétro | 3 | 6 776 | 4 | 980 | 4460 | 1136 | 200 | 0 | 7223 | 0.3 Mo |
| Berline | 0 | 317 806 | 7 | 76950 | 85804 | 120324 | 11750 | 22978 | 255970 | 12.5 Mo |
| Berline | 1 | 78 116 | 7 | 11400 | 26868 | 26570 | 3288 | 9990 | 70101 | 3.0 Mo |
| Berline | 2 | 25 862 | 4 | 5192 | 10174 | 9984 | 512 | 0 | 22266 | 1.0 Mo |
| Berline | 3 | 6 742 | 4 | 2516 | 2862 | 1136 | 228 | 0 | 6823 | 0.3 Mo |
| Moto | 0 | 71 454 | 5 | 7352 | 22492 | 40840 | 770 | 0 | 52712 | 2.5 Mo |
| Moto | 1 | 26 309 | 5 | 2594 | 7764 | 15678 | 273 | 0 | 22517 | 1.0 Mo |
| Moto | 2 | 12 631 | 5 | 916 | 4488 | 7150 | 77 | 0 | 12927 | 0.6 Mo |
| Moto | 3 | 7 830 | 5 | 668 | 2432 | 4676 | 54 | 0 | 8750 | 0.4 Mo |
| Monoplace | 0 | 57 980 | 4 | 16588 | 13556 | 27836 | 0 | 0 | 38874 | 1.8 Mo |
| Monoplace | 1 | 27 528 | 4 | 6512 | 7924 | 13092 | 0 | 0 | 23003 | 1.0 Mo |
| Monoplace | 2 | 12 608 | 4 | 2806 | 4480 | 5322 | 0 | 0 | 11265 | 0.5 Mo |
| Monoplace | 3 | 6 322 | 4 | 1554 | 1416 | 3352 | 0 | 0 | 5939 | 0.3 Mo |

Le niveau se choisit à la hauteur de la voiture à l'écran (210, 85, 30 pixels). Huit voitures en poursuite, ombres comprises, en 1920 × 1080
avec anticrénelage, sur un Intel UHD 630 (2018), la carte graphique attendue à chaque image : médiane de 14,5 à 16,6 ms en
poursuite (107 appels, 0,7 million de triangles), 13 à 14 ms de la tribune ; 95 % des images sous 16 à 21 ms. Pendant que d'autres calculs chargeaient la
machine (charge moyenne de 8 à 11 pour 12 fils), une mesure a donné 21 et 22 ms. La scène n'a qu'un sol et une lumière : le circuit prendra sa part.

## Ce qui est simplifié

- La brique véhicule fait coulisser la roue droit le long de l'axe de la caisse, et braque autour du centre de la roue. De vrais bras
  décriraient un arc et le pivot serait incliné : les bras et biellettes dessinés s'allongent donc un peu (au plus 10 % pour un bras, 7 % pour une
  biellette de direction, 14 % pour un arbre de roue, dont la tulipe le cache), bornés par `tests/liaisons.test.ts`. Les deux bouts de la crémaillère
  suivent chacun leur roue ; l'écart est caché dans le carter.
- Les pneus arrière de la supercar font 238 mm de large, pas 305 : la voie (1,70 m) et la largeur (1,95 m) de la physique n'en laissent pas plus.
- Le dessus des passages de roue est haut sur les voitures à grand débattement : la roue y passe braquée à fond et suspension à fond, comme l'essai le demande.
- La chaleur des disques est un ordre de grandeur, pour l'image.

## Le jeu

`jeu.html` : choisir une carte et une voiture, et rouler, avec le son. `src/game` ne contient que le jeu ; les cartes sont dans `src/maps`
(le contrat est `src/maps/types.ts`), branchées par `src/game/maps.ts`. `?secours` ajoute une carte minuscule, `?worker=0` garde la physique dans la
page, `?map=…&car=…&opponents=…&quality=…&lang=…` choisissent d'avance, `?go` part tout de suite.

```bash
npx vite build && npx vite preview --port 4232     # http://127.0.0.1:4232/jeu.html
npm test -- tests/jeu-*                            # la physique, les chocs, le son, les caméras, le volant : sans navigateur
npx playwright test -c playwright.jeu.config.ts    # la fumée sous Chromium et Firefox, muette
```

- `physics/` : la caisse (un solide, masse et inertie du montage) intégrée à 1/240 s en Euler semi-implicite sous `RevforgeVehicle.step` (`carHost.ts`) ; le
  sol sous chaque roue, plan équivalent d'un disque enfoncé dans le profil (`wheelGround.ts`, exact sur un plan, sans saut sur une marche) ; les chocs par
  impulsions (`solver.ts`, `shapes.ts`, `boxes.ts`, `statics.ts`), les objets renversables (`props.ts`), le monde (`world.ts`).
- `sim/` : une partie (joueur, adversaires, chronomètre par portes), son instantané, et le worker où elle tourne ; `client.ts` interpole pour l'image.
- `audio/` : un worklet de la bibliothèque par voiture écoutée (la sienne et les trois plus proches), nourri droit par le worker ; l'auditeur est la
  caméra. Les flammes s'allument aux détonations que la bibliothèque signale. Aucun bruit de voiture ne vient d'un fichier. `echo.ts` est ce que renvoie un tunnel (à l'accueil, et
  sur les cartes qui en ont un) : la voiture vue dans ses parois comme dans des miroirs, des dizaines de milliers de fois, chaque image affaiblie par ses
  rebonds et par l'air. Il reçoit ce que la voiture rayonne tout autour d'elle (`renderAround`), et non ce qui arrive à l'oreille : les parois
  entendent aussi le côté où l'on n'est pas. Le niveau vient de la même somme, réduit pour ne pas couvrir le moteur et ses détonations ; le navigateur
  l'applique (`ConvolverNode`), et la sortie arrondit un coup qui s'écrêterait. `quality.ts` a les trois modes du son (complet, équilibré, léger) : le
  détail de chaque voix (`setDetail`), combien on en entend, la longueur de l'écho. En automatique, `bench.worker.ts` mesure ce que coûte une voix sur
  l'appareil, et `Pace` choisit ; il descend quand le son manque (l'horloge du son prend du retard), et ne remonte qu'après un long calme. Le coût que le
  worklet dit de lui-même ne sert pas : son horloge compte en millisecondes, et un processeur peu chargé ralentit. Le jeu prend `revforge-simd.wasm` là où
  le navigateur sait le lire : le même son, au bit près, pour un tiers de calcul en moins.
- `music/` : le seul enregistrement du jeu, un morceau de 172 temps à la minute, en quatre couches (batterie, basse, clavier, nappe) coupées en tranches de
  quatre mesures par `scripts/musique.py`. `audio/score.ts` est la partition, sans son ni page : ce qui suit chaque tranche (le morceau tourne sans sa fin :
  la mesure 140 et la mesure 32 sont sur le même accord), et ce qu'on entend selon l'écran, l'allure et la dérive. `audio/music.ts` décode les tranches deux
  secondes et demie d'avance et les pose à l'échantillon près sur l'horloge du son ; on ne saute d'un endroit à l'autre que sur une barre de mesure.
- `render/` : les voitures (maillages calculés dans des workers), caméras, fumée, poussière, marques, flammes, phares. `ui/` : les écrans, décrits plus bas, et les textes.

### L'ouverture, et la musique à l'image

`ui/gate.ts` est le rideau, à l'ouverture comme à l'entrée en piste. Derrière lui se préparent la bibliothèque, la voiture au plus fin, les polices, le son et
ses voix, le début de la musique, la carte choisie et ses programmes de dessin ; puis des images se dessinent sans se montrer, jusqu'à vingt de suite sans
à-coup (trois secondes au plus). Rien ne bouge ni ne joue avant. Le navigateur n'ouvre le son que sur un geste : c'est celui qui lève le rideau, et la musique
et la route partent ensemble, sur le premier temps. En piste, le rideau se lève sur une barre de mesure. Un son qui ne s'ouvre pas ne retient personne ; et
chaque étape a son délai (trente à soixante secondes) : ce qui échoue ou ne répond pas arrive ensuite, quand il peut.

Le tunnel a un arceau tous les neuf mètres, et la croisière en passe un par temps (`CRUISE`, 93 km/h) : moins de trois par seconde, au-delà un clignotement
peut gêner. `Parade.dance` rattrape l'écart en douceur, après un coup de gaz par exemple, et fait battre les lampes avec la batterie, d'un dixième. Qui
demande moins de mouvement à son système n'a rien de tout cela. `?music=0` coupe la musique, pour les essais.

### L'interface

`src/game/ui` n'a pas de framework : `dom.ts` fait les éléments, `fields.ts` les lignes de réglages, et `style.css` tient toutes les couleurs et les
polices (celles de Revforge). `home.ts` a quatre écrans (accueil, véhicules, cartes, réglages) sur un seul tunnel sans fin, `render/parade.ts` : la voiture
choisie roule, celle qu'on quitte s'en va, la suivante sort de la brume, 150 m derrière, à des allures de route et sur la même voie. L'accélérateur tenu (ou la
flèche du haut), elle bondit, une moto sur sa roue arrière, et la caméra la rattrape. `sim/convoy.ts` tient ce mouvement, pour l'image et pour le son : chaque
voiture qu'on y entend est un vrai véhicule de Revforge, conduit dans son worker (`sim/rolling.ts`). `sim/ride.ts` lève la moto : un pendule à
l'envers, qui quitte le sol quand la poussée l'emporte sur la charge de la roue avant, un pilote qui tient l'angle, une fourche qui encaisse le retour. Chaque
détonation que signale la bibliothèque allume une flamme aux sorties de la voiture (`render/flame.ts`, la même qu'en course), et jette sa lumière sur la route et les murs. Le tunnel (`render/tunnel.ts`) est un seul nuanceur, éclairé
par les phares des voitures et par ses anneaux, sur un enrobé sec ; il se calcule à une échelle réduite quand la carte graphique ne tient pas 60 images par seconde. `settings.ts` est le même panneau à
l'accueil et dans la pause. Quelle touche fait quoi est une donnée, dans `src/game/bindings.ts` : les dispositions, ce que le joueur a changé à chacune, et le volant, à part,
sans rien d'office. `pads.ts` lit les appareils branchés, plusieurs à la fois, chacun nommé par ses numéros de marque et de modèle, et reconnaît le geste qu'on attend : un axe muet
jusqu'au premier signe, une pédale au repos à un bout, une croix. `input.ts` lit tout cela à chaque image, `controls.ts` le change, et les messages nomment la touche ou le bouton que le
joueur a vraiment (`commandKey`). Un volant donne un angle à la voiture, sans l'aide à la direction ni le pied du jeu ; un levier en H, un rapport (`tendLever` de `simulation.ts`), que la
boîte prend dès qu'elle le peut ; et l'embrayage au pied (`clutchFoot`) retire au jeu la pédale qu'il presse d'ordinaire, sauf tant que le joueur ne l'a pas prise après un départ, un retour sur
la piste ou un coup de démarreur. Rien de cela n'a vu de vrai volant : `tests/jeu-volant.test.ts` et `reglages.spec.ts` simulent trois appareils. `routes.ts` dessine les cartes des tracés mêmes que lit la physique. `hud.ts` a trois niveaux (H) : essentiel, complet, aucun ; les
messages passent toujours. Les fiches et les montages d'origine viennent de `garage/stock.json` et `garage/drawn.json`, pour que choisir une voiture n'en
construise jamais une dans la page ; `tests/parc.test.ts` compare les deux à la bibliothèque.

Les ombres d'une carte (`src/maps/scene/cascades.ts`, `sunShadows.ts`, `sunChunks.ts`) : trois boîtes emboîtées autour de l'œil et de la voiture, calées sur
leurs pixels, choisies et fondues dans les nuanceurs de three (remplacés une fois ; une scène à une seule lumière portant ombre n'y change pas). Le décor
fixe y est dessiné par tranches, dans une carte de rechange, quand la boîte doit avancer ; les voitures et ce qu'on renverse, à chaque image, par-dessus une
copie. `MapScene.setShadows` change de niveau (`off`, `low`, `medium`, `high`) sans recompiler ni reconstruire. Les passages de finesse se fondent
(`fade.ts`) : les panneaux d'un arbre se rétractent un à un, le bâti se trame, les rochers rentrent en terre, l'herbe lève.

Trois champs facultatifs d'une carte : `water`, la hauteur sous laquelle une voiture est à l'eau (le jeu la repose), `ceiling`, la voûte au-dessus d'un
point (les caméras restent dessous), et `tunnel`, la voûte qui résonne et de combien un point est dedans. Le sol est une seule hauteur : sous un pont c'est le tablier, dans un tunnel la chaussée ; le décor dessine le reste
(`src/maps/corniche`). La mer (`src/maps/scene/sea.ts`) est un plan jusqu'à l'horizon ; ce qui va plus loin que le plan du jeu passe par
`src/maps/scene/deep.ts`, qui resserre sa profondeur devant celle du ciel.

L'herbe (`src/maps/scene/grass.ts`, `grassAtlas.ts`, `groundTint.ts`) n'a pas de front. Le sol est déjà de l'herbe, de loin comme de près : ses
touffes (taches claires, creux sombres, flanc au soleil) et sa lumière à contre-jour sont dans sa matière (`groundMaterial.ts`), qui se peint aussi
vue de haut, sans lumière, dans une image qui se déroule sous l'œil. Ce qui pousse y lit la couleur du point d'où il sort, sa part d'herbe et sa
hauteur ; l'atlas des touffes ne dit que ce qui varie autour de cette couleur, de moyenne nulle ; la lumière, l'ombre portée (lue par sommet) et
l'ombre cuite sont celles du sol dessous. Une touffe qui naît ne s'en distingue donc pas, et ne prend ses propres tons (fougère, bruyère, épis,
pétales) qu'en approchant.
Les touffes d'une carte (`pick`) viennent en trois semis emboîtés, de portée doublée et de plus en plus rares ; chacune a sa distance de naissance,
stable, et lève sur la moitié de cette distance, qui ne dépend que de l'œil, pas du regard. Une case est une ligne de texture : un seul appel de
dessin pour toutes celles en vue. Elles se sèment en avance, étalées d'une image à l'autre ; ce qui est en vue et à portée se sème dans l'image même
(un saut de caméra ne montre rien en train de pousser). Par-dessus, un tapis ras (`lawn`), calculé par la carte graphique seule là où la matière du
sol est de l'herbe. Une carte n'a rien à faire : `BaseScene` donne à la couche les tuiles du sol et leur matière. Le bas niveau a les mêmes, plus
rares. `scripts/herbe-banc.mjs` mesure ce qui apparaît : par couronne de distance, l'écart entre le sol nu et couvert et ce que change l'avance de
l'œil ; un point du bas-côté qui s'approche ; l'écart d'une image à la suivante, déplacement compensé ; et un film.

Le Lac de Givre (`src/maps/lac`) et la Carrière (`src/maps/carriere`) ajoutent deux champs facultatifs au décor : `MapScene.trail`, ce que des roues
soulèvent et laissent sur un sol (poussière, éclats, trace), et `MapScene.skin`, l'épaisseur dessinée au-dessus du sol de la physique (la poudreuse), où se
posent les traces. Un revêtement glissant est un sol de gravier ou d'herbe à l'adhérence réduite (`grip`), jamais un enrobé : le pneu y crisserait.
`MAP_GROUNDS` dit comment l'appeler. Leurs modules communs sont dans `src/maps/scene` : `extra.ts` (les uniformes qu'une carte donne au sol), `drift.ts`
(poudre et poussière au vent), `cracks.ts` (glace et argile fendues), `snowyTrees.ts` (la neige sur une plantation, et les conifères entiers à
mi-distance), `scrub.ts` (des buissons dont le pied est sous terre, d'une seule finesse) et `lod.ts` (une tuile de terrain ne prend de grandes mailles que
si elles suivent son relief, pour que rien ne flotte sur une arête). Les montagnes du lac (`mountains.ts`) sont un maillage en anneaux dont le relief porte
les arêtes et les couloirs, l'ombre des crêtes étant cuite ; le nuanceur y ajoute les barres et répartit la neige selon la pente et l'exposition. Les
fronts de la carrière (`faces.ts`) sont des blocs calés sur des bancs communs, chacun avec son écart, son biais et son arête cassée, taillés plus ou moins
fin selon la distance de la piste. `tests/cartes-pieds.ts` mesure le pied des plantes contre le sol dessiné, finesse par finesse ;
`tests/cartes-departs.test.ts`, qu'aucun départ ne finit contre un mur.

Le Bac à sable (`src/maps/bac`) est un terrain plat où tout se règle dans `plan.ts` : la ligne droite, les couloirs de sauts, les bandes de sols, le rond, le
circuit. Ses rampes et sa cuvette (`relief.ts`) sont des profils par morceaux ajoutés au sol, une marche s'écrivant par deux nœuds presque à la même
distance ; `build.ts` les dessine aux mêmes nœuds. `objects.ts` pose les objets, dont les quatre genres de la carte (quille, ballon, carton, domino). Une boule
de contact par arête ne suffit pas à un domino : il lui faut une assise de quatre coins, et peu des frottements qui endorment les objets lents
(`PropShape.settle`), sans quoi la chaîne cale.

La Grande Droite (`src/maps/record`) a 6 km d'enrobé sur l'axe x, larges de 22 m et sans pente, et une boucle de demi-tour à chaque bout ; `plan.ts` en
donne toutes les cotes. Chaque sens a sa zone chronométrée, de 4 000 à 4 500 m de son départ, puis 1 500 m pour s'arrêter. Le premier tracé est le tour
entier, aller et retour ; les deux autres, ouverts, n'ont que les deux portes d'une zone : le 500 m lancé. Les deux sens se touchant, `rescue` reçoit le cap
de la voiture pour la reposer dans le sien. Rien de dur n'est à moins de 25 m du bord : bornes, balises et panneaux ne sont que du dessin. La plaine étant
plate, ses hauteurs sont à une maille de 16 m, 170 Ko pour 7 km. L'horizon (`horizon.ts`) est un anneau qui s'écarte du segment de la piste, et non de son
milieu, découpé en secteurs pour n'en dessiner que ce qu'on regarde ; le sol et lui sont plus longs que ce que le ciel laisse voir, d'où `deepen`
(`scene/deep.ts`) sur leurs matières. `tests/cartes-record.test.ts` tient les cotes, le dégagement et le tour au volant.

Les cartes de nuit (`ville`, `port` ; `src/maps/scene/night.ts`) n'ajoutent aucune lumière three : `lamps.ts` cuit une fois, en plan, ce que les réverbères
(et la lune) versent au sol, murs compris, et toutes les matières la lisent à leur place, voitures comprises (`MapScene.adopt`). `mirror.ts` rend dans une
petite cible les seules lueurs et façades, vues de sous la route : `urban.ts` les y lit, nettes dans une flaque, étirées sur un enrobé mouillé. Les façades
(`facades.ts`) sont des prismes dont les fenêtres, et les boutiques derrière leur vitrine, se calculent au point regardé ; le bardage du port aussi
(`port/cladding.ts`). Une ville est un relief lisse où l'on pose des îlots (`kit/blocks.ts`) : la rue est ce qui reste entre eux, les carrefours n'ont rien
à raccorder. Les voitures garées (`parked.ts`) sont celles du jeu, fondues dans un worker sans ce que nul ne voit du dehors, en cinq finesses instanciées ;
la carte n'en connaît que l'encombrement (`kit/parked.ts`), d'où leurs murs et leur pose.

Les murs ne se déforment pas et les voitures non plus. Le tactile est sommaire.
