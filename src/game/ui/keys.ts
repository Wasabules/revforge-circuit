// Le nom des touches, et des boutons d'une manette. Le jeu lit leur place (`code`), et montre la lettre que porte le clavier de qui joue : celle que dit le navigateur
// (Chromium), sinon celle qu'il a vue frapper, sinon l'AZERTY d'un navigateur français, sinon la disposition américaine.
import { GEARS, axisOf, buttonOf, partsOf, sourcesOf, type Command } from '../bindings.ts';
import type { Controls } from '../input.ts';
import { t, type TextKey } from './i18n.ts';

const NAMES: Readonly<Record<string, string>> = {
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Escape: 'Esc', Tab: 'Tab', ShiftLeft: '⇧', ShiftRight: '⇧ →', ControlLeft: 'Ctrl', ControlRight: 'Ctrl →', AltLeft: 'Alt', AltRight: 'Alt Gr',
  NumpadAdd: 'Num +', NumpadSubtract: 'Num −', NumpadMultiply: 'Num ×', NumpadDivide: 'Num ÷', NumpadDecimal: 'Num .',
};
const WORDS: Readonly<Record<string, TextKey>> = { Space: 'space', Backspace: 'backspace', Enter: 'enter', NumpadEnter: 'enter', Insert: 'insert', Delete: 'delete' };
const AZERTY: Readonly<Record<string, string>> = { KeyQ: 'A', KeyW: 'Z', KeyA: 'Q', KeyZ: 'W', KeyM: ',' };

let layout: { get(code: string): string | undefined } | null = null;
const seen = new Map<string, string>();

/** Écoute le clavier ; à appeler une fois. */
export function watchKeys(): void {
  const kb = (navigator as Navigator & { keyboard?: { getLayoutMap?: () => Promise<{ get(code: string): string | undefined }> } }).keyboard;
  kb?.getLayoutMap?.().then((m) => {
    layout = m;
  }).catch(() => undefined);
  addEventListener('keydown', see);
}
/** La lettre que porte cette touche. */
export function see(e: KeyboardEvent): void {
  if (/^(Key|Digit|Intl|Semicolon|Quote|Comma|Period|Slash|Bracket|Minus|Equal|Backquote|Backslash)/.test(e.code) && e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey) seen.set(e.code, e.key.toUpperCase());
}

const french = (): boolean => /^fr(-(FR|BE))?$/i.test(typeof navigator === 'undefined' ? '' : navigator.language);

export function keyName(code: string): string {
  if (NAMES[code]) return NAMES[code];
  if (WORDS[code]) return t(WORDS[code]);
  if (/^Numpad\d$/.test(code)) return `Num ${code.slice(6)}`;
  // Sur un AZERTY, la touche du 1 rend « & » : c'est pourtant le 1 qu'on y lit.
  if (/^Digit\d$/.test(code)) return code.slice(5);
  // Une seule touche vue suffit à trancher entre les deux dispositions courantes.
  const azerty = seen.get('KeyW') === 'Z' || seen.get('KeyQ') === 'A' || seen.get('KeyA') === 'Q' || (!seen.has('KeyW') && !seen.has('KeyQ') && !seen.has('KeyA') && french());
  return (layout?.get(code) ?? seen.get(code) ?? (azerty ? AZERTY[code] : undefined) ?? code.replace(/^(Key|Digit)/, '')).toUpperCase();
}

const XBOX = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', 'Menu', 'LS', 'RS', '✚ ↑', '✚ ↓', '✚ ←', '✚ →', 'Xbox'];
const PLAYSTATION = ['✕', '○', '□', '△', 'L1', 'R1', 'L2', 'R2', 'Create', 'Options', 'L3', 'R3', '✚ ↑', '✚ ↓', '✚ ←', '✚ →', 'PS'];
const STICKS = [['L ←', 'L →'], ['L ↑', 'L ↓'], ['R ←', 'R →'], ['R ↑', 'R ↓']];
/** Une manette PlayStation, à ce que le navigateur en dit : le numéro de Sony, ou son nom. */
const isPlayStation = (id: string): boolean => /054c|playstation|dualsense|dualshock/i.test(id);

/** Le nom d'un bouton ou d'un axe, tel qu'il est écrit sur cette manette ; un numéro, sur une manette que le navigateur ne reconnaît pas. */
export function padName(source: string, pad: { name: string | null; standard: boolean }): string {
  const button = buttonOf(source), axis = axisOf(source);
  const named = !pad.standard ? undefined : button !== null ? (isPlayStation(pad.name ?? '') ? PLAYSTATION : XBOX)[button] : axis && axis.from === 0 ? STICKS[axis.index]?.[axis.to > 0 ? 1 : 0] : undefined;
  return named ?? (button !== null ? t('pad.button').replace('{n}', String(button + 1)) : axis ? `${t('pad.axis').replace('{n}', String(axis.index + 1))} ${axis.to > 0 ? '+' : '−'}` : source);
}

/** La touche ou le bouton d'une commande, sur ce que le joueur a en main. Au doigt, le bouton porte le nom de la commande. */
export function commandKey(controls: Controls, command: Command): string {
  const { source } = controls;
  if (source === 'touch') return t(`key.${command}` as TextKey);
  // Ce que la manette n'a pas se fait encore au clavier.
  if (source === 'wheel') {
    const [own] = sourcesOf(controls.bindings, 'wheel', command);
    if (own !== undefined) return padName(partsOf(own)[1], { name: null, standard: false });
  }
  const button = source === 'pad' ? sourcesOf(controls.bindings, 'pad', command)[0] : undefined, key = sourcesOf(controls.bindings, 'keys', command)[0];
  return button !== undefined ? padName(button, { name: controls.padName, standard: controls.padStandard }) : key !== undefined ? keyName(key) : t('keys.none');
}

/** Le volet des commandes : chacune, une fois. */
export const SHEET: readonly (readonly [TextKey, readonly Command[]])[] = [
  ['keys.drive', ['throttle', 'brake', 'left', 'right', 'handbrake', 'clutch', 'shiftUp', 'shiftDown', 'reverse', 'gearbox', 'mode', 'auto']],
  ['keys.lever', [...GEARS, 'gearN']],
  ['keys.see', ['camera', 'cameraBack', 'lookLeft', 'lookRight', 'lookUp', 'lookDown', 'display', 'physics', 'lights', 'ghost', 'slow']],
  ['keys.bike', ['leanBack', 'leanForward']],
  ['keys.help', ['rescue', 'restart', 'crank', 'mute', 'pause']],
];
