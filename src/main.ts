import abcjs from 'abcjs';
import {comfortableBars, toAbc} from './abc.ts';
import {BAR_COUNTS, generate, type Settings} from './generate.ts';
import {GRADES} from './grades.ts';
import {KEYS, METERS} from './theory.ts';

const form = document.querySelector<HTMLFormElement>('#settings')!;
const title = document.querySelector<HTMLElement>('#title')!;
const about = document.querySelector<HTMLElement>('#about')!;
const sheet = document.querySelector<HTMLElement>('#sheet')!;
const narrow = matchMedia('(max-width: 640px)');

const fields = form.elements as unknown as Record<'grade' | 'bars', HTMLSelectElement> & {
  fingers: HTMLInputElement;
};

fields.grade.append(...GRADES.map((g, i) => new Option(`${g.name} (${g.experience})`, `${i}`)));
fields.bars.append(...BAR_COUNTS.map(n => new Option(`${n}`, `${n}`)));

/** A button that opens a list of checkboxes. At least one always stays ticked. */
function picker(name: string, options: [value: string, text: string][]) {
  const button = document.querySelector<HTMLElement>(`#${name}-button`)!;
  const list = document.querySelector<HTMLElement>(`#${name}-list`)!;
  const boxes = options.map(([value, text]) => {
    const box = Object.assign(document.createElement('input'), {type: 'checkbox', value});
    const label = document.createElement('label');
    label.append(box, text);
    list.append(label);
    return box;
  });
  list.addEventListener('change', event => {
    if (!boxes.some(b => b.checked)) (event.target as HTMLInputElement).checked = true;
  });
  return {
    get: () => boxes.filter(b => b.checked).map(b => b.value),
    set(values: string[]) {
      for (const box of boxes) box.checked = values.includes(box.value);
      const chosen = options.filter(([value]) => values.includes(value));
      button.textContent = chosen.length === 1 ? chosen[0][1] : `Random from ${chosen.length}`;
    },
  };
}

const keys = picker('key', Object.entries(KEYS).map(([id, k]) => [id, k.name]));
const meters = picker('meter', Object.keys(METERS).map(m => [m, m]));

const DEFAULTS = {grade: '2', bars: '8'};

type Address = Settings & {fingers: boolean; keys: string[]; meters: string[]};

/** The address holds the whole piece, so Back, reload and shared links all work. */
function readAddress(): Address {
  const params = new URLSearchParams(location.hash.slice(1));
  const read = (name: keyof typeof DEFAULTS) => {
    const value = params.get(name);
    const isKnown = [...fields[name].options].some(o => o.value === value);
    return isKnown ? value! : DEFAULTS[name];
  };
  const readPool = (one: string, many: string, known: object, fallback: string) => {
    const isKnown = (value: string | undefined): value is string => value !== undefined && Object.hasOwn(known, value);
    const pool = (params.get(many) ?? '').split(',').filter(isKnown);
    const current = [params.get(one) ?? undefined, pool[0]].find(isKnown) ?? fallback;
    return {current, pool: pool.length ? pool : [current]};
  };
  const key = readPool('key', 'keys', KEYS, 'C');
  const meter = readPool('meter', 'meters', METERS, '4/4');
  return {
    grade: Number(read('grade')),
    key: key.current,
    keys: key.pool,
    meter: meter.current,
    meters: meter.pool,
    bars: Number(read('bars')),
    seed: Number(params.get('seed')) >>> 0,
    fingers: params.get('fingers') !== 'off',
  };
}

function address({key, meter, seed}: Pick<Settings, 'key' | 'meter' | 'seed'>): string {
  const {grade, bars, fingers} = fields;
  return '#' + new URLSearchParams({
    grade: grade.value,
    key,
    keys: keys.get().join(),
    meter,
    meters: meters.get().join(),
    bars: bars.value,
    fingers: fingers.checked ? 'on' : 'off',
    seed: `${seed}`,
  });
}

const pick = <T>(items: T[]) => items[Math.floor(Math.random() * items.length)];

function newPiece() {
  const seed = crypto.getRandomValues(new Uint32Array(1))[0];
  location.hash = address({key: pick(keys.get()), meter: pick(meters.get()), seed});
}

function fillForm(): Address {
  const settings = readAddress();
  fields.grade.value = `${settings.grade}`;
  keys.set(settings.keys);
  meters.set(settings.meters);
  fields.bars.value = `${settings.bars}`;
  fields.fingers.checked = settings.fingers;
  return settings;
}

function show() {
  const settings = fillForm();
  const grade = GRADES[settings.grade];
  title.textContent = `${KEYS[settings.key].name}, ${settings.meter}`;
  about.textContent = `${grade.summary} New keys at this level: ${grade.newKeys}.`;

  const piece = generate(settings);
  const layout = {barsPerLine: comfortableBars(piece, narrow.matches), fingers: settings.fingers};
  abcjs.renderAbc(sheet, toAbc(piece, settings.key, settings.meter, layout), {
    responsive: 'resize',
    staffwidth: narrow.matches ? 360 : 900,
    paddingtop: 0,
    paddingbottom: 0,
  });
}

form.addEventListener('submit', event => {
  event.preventDefault();
  newPiece();
});
form.addEventListener('change', event => {
  const current = readAddress();
  const isPool = (event.target as HTMLElement).closest('.choices');
  const stillFits = keys.get().includes(current.key) && meters.get().includes(current.meter);
  if (event.target === fields.fingers || (isPool && stillFits)) location.replace(address(current));
  else newPiece();
});
addEventListener('hashchange', show);
narrow.addEventListener('change', show);

fillForm();
if (location.hash) show();
else newPiece();
