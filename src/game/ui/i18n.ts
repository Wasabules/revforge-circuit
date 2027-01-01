// Les textes du jeu : anglais par défaut, français au choix, aux mêmes clés (tests/jeu-textes.test.ts). Même stockage que le showroom.
import { TUNING_TEXTS } from './tuningTexts.ts';

export const TEXTS = {
  en: {
    title: 'Revforge',
    'map.circuit': 'Circuit', 'map.col': 'Mountain pass', 'map.aerodrome': 'Airfield', 'map.essais': 'Proving ground', 'map.foret': 'Forest stage', 'map.ville': 'City', 'map.port': 'Harbour', 'map.lac': 'Frozen lake', 'map.corniche': 'Coast road', 'map.carriere': 'Quarry', 'map.bac': 'Sandbox', 'map.secours': 'Spare ring',
    'engine.city_14': '1.4 four', 'engine.three_cyl_turbo': '1.2 turbo triple', 'engine.hot_hatch_na': '2.0 four, 7300 rpm', 'engine.four_cyl_sport': '2.0 sports four', 'engine.hot_hatch_turbo': '2.0 turbo four', 'engine.five_cyl_turbo': '2.5 turbo five', 'engine.boxer_four_turbo': '2.5 turbo flat-four', 'engine.vr6_golf': '2.8 VR6', 'engine.v8_cross_plane': '5.0 cross-plane V8', 'engine.inline_six': '3.2 straight six, 8000 rpm', 'engine.iron_six_biturbo': '3.0 twin-turbo straight six', 'engine.iron_six_warhorse': '3.1 turbo straight six, 2,000 hp', 'engine.v6_gt': '3.0 V6', 'engine.v8_supercharged': '6.2 supercharged V8', 'engine.carb_twin_cam': '2.0 twin-cam four, carburettors', 'engine.twin_rotor_13': '1.3 twin-rotor, 9000 rpm', 'engine.w12_continental': '6.0 twin-turbo W12', 'engine.v16_cadillac': '7.4 V16', 'engine.v12': '6.5 V12, 8900 rpm', 'engine.flat_six': '3.8 flat-six', 'engine.v10_open': '5.2 V10, straight pipes', 'engine.w16_hypercar': '8.0 quad-turbo W16', 'engine.diesel_four': '2.0 turbo-diesel', 'engine.retro_coupe': '2.5 straight six', 'engine.two_stroke_triple': '841 cc two-stroke triple', 'engine.bike_four': '1000 cc four, 14,000 rpm', 'engine.bike_crossplane': '1000 cc cross-plane four', 'engine.bike_supercharged': '1000 cc supercharged four', 'engine.scooter_50': '50 cc two-stroke, roller variator', 'engine.formula_v6': '1.6 turbo V6, 15,000 rpm', 'engine.formula_v10': '3.0 V10, 19,000 rpm',
    'drive.front': 'Front', 'drive.rear': 'Rear', 'drive.all': 'All four',
    'ground.asphalt': 'asphalt', 'ground.rumbleStrip': 'rumble strips', 'ground.kerb': 'kerbs', 'ground.grass': 'grass', 'ground.gravel': 'gravel', 'ground.gravelTrap': 'gravel trap', 'ground.smoothFloor': 'smooth floor',
    drive: 'Drive', length: 'Length', climb: 'Climb', surfaces: 'Surfaces', open: 'Open road', loop: 'Loop', free: 'Free area', mass: 'Mass', power: 'Power', zero: '0–100 km/h',
    'gate.engine': 'Starting the simulator…', 'gate.car': 'Building the car…', 'gate.look': 'Preparing the scenery…', 'gate.sound': 'Opening the sound and the music…', 'gate.map': 'Preparing the map…', 'gate.warm': 'Warming up the graphics card…', 'gate.start': 'Press to start', 'gate.note': 'Any key, a click or a tap. Best with headphones.',
    loadingMap: 'Preparing the map…', loadingCar: 'Building the car…', loadingPhysics: 'Starting the physics…', ready: 'Ready', loadError: 'Could not load',
    paint: 'Paint', opponents: 'Rivals', tyres: 'Tyres', gearbox: 'Gearbox', 'gearbox.auto': 'Automatic', 'gearbox.manual': 'Manual', mode: 'Shift mode', 'mode.normal': 'Normal', 'mode.eco': 'Eco', 'mode.sport': 'Sport', 'mode.track': 'Track', 'mode.paddles': 'Paddles',
    'tyre.body': 'As fitted', 'tyre.touring': 'Touring', 'tyre.summer': 'Summer', 'tyre.sport': 'Sport', 'tyre.semislick': 'Semi-slick', 'tyre.drag': 'Drag', 'tyre.auto': 'For the map', 'tyre.rally': 'Gravel', 'tyre.winter': 'Winter', 'tyre.studded': 'Studded',
    handling: 'Handling', 'handling.arcade': 'Arcade', 'handling.sport': 'Sport', 'handling.real': 'Simulation',
    'aid.abs': 'ABS', 'aid.traction': 'Traction control', 'aid.stability': 'Stability control', 'aid.steer': 'Steering assist', 'aid.slide': 'Slides on demand', 'aid.reverse': 'Reverse on the brake',
    pops: 'Overrun pops', 'pops.preset': 'As set', 'pops.off': 'Off', 'pops.light': 'Light', 'pops.strong': 'Strong',
    'quality.low': 'Low', 'quality.medium': 'Medium', 'quality.high': 'High', 'mix.main': 'Overall', music: 'Music', 'music.note': 'It follows the screen you are on, then your driving.', 'music.race': 'Music on the road', 'mix.exhaust': 'Exhaust and pops', 'mix.intake': 'Intake', 'mix.turbo': 'Turbo and blow-off', 'mix.engine': 'Engine block', 'mix.transmission': 'Gearbox', 'mix.tyres': 'Tyres and road', 'mix.wind': 'Wind', 'mix.others': 'Other cars', 'mix.reset': 'Reset to 100 %', 'mix.note': '100 % is the level Revforge computes.', rumble: 'Rumble, on a gamepad that has it', language: 'Français', source: 'Source code', 'source.title': 'Revforge, the simulator behind this game, on GitHub', 'source.game.title': 'This game, on GitHub', 'source.game': 'Game code', 'source.simulator': 'Simulator code', 'source.game.short': 'the game', 'source.simulator.short': 'the simulator', colon: ': ', on: 'On', off: 'Off',
    'sound.mode': 'Sound detail', 'sound.mode.auto': 'Automatic', 'sound.mode.full': 'Full', 'sound.mode.balanced': 'Balanced', 'sound.mode.light': 'Light',
    'sound.mode.auto.note': 'Measures what your device can compute, and follows it. Right now: {now}.', 'sound.mode.full.note': 'Your car and the ones close by, computed in full.', 'sound.mode.balanced.note': 'Your car in full, the others in less detail, a shorter echo.', 'sound.mode.light.note': 'For a phone: no treble above 11 kHz, two other cars, a short echo.',
    'image.preset': 'Quality', 'image.preset.low': 'Low', 'image.preset.medium': 'Medium', 'image.preset.high': 'High', 'image.preset.ultra': 'Ultra',
    'image.aa': 'Antialiasing', 'image.aa.fxaa': 'FXAA', 'image.aa.smaa': 'SMAA', 'image.aa.msaa2': 'MSAA ×2', 'image.aa.msaa4': 'MSAA ×4', 'image.aa.msaa8': 'MSAA ×8', 'image.aa.taa': 'TAA', 'image.aa.taau': 'TAA, rebuilt at screen size',
    'image.scale': 'Render scale', 'image.dynamic': 'Hold the frame rate', 'image.sharpness': 'Sharpening', 'image.shadows': 'Shadows', 'image.scenery': 'Scenery',
    'image.car': 'Your car', 'image.car.light': 'Light', 'image.car.fine': 'Full detail', 'image.anisotropy': 'Anisotropic filtering', 'image.fps': 'Frame rate limit', 'image.fps.free': 'Screen', 'image.counter': 'Frame counter', 'image.perSecond': 'fps',
    paused: 'Paused', resume: 'Resume', restart: 'Restart', startFrom: 'Start from point', controls: 'Controls',
    'sound.start': 'Press a key for sound', 'sound.mute': 'Mute', gas: 'Floor it', 'gas.title': 'Hold to accelerate (up arrow or W)', 'sound.unmute': 'Turn the sound on', 'sound.starting': 'Starting the sound…', 'sound.failed': 'No sound: the browser did not open an audio output. Check it, then click here to try again.',
    'hud.kmh': 'km/h', 'hud.rpm': 'rpm', 'hud.lap': 'Lap', 'hud.best': 'Best', 'hud.last': 'Last', 'hud.out': 'Out lap', 'hud.finish': 'Finish', 'hud.wrong': 'Wrong way', 'hud.slow': 'Slow motion ×¼', 'hud.reset': 'Put back on track', 'hud.behind': 'The physics is running slower than real time', 'hud.gate': 'Sector', 'hud.auto': 'Autopilot on', 'hud.manual': 'You drive', 'hud.start': 'Cross the line to start the clock', 'hud.launch': 'Launch control: hold the brake and the throttle, then let go of the brake', 'hud.launchHeld': 'Launch control: let go of the brake', 'hud.fallen': 'You are off. You get back on when everything stops', 'hud.scooter': 'No gears and no reverse: at a standstill, hold the brake to push it backwards', 'hud.lift': 'LIFT',
    'cam.chase': 'Chase', 'cam.hood': 'Bonnet', 'cam.bars': 'Handlebars', 'cam.airbox': 'Above the driver', 'cam.cabin': 'Driver', 'cam.rider': 'Rider', 'cam.trackside': 'Trackside', 'cam.drone': 'Drone', 'cam.suspension': 'Suspension',
    'wheel.0': 'front left', 'wheel.1': 'front right', 'wheel.2': 'rear left', 'wheel.3': 'rear right', 'wheel.front': 'front', 'wheel.rear': 'rear',
    'ov.title': 'Tyres', 'ov.load': 'load', 'ov.travel': 'travel', 'ov.slip': 'slip', 'ov.gg': 'g', 'ov.brakeNm': 'brake', 'ov.kn': 'kN', 'ov.mm': 'mm',
    'perf.frame': 'frame', 'perf.step': 'physics step', 'perf.sound': 'sound', 'perf.ms': 'ms',
    'key.throttle': 'Throttle', 'key.brake': 'Brake, then reverse', 'key.handbrake': 'Handbrake; on a bike, rear brake', 'key.reverse': 'Reverse, even on the move', 'key.gearbox': 'Automatic or manual', 'key.mode': 'Shift mode', 'key.camera': 'Next camera', 'key.physics': 'Tyre forces', 'key.rescue': 'Back on track', 'key.restart': 'Restart', 'key.slow': 'Slow motion', 'key.lights': 'Headlights', 'key.ghost': 'See-through body', 'key.mute': 'Mute', 'key.pause': 'Pause', 'key.crank': 'Start the engine', 'key.auto': 'Autopilot',
    'touch.note': 'Slide the left thumb to steer, hold the right side to accelerate, the middle to brake.',
    // Le volet des commandes, et ce que l'affichage dit d'une touche.
    'hud.roof': '{key}: put the car back', 'hud.stalled': 'Engine stopped. {key}: start it', 'hud.rider': 'Your weight. {back}: back, to lift the front wheel; {forward}: forward, to lift the rear one under braking',
    'key.left': 'Steer left', 'key.right': 'Steer right', 'key.leanBack': 'Weight back', 'key.leanForward': 'Weight forward', 'key.lookLeft': 'Look left', 'key.lookRight': 'Look right', 'key.lookUp': 'Look up', 'key.lookDown': 'Look down', 'key.shiftUp': 'Shift up', 'key.shiftDown': 'Shift down', 'key.cameraBack': 'Previous camera',
    'keys.bike': 'On a bike', 'keys.none': 'no key', enter: 'Enter', insert: 'Insert', delete: 'Delete', 'pad.button': 'Button {n}', 'pad.axis': 'Axis {n}',
    'controls.preset': 'Layout', 'controls.revforge': 'Revforge', 'controls.forza': 'Forza Horizon', 'controls.beamng': 'BeamNG.drive', 'controls.granturismo': 'Gran Turismo 7',
    'controls.revforge.note': 'The controls of this game.', 'controls.forza.note': 'Like Forza Horizon 5, keyboard and gamepad. Its rewind becomes “Back on track”.', 'controls.beamng.note': 'Like BeamNG.drive on the keyboard. It publishes no default gamepad layout: the gamepad keeps the Revforge one.', 'controls.granturismo.note': 'Like Gran Turismo 7 on the gamepad. It is not played on a keyboard: the keys stay the Revforge ones.',
    'controls.reset': 'Undo my {n} changes', 'controls.resetOne': 'Undo my change', 'controls.device': 'Device', 'controls.device.keys': 'Keyboard', 'controls.device.pad': 'Gamepad', 'controls.device.touch': 'Touch screen',
    'controls.noPad': 'No gamepad yet: press one of its buttons for the browser to see it.', 'controls.oddPad': 'The browser does not recognise this gamepad: its buttons only have numbers, and may have to be set one by one.',
    'controls.help': 'Click a key to change it, or + to add a second one. Esc always opens the pause menu.', 'controls.helpPad': 'Click a button to change it, or + to add a second one. Sticks, triggers and pedals work too.',
    'controls.change': '{command}: {key}. Change', 'controls.add': '{command}: add', 'controls.press': '{command}: press a key. Esc to cancel.', 'controls.pressPad': '{command}: press a button, or push a stick or a pedal and hold it. Esc to cancel.', 'controls.plug': '{command}: press a button of the gamepad for the browser to see it. Esc to cancel.',
    'controls.remove': 'Remove {key}', 'controls.done': '{command}: {key}.', 'controls.taken': '{command}: {key}. It was taken from “{from}”.',
    'space': 'Space', 'backspace': 'Backspace',
    back: 'Back', choose: 'Choose', done: 'Done', car: 'Vehicle', map: 'Map', cars: 'Vehicles', maps: 'Maps', inspired: 'Inspired by: {car}', 'cars.count': '{n} vehicles', alone: 'alone on track', 'rivals.one': '1 rival', rivals: '{n} rivals', previous: 'Previous vehicle', next: 'Next vehicle',
    families: 'Family', 'family.all': 'All', 'family.everyday': 'Everyday', 'family.hot': 'Hot hatches', 'family.coupe': 'Coupes and grand tourers', 'family.supercar': 'Supercars', 'family.classic': 'Classics', 'family.two_wheels': 'Two wheels', 'family.race': 'Racing',
    'power.tonne': 'Power per tonne', 'drive.wheels': 'Driven wheels', layout: 'Layout', 'climb.line': '{m} m of climb', 'map.relief': 'The route, in relief', 'map.profile': 'Height along the route', 'map.zoomed': 'Relief drawn {n} times higher. Drag to turn.', 'map.true': 'True relief. Drag to turn.',
    'gearbox.auto.long': 'Automatic gearbox', 'gearbox.manual.long': 'Manual gearbox', 'settings.note': 'The same settings are in the pause menu, mid-race.', 'settings.drive': 'Driving', 'settings.aids': 'Aids', 'settings.sound': 'Sound', 'settings.image': 'Graphics', 'settings.keys': 'Controls',
    settings: 'Settings', 'handling.arcade.note': 'A lot of extra grip and downforce. For going fast straight away.', 'handling.sport.note': 'A little extra grip. The car stays lively.', 'handling.real.note': 'Nothing added: what Revforge computes, and nothing else.', 'tyres.note': '“For the map” fits these here: {tyre}.',
    'aid.abs.note': 'The wheels do not lock under braking.', 'aid.traction.note': 'Eases the throttle when the driven wheels spin.', 'aid.stability.note': 'Brakes one wheel to catch a slide.', 'aid.steer.note': 'The wheel never asks for more than the tyres can give.', 'aid.slide.note': 'While steering, pull the handbrake, or shift down and floor it.', 'aid.reverse.note': 'At a standstill, holding the brake backs the car up.',
    'image.preset.note': 'Sets everything below. Each line can also be changed on its own.', 'image.dynamic.note': 'Lowers the render scale when the graphics chip cannot keep up.', 'image.scenery.later': 'Applies at the next start.',
    'keys.drive': 'Driving', 'keys.see': 'Looking', 'keys.help': 'Getting out of trouble',
    'key.display': 'Display: essential, full, none', 'hud.level': 'Display', 'hud.essential': 'essential', 'hud.full': 'full', 'hud.none': 'none', 'hud.grip': 'Grip in use', 'hud.revs': 'Engine speed', 'hud.water': 'Coolant', 'hud.oil': 'Oil', 'hud.box': 'Gearbox', 'hud.traction': 'Traction', 'hud.map': 'Track map', 'hud.dial': 'Rev counter, gear and speed',
    changeCar: 'Change vehicle', changeMap: 'Change map', toHome: 'Back to the home screen',
    ...TUNING_TEXTS.en,
  },
  fr: {
    title: 'Revforge',
    'map.circuit': 'Circuit', 'map.col': 'Col de montagne', 'map.aerodrome': 'Aérodrome', 'map.essais': 'Terrain d’essais', 'map.foret': 'Spéciale en forêt', 'map.ville': 'Ville', 'map.port': 'Port', 'map.lac': 'Lac gelé', 'map.corniche': 'Route de corniche', 'map.carriere': 'Carrière', 'map.bac': 'Bac à sable', 'map.secours': 'Anneau de secours',
    'engine.city_14': 'quatre cylindres 1,4', 'engine.three_cyl_turbo': 'trois cylindres 1,2 turbo', 'engine.hot_hatch_na': 'quatre cylindres 2,0, 7300 tr/min', 'engine.four_cyl_sport': 'quatre cylindres 2,0 sportif', 'engine.hot_hatch_turbo': 'quatre cylindres 2,0 turbo', 'engine.five_cyl_turbo': 'cinq cylindres 2,5 turbo', 'engine.boxer_four_turbo': 'quatre à plat 2,5 turbo', 'engine.vr6_golf': 'VR6 2,8', 'engine.v8_cross_plane': 'V8 5,0 à vilebrequin en croix', 'engine.inline_six': 'six en ligne 3,2, 8000 tr/min', 'engine.iron_six_biturbo': 'six en ligne 3,0 biturbo', 'engine.iron_six_warhorse': 'six en ligne 3,1 turbo, 2 000 ch', 'engine.v6_gt': 'V6 3,0', 'engine.v8_supercharged': 'V8 6,2 à compresseur', 'engine.carb_twin_cam': 'quatre cylindres 2,0 à carburateurs', 'engine.twin_rotor_13': 'birotor 1,3, 9000 tr/min', 'engine.w12_continental': 'W12 6,0 biturbo', 'engine.v16_cadillac': 'V16 7,4', 'engine.v12': 'V12 6,5, 8900 tr/min', 'engine.flat_six': 'six à plat 3,8', 'engine.v10_open': 'V10 5,2, échappement libre', 'engine.w16_hypercar': 'W16 8,0 à quatre turbos', 'engine.diesel_four': 'turbodiesel 2,0', 'engine.retro_coupe': 'six en ligne 2,5', 'engine.two_stroke_triple': 'trois cylindres deux-temps 841 cm³', 'engine.bike_four': 'quatre cylindres 1000 cm³, 14 000 tr/min', 'engine.bike_crossplane': 'quatre cylindres 1000 cm³ à vilebrequin croisé', 'engine.bike_supercharged': 'quatre cylindres 1000 cm³ à compresseur', 'engine.scooter_50': 'deux-temps 50 cm³ à variateur', 'engine.formula_v6': 'V6 1.6 turbo, 15 000 tr/min', 'engine.formula_v10': 'V10 3.0, 19 000 tr/min',
    'drive.front': 'Avant', 'drive.rear': 'Arrière', 'drive.all': 'Quatre',
    'ground.asphalt': 'enrobé', 'ground.rumbleStrip': 'bandes rugueuses', 'ground.kerb': 'vibreurs', 'ground.grass': 'herbe', 'ground.gravel': 'gravier', 'ground.gravelTrap': 'bac à graviers', 'ground.smoothFloor': 'sol lisse',
    drive: 'Rouler', length: 'Longueur', climb: 'Dénivelé', surfaces: 'Revêtements', open: 'Route ouverte', loop: 'Boucle', free: 'Plateau libre', mass: 'Masse', power: 'Puissance', zero: '0 à 100 km/h',
    'gate.engine': 'Mise en route du simulateur…', 'gate.car': 'Construction de la voiture…', 'gate.look': 'Préparation du décor…', 'gate.sound': 'Ouverture du son et de la musique…', 'gate.map': 'Préparation de la carte…', 'gate.warm': 'Mise en chauffe de la carte graphique…', 'gate.start': 'Appuyez pour démarrer', 'gate.note': 'Une touche, un clic ou un doigt. Au casque, c’est mieux.',
    loadingMap: 'Préparation de la carte…', loadingCar: 'Construction de la voiture…', loadingPhysics: 'Mise en route de la physique…', ready: 'Prêt', loadError: 'Chargement impossible',
    paint: 'Teinte', opponents: 'Adversaires', tyres: 'Pneus', gearbox: 'Boîte', 'gearbox.auto': 'Automatique', 'gearbox.manual': 'Manuelle', mode: 'Mode de boîte', 'mode.normal': 'Normal', 'mode.eco': 'Éco', 'mode.sport': 'Sport', 'mode.track': 'Piste', 'mode.paddles': 'Palettes',
    'tyre.body': 'D’origine', 'tyre.touring': 'Tourisme', 'tyre.summer': 'Été', 'tyre.sport': 'Sport', 'tyre.semislick': 'Semi-slicks', 'tyre.drag': 'Dragster', 'tyre.auto': 'Selon la carte', 'tyre.rally': 'Terre', 'tyre.winter': 'Neige', 'tyre.studded': 'Cloutés',
    handling: 'Conduite', 'handling.arcade': 'Arcade', 'handling.sport': 'Sport', 'handling.real': 'Simulation',
    'aid.abs': 'ABS', 'aid.traction': 'Antipatinage', 'aid.stability': 'ESP', 'aid.steer': 'Aide à la direction', 'aid.slide': 'Glisse à la demande', 'aid.reverse': 'Marche arrière au frein',
    pops: 'Détonations au lever de pied', 'pops.preset': 'D’origine', 'pops.off': 'Sans', 'pops.light': 'Légères', 'pops.strong': 'Franches',
    'quality.low': 'Basse', 'quality.medium': 'Moyenne', 'quality.high': 'Haute', 'mix.main': 'Général', music: 'Musique', 'music.note': 'Elle suit l’écran où vous êtes, puis votre conduite.', 'music.race': 'Musique en piste', 'mix.exhaust': 'Échappement et détonations', 'mix.intake': 'Admission', 'mix.turbo': 'Turbo et décharge', 'mix.engine': 'Bloc moteur', 'mix.transmission': 'Boîte de vitesses', 'mix.tyres': 'Pneus et route', 'mix.wind': 'Vent', 'mix.others': 'Autres voitures', 'mix.reset': 'Tout remettre à 100 %', 'mix.note': '100 % est le niveau que calcule Revforge.', rumble: 'Vibration, si la manette en a une', language: 'English', source: 'Code source', 'source.title': 'Revforge, le simulateur de ce jeu, sur GitHub', 'source.game.title': 'Ce jeu, sur GitHub', 'source.game': 'Code du jeu', 'source.simulator': 'Code du simulateur', 'source.game.short': 'le jeu', 'source.simulator.short': 'le simulateur', colon: ' : ', on: 'Oui', off: 'Non',
    'sound.mode': 'Détail du son', 'sound.mode.auto': 'Automatique', 'sound.mode.full': 'Complet', 'sound.mode.balanced': 'Équilibré', 'sound.mode.light': 'Léger',
    'sound.mode.auto.note': 'Mesure ce que votre appareil peut calculer, et s’y adapte. En ce moment : {now}.', 'sound.mode.full.note': 'Votre voiture et les plus proches, calculées en entier.', 'sound.mode.balanced.note': 'Votre voiture en entier, les autres moins finement, un écho plus court.', 'sound.mode.light.note': 'Pour un téléphone : pas d’aigus au-dessus de 11 kHz, deux autres voitures, un écho court.',
    'image.preset': 'Qualité', 'image.preset.low': 'Basse', 'image.preset.medium': 'Moyenne', 'image.preset.high': 'Haute', 'image.preset.ultra': 'Ultra',
    'image.aa': 'Anticrénelage', 'image.aa.fxaa': 'FXAA', 'image.aa.smaa': 'SMAA', 'image.aa.msaa2': 'MSAA ×2', 'image.aa.msaa4': 'MSAA ×4', 'image.aa.msaa8': 'MSAA ×8', 'image.aa.taa': 'TAA', 'image.aa.taau': 'TAA reconstruit à la taille de l’écran',
    'image.scale': 'Échelle de rendu', 'image.dynamic': 'Tenir la cadence', 'image.sharpness': 'Netteté', 'image.shadows': 'Ombres', 'image.scenery': 'Décor',
    'image.car': 'Votre voiture', 'image.car.light': 'Allégée', 'image.car.fine': 'Tous les détails', 'image.anisotropy': 'Filtrage anisotrope', 'image.fps': 'Limite de cadence', 'image.fps.free': 'Écran', 'image.counter': 'Compteur d’images', 'image.perSecond': 'i/s',
    paused: 'Pause', resume: 'Reprendre', restart: 'Recommencer', startFrom: 'Partir du départ', controls: 'Commandes',
    'sound.start': 'Une touche pour le son', 'sound.mute': 'Couper le son', gas: 'Accélérer', 'gas.title': 'Maintenez pour accélérer (flèche du haut ou Z)', 'sound.unmute': 'Activer le son', 'sound.starting': 'Le son démarre…', 'sound.failed': 'Pas de son : le navigateur n’a pas ouvert de sortie audio. Vérifiez-la, puis cliquez ici pour réessayer.',
    'hud.kmh': 'km/h', 'hud.rpm': 'tr/min', 'hud.lap': 'Tour', 'hud.best': 'Meilleur', 'hud.last': 'Dernier', 'hud.out': 'Tour de lancement', 'hud.finish': 'Arrivée', 'hud.wrong': 'Sens interdit', 'hud.slow': 'Ralenti ×¼', 'hud.reset': 'Remise sur la piste', 'hud.behind': 'La physique va moins vite que le temps réel', 'hud.gate': 'Secteur', 'hud.auto': 'Pilote automatique', 'hud.manual': 'À vous', 'hud.start': 'Le chrono part à la ligne', 'hud.launch': 'Launch control : tenez le frein et l’accélérateur, puis lâchez le frein', 'hud.launchHeld': 'Launch control : lâchez le frein', 'hud.fallen': 'Vous êtes à terre. Vous remontez dès que tout s’arrête', 'hud.scooter': 'Ni rapports ni marche arrière : à l’arrêt, tenez le frein pour reculer en poussant', 'hud.lift': 'LEVÉE',
    'cam.chase': 'Poursuite', 'cam.hood': 'Capot', 'cam.bars': 'Guidon', 'cam.airbox': 'Au-dessus du pilote', 'cam.cabin': 'Conducteur', 'cam.rider': 'Pilote', 'cam.trackside': 'Bord de piste', 'cam.drone': 'Drone', 'cam.suspension': 'Suspension',
    'wheel.0': 'avant gauche', 'wheel.1': 'avant droite', 'wheel.2': 'arrière gauche', 'wheel.3': 'arrière droite', 'wheel.front': 'avant', 'wheel.rear': 'arrière',
    'ov.title': 'Pneus', 'ov.load': 'charge', 'ov.travel': 'débattement', 'ov.slip': 'glissement', 'ov.gg': 'g', 'ov.brakeNm': 'frein', 'ov.kn': 'kN', 'ov.mm': 'mm',
    'perf.frame': 'image', 'perf.step': 'pas de physique', 'perf.sound': 'son', 'perf.ms': 'ms',
    'key.throttle': 'Accélérer', 'key.brake': 'Freiner, puis reculer', 'key.handbrake': 'Frein à main ; à moto, frein arrière', 'key.reverse': 'Marche arrière, même en roulant', 'key.gearbox': 'Automatique ou manuelle', 'key.mode': 'Mode de boîte', 'key.camera': 'Caméra suivante', 'key.physics': 'Forces des pneus', 'key.rescue': 'Retour sur la piste', 'key.restart': 'Recommencer', 'key.slow': 'Ralenti', 'key.lights': 'Phares', 'key.ghost': 'Carrosserie transparente', 'key.mute': 'Couper le son', 'key.pause': 'Pause', 'key.crank': 'Démarrer le moteur', 'key.auto': 'Pilote automatique',
    'touch.note': 'Le pouce gauche glisse pour tourner, la droite accélère, le milieu freine.',
    // Le volet des commandes, et ce que l'affichage dit d'une touche.
    'hud.roof': '{key} : reposer la voiture', 'hud.stalled': 'Moteur calé. {key} : le redémarrer', 'hud.rider': 'Votre poids. {back} : en arrière, pour lever la roue avant ; {forward} : en avant, pour lever la roue arrière au freinage',
    'key.left': 'Tourner à gauche', 'key.right': 'Tourner à droite', 'key.leanBack': 'Le poids en arrière', 'key.leanForward': 'Le poids en avant', 'key.lookLeft': 'Regarder à gauche', 'key.lookRight': 'Regarder à droite', 'key.lookUp': 'Regarder en haut', 'key.lookDown': 'Regarder en bas', 'key.shiftUp': 'Rapport supérieur', 'key.shiftDown': 'Rapport inférieur', 'key.cameraBack': 'Caméra précédente',
    'keys.bike': 'À moto', 'keys.none': 'aucune touche', enter: 'Entrée', insert: 'Inser.', delete: 'Suppr.', 'pad.button': 'Bouton {n}', 'pad.axis': 'Axe {n}',
    'controls.preset': 'Disposition', 'controls.revforge': 'Revforge', 'controls.forza': 'Forza Horizon', 'controls.beamng': 'BeamNG.drive', 'controls.granturismo': 'Gran Turismo 7',
    'controls.revforge.note': 'Les commandes de ce jeu.', 'controls.forza.note': 'Comme Forza Horizon 5, au clavier et à la manette. Son rembobinage devient « Retour sur la piste ».', 'controls.beamng.note': 'Comme BeamNG.drive au clavier. Il ne publie pas de disposition d’office pour une manette : elle garde celle de Revforge.', 'controls.granturismo.note': 'Comme Gran Turismo 7 à la manette. Il ne se joue pas au clavier : les touches restent celles de Revforge.',
    'controls.reset': 'Annuler mes {n} changements', 'controls.resetOne': 'Annuler mon changement', 'controls.device': 'Appareil', 'controls.device.keys': 'Clavier', 'controls.device.pad': 'Manette', 'controls.device.touch': 'Écran tactile',
    'controls.noPad': 'Pas encore de manette : appuyez sur un de ses boutons pour que le navigateur la voie.', 'controls.oddPad': 'Le navigateur ne reconnaît pas cette manette : ses boutons n’ont que des numéros, et il faudra peut-être les régler un à un.',
    'controls.help': 'Cliquez une touche pour la changer, ou + pour en ajouter une seconde. Échap ouvre toujours la pause.', 'controls.helpPad': 'Cliquez un bouton pour le changer, ou + pour en ajouter un second. Les sticks, les gâchettes et les pédales marchent aussi.',
    'controls.change': '{command} : {key}. Changer', 'controls.add': '{command} : ajouter', 'controls.press': '{command} : appuyez sur une touche. Échap pour annuler.', 'controls.pressPad': '{command} : appuyez sur un bouton, ou poussez un stick ou une pédale et tenez. Échap pour annuler.', 'controls.plug': '{command} : appuyez sur un bouton de la manette pour que le navigateur la voie. Échap pour annuler.',
    'controls.remove': 'Retirer {key}', 'controls.done': '{command} : {key}.', 'controls.taken': '{command} : {key}. Reprise à « {from} ».',
    'space': 'Espace', 'backspace': 'Retour arrière',
    back: 'Retour', choose: 'Choisir', done: 'Terminé', car: 'Véhicule', map: 'Carte', cars: 'Véhicules', maps: 'Cartes', inspired: 'Inspiré de : {car}', 'cars.count': '{n} véhicules', alone: 'seul en piste', 'rivals.one': '1 adversaire', rivals: '{n} adversaires', previous: 'Véhicule précédent', next: 'Véhicule suivant',
    families: 'Famille', 'family.all': 'Tous', 'family.everyday': 'Tous les jours', 'family.hot': 'Compactes sportives', 'family.coupe': 'Coupés et grand tourisme', 'family.supercar': 'Supercars', 'family.classic': 'Anciennes', 'family.two_wheels': 'Deux roues', 'family.race': 'Compétition',
    'power.tonne': 'Puissance par tonne', 'drive.wheels': 'Roues motrices', layout: 'Tracé', 'climb.line': '{m} m de dénivelé', 'map.relief': 'Le tracé, en relief', 'map.profile': 'L’altitude le long du tracé', 'map.zoomed': 'Relief grossi {n} fois. Glissez pour tourner.', 'map.true': 'Relief réel. Glissez pour tourner.',
    'gearbox.auto.long': 'Boîte automatique', 'gearbox.manual.long': 'Boîte manuelle', 'settings.note': 'Les mêmes réglages se retrouvent en pause, en pleine course.', 'settings.drive': 'Conduite', 'settings.aids': 'Aides', 'settings.sound': 'Son', 'settings.image': 'Image', 'settings.keys': 'Commandes',
    settings: 'Réglages', 'handling.arcade.note': 'Beaucoup d’adhérence et d’appui en plus. Pour rouler vite tout de suite.', 'handling.sport.note': 'Un peu d’adhérence en plus. La voiture reste vivante.', 'handling.real.note': 'Rien d’ajouté : ce que calcule Revforge, et rien d’autre.', 'tyres.note': '« Selon la carte » monte ici : {tyre}.',
    'aid.abs.note': 'Les roues ne se bloquent pas au freinage.', 'aid.traction.note': 'Coupe un peu de gaz quand les roues motrices patinent.', 'aid.stability.note': 'Freine une roue pour rattraper une glissade.', 'aid.steer.note': 'Le volant ne demande jamais plus que les pneus ne peuvent donner.', 'aid.slide.note': 'En braquant, tirez le frein à main, ou tombez un rapport et mettez tous les gaz.', 'aid.reverse.note': 'À l’arrêt, garder le frein enfoncé fait reculer.',
    'image.preset.note': 'Règle tout le reste. Chaque ligne se change aussi une par une.', 'image.dynamic.note': 'Baisse l’échelle de rendu quand la carte graphique ne suit plus.', 'image.scenery.later': 'Au prochain départ.',
    'keys.drive': 'Conduire', 'keys.see': 'Voir', 'keys.help': 'Se dépanner',
    'key.display': 'Affichage : essentiel, complet, aucun', 'hud.level': 'Affichage', 'hud.essential': 'essentiel', 'hud.full': 'complet', 'hud.none': 'aucun', 'hud.grip': 'Adhérence utilisée', 'hud.revs': 'Régime', 'hud.water': 'Eau', 'hud.oil': 'Huile', 'hud.box': 'Boîte', 'hud.traction': 'Antipatinage', 'hud.map': 'Mini-carte', 'hud.dial': 'Compte-tours, rapport et vitesse',
    changeCar: 'Changer de véhicule', changeMap: 'Changer de carte', toHome: 'Retour à l’accueil',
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
