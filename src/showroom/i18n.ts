// Les textes du showroom, en français et en anglais, aux mêmes clés (tests/i18n.test.ts).
export const TEXTS = {
  fr: {
    title: 'Revforge — le garage',
    tagline: 'Neuf véhicules dessinés par le code, posés sur la physique de Revforge',
    'car.city': 'Citadine', 'car.compact': 'Compacte sportive', 'car.coupe': 'Coupé', 'car.supercar': 'Supercar', 'car.van': 'Fourgon', 'car.retro': 'Coupé rétro', 'car.sedan': 'Berline', 'car.motorcycle': 'Moto sportive', 'car.scooter': 'Scooter', 'car.formula': 'Formule 1',
    paint: 'Teinte', view: 'Vue',
    'view.threeQuarter': 'Trois quarts avant', 'view.rear': 'Trois quarts arrière', 'view.side': 'Profil', 'view.top': 'Dessus', 'view.wheel': 'Roue', 'view.frontAxle': 'Train avant', 'view.rearAxle': 'Train arrière', 'view.cabin': 'Conducteur',
    body: 'Carrosserie', 'body.solid': 'Pleine', 'body.ghost': 'Transparente', 'body.exploded': 'Châssis éclaté',
    chassis: 'Liaison au sol', heave: 'Débattement', roll: 'Roulis', pitch: 'Tangage', steer: 'Direction', brake: 'Frein', spin: 'Roues', reverse: 'Marche arrière', lights: 'Feux', turntable: 'Plateau tournant',
    bench: 'Banc à vérins', 'bench.on': 'Mettre sur le banc', 'bench.off': 'Descendre du banc', amplitude: 'Amplitude', frequency: 'Fréquence',
    'bench.heave': 'Pompage', 'bench.roll': 'Roulis', 'bench.pitch': 'Tangage', 'bench.warp': 'Torsion', 'bench.bumps': 'Bosses', 'bench.random': 'Route',
    'bench.note': 'La brique véhicule de Revforge tient les roues, les pneus et la suspension ; le banc tient la caisse.',
    load: 'Charge', travel: 'Débattement', 'wheel.0': 'AV G', 'wheel.1': 'AV D', 'wheel.2': 'AR G', 'wheel.3': 'AR D',
    detail: 'Niveau de détail', triangles: 'triangles', calls: 'appels de dessin', loading: 'Construction de la voiture…', language: 'English', source: 'Code source', 'source.title': 'Revforge, le simulateur de cette page, sur GitHub',
    'spec.suspension': 'Trains', 'spec.size': 'Dimensions', 'spec.mass': 'Masse', 'spec.engine': 'Moteur', cylinders: 'cylindres',
    'susp.macpherson': 'MacPherson', 'susp.doubleWishbone': 'double triangle', 'susp.twistBeam': 'traverse de torsion', 'susp.multiLink': 'multibras', 'susp.rigidAxle': 'essieu rigide', 'susp.fork': 'fourche inversée', 'susp.swingArm': 'bras oscillant',
    'drive.front': 'traction', 'drive.rear': 'propulsion', 'drive.all': 'quatre roues motrices',
  },
  en: {
    title: 'Revforge — the garage',
    tagline: 'Nine vehicles drawn by code, sitting on Revforge physics',
    'car.city': 'City car', 'car.compact': 'Hot hatch', 'car.coupe': 'Coupe', 'car.supercar': 'Supercar', 'car.van': 'Van', 'car.retro': 'Retro coupe', 'car.sedan': 'Sedan', 'car.motorcycle': 'Sport bike', 'car.scooter': 'Scooter', 'car.formula': 'Formula 1',
    paint: 'Paint', view: 'View',
    'view.threeQuarter': 'Front three-quarter', 'view.rear': 'Rear three-quarter', 'view.side': 'Side', 'view.top': 'Top', 'view.wheel': 'Wheel', 'view.frontAxle': 'Front axle', 'view.rearAxle': 'Rear axle', 'view.cabin': 'Driver',
    body: 'Bodywork', 'body.solid': 'Solid', 'body.ghost': 'See-through', 'body.exploded': 'Exploded chassis',
    chassis: 'Running gear', heave: 'Travel', roll: 'Roll', pitch: 'Pitch', steer: 'Steering', brake: 'Brake', spin: 'Wheels', reverse: 'Reverse', lights: 'Lights', turntable: 'Turntable',
    bench: 'Four-post rig', 'bench.on': 'Put on the rig', 'bench.off': 'Take off the rig', amplitude: 'Amplitude', frequency: 'Frequency',
    'bench.heave': 'Heave', 'bench.roll': 'Roll', 'bench.pitch': 'Pitch', 'bench.warp': 'Warp', 'bench.bumps': 'Bumps', 'bench.random': 'Road',
    'bench.note': 'The Revforge vehicle module runs the wheels, tyres and suspension; the rig holds the body.',
    load: 'Load', travel: 'Travel', 'wheel.0': 'FL', 'wheel.1': 'FR', 'wheel.2': 'RL', 'wheel.3': 'RR',
    detail: 'Level of detail', triangles: 'triangles', calls: 'draw calls', loading: 'Building the car…', language: 'Français', source: 'Source code', 'source.title': 'Revforge, the simulator behind this page, on GitHub',
    'spec.suspension': 'Axles', 'spec.size': 'Size', 'spec.mass': 'Mass', 'spec.engine': 'Engine', cylinders: 'cylinders',
    'susp.macpherson': 'MacPherson', 'susp.doubleWishbone': 'double wishbone', 'susp.twistBeam': 'twist beam', 'susp.multiLink': 'multi-link', 'susp.rigidAxle': 'live axle', 'susp.fork': 'inverted fork', 'susp.swingArm': 'swing arm',
    'drive.front': 'front-wheel drive', 'drive.rear': 'rear-wheel drive', 'drive.all': 'all-wheel drive',
  },
} as const;

export type Lang = keyof typeof TEXTS;
export type TextKey = keyof (typeof TEXTS)['fr'];

let lang: Lang = 'fr';
export function initialLang(): Lang {
  try {
    const kept = localStorage.getItem('revforge-circuit.lang');
    if (kept === 'fr' || kept === 'en') return kept;
  } catch {
    // Une fenêtre privée peut refuser le stockage : la langue du navigateur suffit.
  }
  return navigator.language.startsWith('fr') ? 'fr' : 'en';
}
export function setLang(l: Lang): void {
  lang = l;
  document.documentElement.lang = l;
  try {
    localStorage.setItem('revforge-circuit.lang', l);
  } catch {
    // Sans stockage, le choix vaut pour cette visite.
  }
}
export const currentLang = (): Lang => lang;
export const t = (k: TextKey): string => TEXTS[lang][k];
