# Revforge Circuit

[English](README.md)

**Un petit jeu de conduite où rien n'est truqué : chaque force de pneu et chaque son est calculé en direct par [Revforge](https://github.com/Wasabules/revforge), une simulation physique en temps réel d'une voiture et de son moteur.**

**[Jouer dans le navigateur](https://wasabules.github.io/revforge-circuit/)** (avec le son, de préférence au casque et à la manette).

![Six scènes du jeu : la corniche, la ville la nuit, la vue de la suspension, une Formule 1, une moto et la berline à 500 km/h](docs/images/scenes.jpg)

C'est la démo jouable de la bibliothèque Revforge. Il n'y a ni fichier de modèle, ni texture, ni image : les voitures, les routes, les arbres et le ciel sont faits de code. Aucun bruit de moteur ou de pneu n'est enregistré non plus : il vient, échantillon par échantillon, du modèle qui fait avancer la voiture. Seules la musique et les deux polices de l'interface sont des fichiers.

## Ce qu'on peut faire

- **Conduire sept voitures, une moto, un scooter et une Formule 1**, du deux-temps de 50 cm³ et de la citadine 1,4 l à la supercar V12 de 8 900 tr/min. Les dimensions, les débattements, la direction, les sorties d'échappement et la place du conducteur viennent de la bibliothèque, pas du dessin : ce qui bouge à l'écran est ce qui est simulé.
- **Changer de moteur.** Chaque carrosserie prend tous les préréglages de Revforge qui lui vont, 33 véhicules en tout : le coupé va du quatre cylindres à carburateurs au W12, en passant par un six en ligne biturbo et sa version de dragster de 2 000 ch. La masse, les jantes, les pneus, la boîte et les sorties d'échappement viennent avec le moteur.
- **Régler la voiture**, aussi finement que sur le site de Revforge : architecture, cycle (Otto, Atkinson, Miller, deux-temps), combustion, mélange pauvre et préchambre, distribution, alimentation, suralimentation, calculateur, échappement, boîte (CVT et variateur à galets compris), châssis, air du jour. La puissance, le couple et le 0 à 100 sont mesurés à chaque réglage, et la voiture réglée est celle qu'on voit, qu'on entend et qu'on conduit. On en garde plusieurs sous un nom.
- **Amener une voiture du simulateur** : sur le [site de Revforge](https://wasabules.github.io/revforge/), « Conduire dans le jeu 3D » ouvre le jeu avec la voiture qu'on y a montée ; son lien de partage se colle aussi dans « Mes voitures ».
- **Piloter une moto qui tient par son pilote.** Rien ne la garde droite : le pilote contre-braque pour la pencher, se décale dans le virage et pose un pied à l'arrêt. Gaz en grand et le poids en arrière, elle cabre ; le poids en avant et le frein à fond, l'arrière se lève ; mal prise, elle tombe, et le jeu la relève. Le scooter n'a aucun rapport : des galets, une courroie et un embrayage centrifuge, un petit moteur qui se cale sur une note, et un pilote qui pousse des pieds pour reculer.
- **Rouler sur douze cartes**, toutes inventées : un circuit de 3,5 km ; un col de 6 km à douze lacets ; une route côtière de 9,6 km avec un viaduc, une galerie à arcades et un tunnel ; une ville de nuit après la pluie, ses pavés, ses trottoirs et son tunnel ; un port et son gymkhana au crépuscule ; un circuit déneigé sur un lac gelé ; une carrière ; une spéciale de gravier de 4 km à trois sauts ; un aérodrome et sa piste de 2,2 km ; un centre d'essais (anneau relevé, pavés, tôle ondulée, rampes, route à moitié mouillée) ; un bac à sable, avec une ligne droite de 3,4 km, des sauts, sept sols côte à côte et six cents objets à renverser ; une ligne droite de record de 6 km, avec sa zone chronométrée et un demi-tour à chaque bout.
- **Sentir la physique.** Chaque roue a son pneu, son ressort, son amortisseur et son frein. Les bordures, les vibreurs, les ornières, la glace et les parties mouillées sont dans le sol que lisent les pneus, et le maillage dessiné échantillonne ce même sol.
- **Regarder dessous.** Suivre une roue, carrosserie transparente, pour voir travailler la suspension, ou afficher la force, la charge et le glissement de chaque pneu.
- **Écouter.** Un worklet audio par voiture qu'on entend, placé à la caméra, avec l'effet Doppler, l'habitacle et les détonations qui allument les flammes.
- **Courir** contre sept voitures au plus, contre la montre, ou se promener.
- **Régler l'image** : anticrénelage (FXAA, SMAA, MSAA, TAA), échelle de rendu, ombres, décor et cadence.

Le jeu existe en anglais et en français.

## Essayer

[Jouer en ligne](https://wasabules.github.io/revforge-circuit/) (le [showroom](https://wasabules.github.io/revforge-circuit/showroom.html) est à côté), ou le lancer chez soi. Il faut Node 22.12 ou plus, et un navigateur avec WebGL 2 et `AudioWorklet`.

```bash
npm ci
npm run build
npm run preview        # puis ouvrir http://127.0.0.1:4195/jeu.html
```

`npm run dev` sert les sources sans construire. Le showroom est à la racine, `plateau.html` montre huit voitures, et `cartes.html` est le visualiseur de cartes (serveur de développement seulement).

Sur un portable à deux cartes graphiques, les navigateurs prennent souvent la plus lente ; le volet **Image** nomme celle qui sert.

## Commandes

| Touche (selon sa place : WASD en QWERTY est ZQSD en AZERTY) | Action |
| --- | --- |
| Flèches, ou W A S D | Accélérer, freiner (puis reculer), tourner |
| Espace | Frein à main |
| E, Q | Rapport supérieur, inférieur |
| 1 à 8, 9, 0 | Droit au rapport, comme un levier en H ; marche arrière ; point mort |
| Tab | Embrayage, en boîte manuelle |
| Maj, Z (W en AZERTY) | À moto : le poids en arrière, en avant |
| G, M | Automatique ou manuelle, mode de boîte |
| C, V | Caméra suivante, précédente |
| F, B | Forces des pneus, carrosserie transparente |
| H | Affichage : essentiel, complet, aucun |
| T, L, N | Ralenti, phares, couper le son |
| R, Retour arrière | Retour sur la piste, recommencer |
| Y | Pilote automatique |
| Frein et accélérateur ensemble, à l'arrêt | Launch control, sur les voitures qui l'ont : lâcher le frein pour partir |
| Échap ou P | Pause et réglages |

Une manette marche aussi (gâchettes progressives, stick gauche, tiré ou poussé pour le poids à moto), et il y a un mode tactile sommaire.

Tout se change dans **Réglages, Commandes**, à l'accueil comme dans la pause : une disposition toute faite (Revforge, Forza Horizon, BeamNG.drive, Gran Turismo 7), puis chaque touche et chaque bouton un à un, deux par commande. Seul Échap reste à la pause.

**Un volant, un pédalier et un levier en H** se règlent au même endroit, dans l'onglet Volant : « Régler mon volant » et « Régler mon levier » demandent chaque geste, un à un. Ce peuvent être plusieurs appareils USB, qui servent ensemble ; ce qu'ils n'ont pas reste au clavier. Le volant de la voiture prend le même angle que le vôtre, sans aide, ou répartit toute sa course sur la vôtre. Le levier va droit au rapport, et une pédale d'embrayage peut faire caler le moteur : **Conduite, Embrayage, À la pédale**, boîte manuelle. Il n'y a pas de retour de force : les navigateurs n'ont pas de fonction pour celui des volants. Tout cela n'a été essayé qu'avec des appareils simulés : si le vôtre se comporte mal, [dites-le](https://github.com/Wasabules/revforge-circuit/issues), avec son nom et le navigateur.

## Comment ça marche

- Le jeu garde la caisse (un solide, à 240 Hz) ; Revforge, tout ce qui tourne ou touche la route (`RevforgeVehicle.step`). Le sol sous chaque roue est une fonction analytique de la carte.
- La physique tourne dans un worker, le son dans des worklets audio qu'il nourrit directement, et la page interpole pour l'image.
- Voitures, décors et matières sont construits par le code, dans `src/cars` et `src/maps`.

[`docs/technique.md`](docs/technique.md) décrit le code, le budget de triangles, le contrat des cartes et ce qui est simplifié.

## Limites connues

- Les murs et les voitures ne se déforment pas. Les adversaires sont prudents.
- À moto, un trottoir ou une bordure prise penché peut faire tomber. Les valeurs de la moto et de la monoplace viennent d'ordres de grandeur, pas d'une machine mesurée.
- Seuls les tunnels résonnent : les façades, les parois rocheuses et le hangar du port ne renvoient rien.
- La première ouverture d'une carte prend 3 à 10 secondes, et le tactile est sommaire.
- L'adhérence sur neige et glace suit des mesures publiées quand il y en a, et se suppose ailleurs ; les adversaires y sont lents.
- Le bruit du gravier tient lieu de celui de la neige : la bibliothèque n'a pas encore de neige.
- La cadence dépend de la carte graphique : en 1440p, une Intel UHD 630 a besoin d'une échelle de rendu réduite.

## Contribuer

Voir [CONTRIBUTING.md](CONTRIBUTING.md) (en anglais).

## Licence

[MIT](LICENSE). [three.js](https://threejs.org) (MIT) dessine ; `vendor/revforge` est le paquet Revforge construit, sous sa propre licence MIT. L'interface est composée en [Big Shoulders Display](https://fontsource.org/fonts/big-shoulders-display) et [Inter Tight](https://fontsource.org/fonts/inter-tight) (SIL Open Font License). La musique, dans `src/game/music`, n'est pas sous licence MIT : [tous droits réservés](src/game/music/LICENSE). Rien d'autre n'est embarqué.

Les voitures citées après « Inspiré de » appartiennent à leurs constructeurs. Revforge n'est lié à aucun d'eux, ni aux jeux dont une disposition de commandes porte le nom.
