export const find = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;

export type Options = [value: string, text: string][];

export function choice(type: 'checkbox' | 'radio', value: string, ...content: (string | Node)[]) {
  const box = Object.assign(document.createElement('input'), {type, value});
  const label = document.createElement('label');
  label.append(box, ...content);
  return {box, label};
}

/** Checkboxes. With a help line, the form asks for a choice there and cannot continue while none is checked. */
export function pool(list: HTMLElement, options: Options, help?: HTMLElement, message = '') {
  const hint = help?.textContent ?? '';
  const boxes = options.map(([value, text]) => {
    const {box, label} = choice('checkbox', value, text);
    list.append(label);
    // Not on the list, since a box can move to another one.
    box.addEventListener('change', () => validate());
    return box;
  });
  const validate = () => {
    if (!help) return;
    const isEmpty = !boxes.some(b => b.checked);
    boxes[0].setCustomValidity(isEmpty ? message : '');
    help.textContent = isEmpty ? message : hint;
  };
  return {
    get: () => boxes.filter(b => b.checked).map(b => b.value),
    set(values: string[]) {
      for (const box of boxes) box.checked = values.includes(box.value);
      validate();
    },
  };
}
