// Les textes du jeu : anglais par défaut, français au choix, aux mêmes clés (tests/jeu-textes.test.ts). Même stockage que le showroom.
import { TUNING_TEXTS } from './tuningTexts.ts';

export const TEXTS = {
  en: {
    title: 'Revforge', tagline: 'Every sound and every tyre force on this page is computed, live.',
    'map.circuit': 'Circuit', 'map.col': 'Mountain pass', 'map.aerodrome': 'Airfield', 'map.essais': 'Proving ground', 'map.foret': 'Forest stage', 'map.ville': 'City', 'map.port': 'Harbour', 'map.lac': 'Frozen lake', 'map.corniche': 'Coast road', 'map.carriere': 'Quarry', 'map.bac': 'Sandbox', 'map.secours': 'Spare ring',
    'car.city': 'City car', 'car.compact': 'Hot hatch', 'car.coupe': 'Coupe', 'car.supercar': 'Supercar', 'car.van': 'Van', 'car.retro': 'Retro coupe', 'car.motorcycle': 'Sport bike', 'car.scooter': 'Scooter', 'car.formula': 'Formula 1',
    engine: 'Engine', 'engine.city_14': '1.4 four', 'engine.three_cyl_turbo': '1.2 turbo triple', 'engine.hot_hatch_na': '2.0 four, 7300 rpm', 'engine.four_cyl_sport': '2.0 sports four', 'engine.hot_hatch_turbo': '2.0 turbo four', 'engine.five_cyl_turbo': '2.5 turbo five', 'engine.boxer_four_turbo': '2.5 turbo flat-four', 'engine.vr6_golf': '2.8 VR6', 'engine.v8_cross_plane': '5.0 cross-plane V8', 'engine.inline_six': '3.2 straight six, 8000 rpm', 'engine.iron_six_biturbo': '3.0 twin-turbo straight six', 'engine.iron_six_warhorse': '3.1 turbo straight six, 2,000 hp', 'engine.v6_gt': '3.0 V6', 'engine.v8_supercharged': '6.2 supercharged V8', 'engine.carb_twin_cam': '2.0 twin-cam four, carburettors', 'engine.twin_rotor_13': '1.3 twin-rotor, 9000 rpm', 'engine.w12_continental': '6.0 twin-turbo W12', 'engine.v16_cadillac': '7.4 V16', 'engine.v12': '6.5 V12, 8900 rpm', 'engine.flat_six': '3.8 flat-six', 'engine.v10_open': '5.2 V10, straight pipes', 'engine.w16_hypercar': '8.0 quad-turbo W16', 'engine.diesel_four': '2.0 turbo-diesel', 'engine.retro_coupe': '2.5 straight six', 'engine.two_stroke_triple': '841 cc two-stroke triple', 'engine.bike_four': '1000 cc four, 14,000 rpm', 'engine.bike_crossplane': '1000 cc cross-plane four', 'engine.bike_supercharged': '1000 cc supercharged four', 'engine.scooter_50': '50 cc two-stroke, roller variator', 'engine.formula_v6': '1.6 turbo V6, 15,000 rpm', 'engine.formula_v10': '3.0 V10, 19,000 rpm',
    'drive.front': 'front-wheel drive', 'drive.rear': 'rear-wheel drive', 'drive.all': 'all-wheel drive',
    'ground.asphalt': 'asphalt', 'ground.rumbleStrip': 'rumble strips', 'ground.kerb': 'kerbs', 'ground.grass': 'grass', 'ground.gravel': 'gravel', 'ground.gravelTrap': 'gravel trap', 'ground.smoothFloor': 'smooth floor',
    maps: 'Map', cars: 'Car', setup: 'Setup', drive: 'Drive', length: 'Length', climb: 'Climb', surfaces: 'Surfaces', open: 'open road', loop: 'loop', free: 'free area', mass: 'Mass', power: 'Power', zero: '0–100 km/h',
    loadingMap: 'Preparing the map…', loadingCar: 'Building the car…', loadingPhysics: 'Starting the physics…', ready: 'Ready', loadError: 'Could not load', building: 'building…',
    paint: 'Paint', opponents: 'Other cars', tyres: 'Tyres', gearbox: 'Gearbox', 'gearbox.auto': 'Automatic', 'gearbox.manual': 'Manual', mode: 'Shift mode', 'mode.normal': 'Normal', 'mode.eco': 'Eco', 'mode.sport': 'Sport', 'mode.track': 'Track', 'mode.paddles': 'Paddles',
    'tyre.body': 'As fitted', 'tyre.touring': 'Touring', 'tyre.summer': 'Summer', 'tyre.sport': 'Sport', 'tyre.semislick': 'Semi-slick', 'tyre.drag': 'Drag', 'tyre.auto': 'For the map', 'tyre.rally': 'Gravel', 'tyre.winter': 'Winter', 'tyre.studded': 'Studded',
    handling: 'Handling', 'handling.arcade': 'Arcade', 'handling.sport': 'Sport', 'handling.real': 'Simulation', 'handling.note': 'Arcade and Sport add grip and downforce to what Revforge computes. Simulation adds nothing. Slides on demand: while steering, pull the handbrake, or shift down and floor it.',
    aids: 'Aids', 'aid.abs': 'ABS', 'aid.traction': 'Traction control', 'aid.stability': 'Stability control', 'aid.steer': 'Steering assist', 'aid.slide': 'Slides on demand', 'aid.reverse': 'Brake held: reverse',
    pops: 'Overrun pops', 'pops.preset': 'As set', 'pops.off': 'Off', 'pops.light': 'Light', 'pops.strong': 'Strong',
    'quality.low': 'Low', 'quality.medium': 'Medium', 'quality.high': 'High', volume: 'Volume', audio: 'Sound', 'mix.main': 'Overall', 'mix.exhaust': 'Exhaust and pops', 'mix.intake': 'Intake', 'mix.turbo': 'Turbo and blow-off', 'mix.engine': 'Engine block', 'mix.transmission': 'Gearbox', 'mix.tyres': 'Tyres and road', 'mix.wind': 'Wind', 'mix.others': 'Other cars', 'mix.reset': 'Reset to 100 %', 'mix.note': '100 % is the level Revforge computes.', rumble: 'Rumble', language: 'Français', source: 'Source code', 'source.title': 'Revforge, the simulator behind this game, on GitHub', on: 'On', off: 'Off',
    image: 'Graphics', 'image.preset': 'Preset', 'image.preset.low': 'Low', 'image.preset.medium': 'Medium', 'image.preset.high': 'High', 'image.preset.ultra': 'Ultra',
    'image.aa': 'Antialiasing', 'image.aa.fxaa': 'FXAA', 'image.aa.smaa': 'SMAA', 'image.aa.msaa2': 'MSAA ×2', 'image.aa.msaa4': 'MSAA ×4', 'image.aa.msaa8': 'MSAA ×8', 'image.aa.taa': 'TAA', 'image.aa.taau': 'TAA, rebuilt at screen size',
    'image.scale': 'Render scale', 'image.dynamic': 'Lower the scale to keep the frame rate', 'image.sharpness': 'Sharpening', 'image.shadows': 'Shadows', 'image.scenery': 'Scenery', 'image.sceneryLater': 'Scenery (next start)',
    'image.car': 'Your car', 'image.car.light': 'Light', 'image.car.fine': 'Full detail', 'image.anisotropy': 'Anisotropic filtering', 'image.fps': 'Frame rate limit', 'image.fps.free': 'Screen', 'image.counter': 'Frame counter', 'image.perSecond': 'fps',
    paused: 'Paused', resume: 'Resume', restart: 'Restart', changeCar: 'Change car or map', startFrom: 'Start from', settings: 'Settings', controls: 'Controls',
    'sound.start': 'Press a key for sound', 'sound.starting': 'Starting the sound…', 'sound.failed': 'No sound: the browser did not open an audio output. Check it, then click here to try again.',
    'hud.kmh': 'km/h', 'hud.rpm': 'rpm', 'hud.lap': 'Lap', 'hud.best': 'Best', 'hud.last': 'Last', 'hud.out': 'Out lap', 'hud.finish': 'Finish', 'hud.wrong': 'Wrong way', 'hud.slow': 'Slow motion ×¼', 'hud.reset': 'Put back on track', 'hud.roof': 'Press R to put the car back', 'hud.behind': 'The physics is running slower than real time', 'hud.gate': 'Sector', 'hud.stalled': 'Engine stopped: press I', 'hud.auto': 'Autopilot on', 'hud.manual': 'You drive', 'hud.start': 'Cross the line to start the clock', 'hud.launch': 'Launch control: hold the brake and the throttle, then let go of the brake', 'hud.launchHeld': 'Launch control: let go of the brake', 'hud.rider': 'Your weight: Shift, back, to lift the front wheel; {key}, forward, to lift the rear one under braking', 'hud.riderPad': 'Your weight: left stick towards you to lift the front wheel, away to lift the rear one under braking', 'hud.fallen': 'You are off. You get back on when everything stops', 'hud.scooter': 'No gears and no reverse: at a standstill, hold the brake to push it backwards', 'hud.lift': 'LIFT',
    'cam.chase': 'Chase', 'cam.hood': 'Bonnet', 'cam.bars': 'Handlebars', 'cam.airbox': 'Above the driver', 'cam.cabin': 'Driver', 'cam.rider': 'Rider', 'cam.trackside': 'Trackside', 'cam.drone': 'Drone', 'cam.suspension': 'Suspension',
    'wheel.0': 'front left', 'wheel.1': 'front right', 'wheel.2': 'rear left', 'wheel.3': 'rear right', 'wheel.front': 'front', 'wheel.rear': 'rear',
    'ov.title': 'Tyres', 'ov.load': 'load', 'ov.travel': 'travel', 'ov.slip': 'slip', 'ov.gg': 'g', 'ov.brakeNm': 'brake', 'ov.kn': 'kN', 'ov.mm': 'mm',
    'perf.frame': 'frame', 'perf.step': 'physics step', 'perf.sound': 'sound', 'perf.ms': 'ms',
    'key.throttle': 'Throttle', 'key.brake': 'Brake, then reverse', 'key.steer': 'Steer', 'key.handbrake': 'Handbrake; on a bike, rear brake', 'key.weight': 'On a bike: weight back, forward', 'key.shift': 'Shift down, up', 'key.reverse': 'Reverse, even on the move', 'key.gearbox': 'Automatic or manual', 'key.mode': 'Shift mode', 'key.camera': 'Camera', 'key.physics': 'Tyre forces', 'key.rescue': 'Back on track', 'key.restart': 'Restart', 'key.slow': 'Slow motion', 'key.lights': 'Headlights', 'key.ghost': 'See-through body', 'key.mute': 'Mute', 'key.pause': 'Pause', 'key.crank': 'Start the engine', 'key.auto': 'Autopilot',
    'pad.note': 'Gamepad: triggers, left stick, right stick to look, LB and RB to shift, A handbrake, B reverse, Y camera, X back on track.', 'touch.note': 'Touch: slide the left thumb to steer, hold the right side to accelerate, the middle to brake.',
    'space': 'Space', 'backspace': 'Backspace',
    ...TUNING_TEXTS.en,
  },
  fr: {
    title: 'Revforge', tagline: 'Chaque son et chaque force de pneu de cette page est calculé, en direct.',
    'map.circuit': 'Circuit', 'map.col': 'Col de montagne', 'map.aerodrome': 'Aérodrome', 'map.essais': 'Terrain d’essais', 'map.foret': 'Spéciale en forêt', 'map.ville': 'Ville', 'map.port': 'Port', 'map.lac': 'Lac gelé', 'map.corniche': 'Route de corniche', 'map.carriere': 'Carrière', 'map.bac': 'Bac à sable', 'map.secours': 'Anneau de secours',
    'car.city': 'Citadine', 'car.compact': 'Compacte sportive', 'car.coupe': 'Coupé', 'car.supercar': 'Supercar', 'car.van': 'Fourgon', 'car.retro': 'Coupé rétro', 'car.motorcycle': 'Moto sportive', 'car.scooter': 'Scooter', 'car.formula': 'Formule 1',
    engine: 'Moteur', 'engine.city_14': 'quatre cylindres 1,4', 'engine.three_cyl_turbo': 'trois cylindres 1,2 turbo', 'engine.hot_hatch_na': 'quatre cylindres 2,0, 7300 tr/min', 'engine.four_cyl_sport': 'quatre cylindres 2,0 sportif', 'engine.hot_hatch_turbo': 'quatre cylindres 2,0 turbo', 'engine.five_cyl_turbo': 'cinq cylindres 2,5 turbo', 'engine.boxer_four_turbo': 'quatre à plat 2,5 turbo', 'engine.vr6_golf': 'VR6 2,8', 'engine.v8_cross_plane': 'V8 5,0 à vilebrequin en croix', 'engine.inline_six': 'six en ligne 3,2, 8000 tr/min', 'engine.iron_six_biturbo': 'six en ligne 3,0 biturbo', 'engine.iron_six_warhorse': 'six en ligne 3,1 turbo, 2 000 ch', 'engine.v6_gt': 'V6 3,0', 'engine.v8_supercharged': 'V8 6,2 à compresseur', 'engine.carb_twin_cam': 'quatre cylindres 2,0 à carburateurs', 'engine.twin_rotor_13': 'birotor 1,3, 9000 tr/min', 'engine.w12_continental': 'W12 6,0 biturbo', 'engine.v16_cadillac': 'V16 7,4', 'engine.v12': 'V12 6,5, 8900 tr/min', 'engine.flat_six': 'six à plat 3,8', 'engine.v10_open': 'V10 5,2, échappement libre', 'engine.w16_hypercar': 'W16 8,0 à quatre turbos', 'engine.diesel_four': 'turbodiesel 2,0', 'engine.retro_coupe': 'six en ligne 2,5', 'engine.two_stroke_triple': 'trois cylindres deux-temps 841 cm³', 'engine.bike_four': 'quatre cylindres 1000 cm³, 14 000 tr/min', 'engine.bike_crossplane': 'quatre cylindres 1000 cm³ à vilebrequin croisé', 'engine.bike_supercharged': 'quatre cylindres 1000 cm³ à compresseur', 'engine.scooter_50': 'deux-temps 50 cm³ à variateur', 'engine.formula_v6': 'V6 1.6 turbo, 15 000 tr/min', 'engine.formula_v10': 'V10 3.0, 19 000 tr/min',
    'drive.front': 'traction', 'drive.rear': 'propulsion', 'drive.all': 'quatre roues motrices',
    'ground.asphalt': 'enrobé', 'ground.rumbleStrip': 'bandes rugueuses', 'ground.kerb': 'vibreurs', 'ground.grass': 'herbe', 'ground.gravel': 'gravier', 'ground.gravelTrap': 'bac à graviers', 'ground.smoothFloor': 'sol lisse',
    maps: 'Carte', cars: 'Voiture', setup: 'Réglages', drive: 'Rouler', length: 'Longueur', climb: 'Dénivelé', surfaces: 'Revêtements', open: 'route ouverte', loop: 'boucle', free: 'plateau libre', mass: 'Masse', power: 'Puissance', zero: '0 à 100 km/h',
    loadingMap: 'Préparation de la carte…', loadingCar: 'Construction de la voiture…', loadingPhysics: 'Mise en route de la physique…', ready: 'Prêt', loadError: 'Chargement impossible', building: 'construction…',
    paint: 'Teinte', opponents: 'Autres voitures', tyres: 'Pneus', gearbox: 'Boîte', 'gearbox.auto': 'Automatique', 'gearbox.manual': 'Manuelle', mode: 'Mode de boîte', 'mode.normal': 'Normal', 'mode.eco': 'Éco', 'mode.sport': 'Sport', 'mode.track': 'Piste', 'mode.paddles': 'Palettes',
    'tyre.body': 'D’origine', 'tyre.touring': 'Tourisme', 'tyre.summer': 'Été', 'tyre.sport': 'Sport', 'tyre.semislick': 'Semi-slicks', 'tyre.drag': 'Dragster', 'tyre.auto': 'Selon la carte', 'tyre.rally': 'Terre', 'tyre.winter': 'Neige', 'tyre.studded': 'Cloutés',
    handling: 'Conduite', 'handling.arcade': 'Arcade', 'handling.sport': 'Sport', 'handling.real': 'Simulation', 'handling.note': 'Arcade et Sport ajoutent de l’adhérence et de l’appui à ce que calcule Revforge. Simulation n’ajoute rien. Glisse à la demande : en braquant, tirez le frein à main, ou tombez un rapport et mettez tous les gaz.',
    aids: 'Aides', 'aid.abs': 'ABS', 'aid.traction': 'Antipatinage', 'aid.stability': 'ESP', 'aid.steer': 'Aide à la direction', 'aid.slide': 'Glisse à la demande', 'aid.reverse': 'Frein tenu : marche arrière',
    pops: 'Détonations au lever de pied', 'pops.preset': 'D’origine', 'pops.off': 'Sans', 'pops.light': 'Légères', 'pops.strong': 'Franches',
    'quality.low': 'Basse', 'quality.medium': 'Moyenne', 'quality.high': 'Haute', volume: 'Volume', audio: 'Son', 'mix.main': 'Général', 'mix.exhaust': 'Échappement et détonations', 'mix.intake': 'Admission', 'mix.turbo': 'Turbo et décharge', 'mix.engine': 'Bloc moteur', 'mix.transmission': 'Boîte de vitesses', 'mix.tyres': 'Pneus et route', 'mix.wind': 'Vent', 'mix.others': 'Autres voitures', 'mix.reset': 'Tout remettre à 100 %', 'mix.note': '100 % est le niveau que calcule Revforge.', rumble: 'Vibration', language: 'English', source: 'Code source', 'source.title': 'Revforge, le simulateur de ce jeu, sur GitHub', on: 'Oui', off: 'Non',
    image: 'Image', 'image.preset': 'Préréglage', 'image.preset.low': 'Bas', 'image.preset.medium': 'Moyen', 'image.preset.high': 'Haut', 'image.preset.ultra': 'Ultra',
    'image.aa': 'Anticrénelage', 'image.aa.fxaa': 'FXAA', 'image.aa.smaa': 'SMAA', 'image.aa.msaa2': 'MSAA ×2', 'image.aa.msaa4': 'MSAA ×4', 'image.aa.msaa8': 'MSAA ×8', 'image.aa.taa': 'TAA', 'image.aa.taau': 'TAA reconstruit à la taille de l’écran',
    'image.scale': 'Échelle de rendu', 'image.dynamic': 'Baisser l’échelle pour tenir la cadence', 'image.sharpness': 'Netteté', 'image.shadows': 'Ombres', 'image.scenery': 'Décor', 'image.sceneryLater': 'Décor (au prochain départ)',
    'image.car': 'Votre voiture', 'image.car.light': 'Allégée', 'image.car.fine': 'Tous les détails', 'image.anisotropy': 'Filtrage anisotrope', 'image.fps': 'Limite de cadence', 'image.fps.free': 'Écran', 'image.counter': 'Compteur d’images', 'image.perSecond': 'i/s',
    paused: 'Pause', resume: 'Reprendre', restart: 'Recommencer', changeCar: 'Changer de voiture ou de carte', startFrom: 'Partir de', settings: 'Réglages', controls: 'Commandes',
    'sound.start': 'Une touche pour le son', 'sound.starting': 'Le son démarre…', 'sound.failed': 'Pas de son : le navigateur n’a pas ouvert de sortie audio. Vérifiez-la, puis cliquez ici pour réessayer.',
    'hud.kmh': 'km/h', 'hud.rpm': 'tr/min', 'hud.lap': 'Tour', 'hud.best': 'Meilleur', 'hud.last': 'Dernier', 'hud.out': 'Tour de lancement', 'hud.finish': 'Arrivée', 'hud.wrong': 'Sens interdit', 'hud.slow': 'Ralenti ×¼', 'hud.reset': 'Remise sur la piste', 'hud.roof': 'R pour reposer la voiture', 'hud.behind': 'La physique va moins vite que le temps réel', 'hud.gate': 'Secteur', 'hud.stalled': 'Moteur calé : touche I', 'hud.auto': 'Pilote automatique', 'hud.manual': 'À vous', 'hud.start': 'Le chrono part à la ligne', 'hud.launch': 'Launch control : tenez le frein et l’accélérateur, puis lâchez le frein', 'hud.launchHeld': 'Launch control : lâchez le frein', 'hud.rider': 'Votre poids : Maj, en arrière, pour lever la roue avant ; {key}, en avant, pour lever la roue arrière au freinage', 'hud.riderPad': 'Votre poids : le stick gauche vers vous pour lever la roue avant, vers l’avant pour lever la roue arrière au freinage', 'hud.fallen': 'Vous êtes à terre. Vous remontez dès que tout s’arrête', 'hud.scooter': 'Ni rapports ni marche arrière : à l’arrêt, tenez le frein pour reculer en poussant', 'hud.lift': 'LEVÉE',
    'cam.chase': 'Poursuite', 'cam.hood': 'Capot', 'cam.bars': 'Guidon', 'cam.airbox': 'Au-dessus du pilote', 'cam.cabin': 'Conducteur', 'cam.rider': 'Pilote', 'cam.trackside': 'Bord de piste', 'cam.drone': 'Drone', 'cam.suspension': 'Suspension',
    'wheel.0': 'avant gauche', 'wheel.1': 'avant droite', 'wheel.2': 'arrière gauche', 'wheel.3': 'arrière droite', 'wheel.front': 'avant', 'wheel.rear': 'arrière',
    'ov.title': 'Pneus', 'ov.load': 'charge', 'ov.travel': 'débattement', 'ov.slip': 'glissement', 'ov.gg': 'g', 'ov.brakeNm': 'frein', 'ov.kn': 'kN', 'ov.mm': 'mm',
    'perf.frame': 'image', 'perf.step': 'pas de physique', 'perf.sound': 'son', 'perf.ms': 'ms',
    'key.throttle': 'Accélérer', 'key.brake': 'Freiner, puis reculer', 'key.steer': 'Tourner', 'key.handbrake': 'Frein à main ; à moto, frein arrière', 'key.weight': 'À moto : le poids en arrière, en avant', 'key.shift': 'Rapport inférieur, supérieur', 'key.reverse': 'Marche arrière, même en roulant', 'key.gearbox': 'Automatique ou manuelle', 'key.mode': 'Mode de boîte', 'key.camera': 'Caméra', 'key.physics': 'Forces des pneus', 'key.rescue': 'Retour sur la piste', 'key.restart': 'Recommencer', 'key.slow': 'Ralenti', 'key.lights': 'Phares', 'key.ghost': 'Carrosserie transparente', 'key.mute': 'Couper le son', 'key.pause': 'Pause', 'key.crank': 'Démarrer le moteur', 'key.auto': 'Pilote automatique',
    'pad.note': 'Manette : gâchettes, stick gauche, stick droit pour regarder, LB et RB pour les rapports, A frein à main, B marche arrière, Y caméra, X retour sur la piste.', 'touch.note': 'Tactile : le pouce gauche glisse pour tourner, la droite accélère, le milieu freine.',
    'space': 'Espace', 'backspace': 'Retour arrière',
    ...TUNING_TEXTS.fr,
  },
} as const;

export type Lang = keyof typeof TEXTS;
export type TextKey = keyof (typeof TEXTS)['en'];

let lang: Lang = 'en';
const listeners: (() => void)[] = [];

export function initialLang(): Lang {
  const asked = new URLSearchParams(location.search).get('lang');
  if (asked === 'fr' || asked === 'en') return asked;
  try {
    const kept = localStorage.getItem('revforge-circuit.lang');
    if (kept === 'fr' || kept === 'en') return kept;
  } catch {
    // Sans stockage, l'anglais.
  }
  return 'en';
}
export function setLang(l: Lang): void {
  lang = l;
  document.documentElement.lang = l;
  try {
    localStorage.setItem('revforge-circuit.lang', l);
  } catch {
    // Le choix vaut pour cette visite.
  }
  for (const f of listeners) f();
}
export const currentLang = (): Lang => lang;
export const t = (key: TextKey): string => TEXTS[lang][key];
export const onLang = (f: () => void): void => {
  listeners.push(f);
};
export const fixed = (v: number, digits: number): string => v.toLocaleString(lang, { minimumFractionDigits: digits, maximumFractionDigits: digits });

/** Un temps au millième : 1:23.456. */
export function lapTime(seconds: number, digits = 3): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '–';
  const m = Math.floor(seconds / 60);
  const s = (seconds - 60 * m).toFixed(digits).padStart(digits + 3, '0');
  return `${m}:${s}`;
}
export const signed = (v: number, digits: number): string => `${v < 0 ? '−' : '+'}${Math.abs(v).toFixed(digits)}`;
