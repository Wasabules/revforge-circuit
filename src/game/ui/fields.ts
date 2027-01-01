// Les réglages du jeu, tous sur le même modèle : une ligne (son nom, ce qu'il fait), et à droite de quoi le changer.
import { add, button } from './dom.ts';

/** Une ligne. `inline` : au téléphone aussi, la commande reste à droite. */
export function field(parent: HTMLElement, id: string, title: string, control: HTMLElement, note = '', inline = false): HTMLElement {
  const row = add('div', inline ? 'field on' : 'field', parent);
  row.dataset.field = id;
  const words = add('div', '', row);
  add('b', '', words, title);
  if (note) add('p', '', words, note);
  control.setAttribute('aria-label', title);
  row.append(control);
  return row;
}

type Choices<T> = readonly (readonly [T, string])[];

/** Quelques valeurs côte à côte. */
export function segments<T extends string | number | boolean>(values: Choices<T>, now: T | null, pick: (v: T) => void): HTMLElement {
  const group = add('div', 'seg', null);
  group.setAttribute('role', 'group');
  for (const [v, text] of values) {
    const b = button('', group, text, () => {
      for (const x of group.children) x.setAttribute('aria-pressed', String(x === b));
      pick(v);
    }, v === now);
    b.dataset.value = String(v);
  }
  return group;
}

/** Beaucoup de valeurs : une liste. */
export function picker<T extends string | number>(values: Choices<T>, now: T, pick: (v: T) => void): HTMLSelectElement {
  const s = add('select', '', null);
  for (const [v, text] of values) s.append(new Option(text, String(v)));
  s.value = String(now);
  s.addEventListener('change', () => pick(values.find(([v]) => String(v) === s.value)![0]));
  return s;
}

/** Oui ou non. */
export function toggle(get: () => boolean, put: (v: boolean) => void): HTMLButtonElement {
  const b = button('switch', null, '', () => {
    put(!get());
    b.setAttribute('aria-checked', String(get()));
  });
  b.setAttribute('role', 'switch');
  b.setAttribute('aria-checked', String(get()));
  return b;
}
