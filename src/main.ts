import abcjs from 'abcjs';
import {fitSheet, toAbc} from './abc.ts';
import {BAR_COUNTS, generate, misfits, type Piece, type Settings} from './generate.ts';
import {
  ACCOMPANIMENTS, CHORDS, GRADES, NOTES, RHYTHMS, TECHNIQUES, TEXTURES,
  type Focus, type Technique, type Texture,
} from './grades.ts';
import {KEYS, METERS} from './theory.ts';

const form = document.querySelector<HTMLFormElement>('#settings')!;
const title = document.querySelector<HTMLElement>('#title')!;
const about = document.querySelector<HTMLElement>('#about')!;
const sheet = document.querySelector<HTMLElement>('#sheet')!;
const card = sheet.parentElement!;

type SelectName = 'grade' | 'bars' | 'moves' | 'reach' | 'texture';
const fields = form.elements as unknown as Record<SelectName, HTMLSelectElement> & {fingers: HTMLInputElement};

fields.grade.append(...GRADES.map((g, i) => new Option(`${g.name} (${g.experience})`, `${i}`)));
fields.bars.append(...BAR_COUNTS.map(n => new Option(`${n} bars`, `${n}`)));

/** A button that opens a list of checkboxes. At least one always stays ticked. */
function picker(name: string, plural: string, options: [value: string, text: string][]) {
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
      button.textContent = chosen.length === 1 ? chosen[0][1] : `${chosen.length} random ${plural}`;
    },
  };
}

const keys = picker('key', 'keys', Object.entries(KEYS).map(([id, k]) => [id, k.name]));
const meters = picker('meter', 'times', Object.keys(METERS).map(m => [m, m]));

fields.texture.append(...Object.entries(TEXTURES).map(([value, text]) => new Option(text, value)));

function techniqueBoxes(group: string, names: Partial<Record<Technique, string>>) {
  return Object.entries(names).map(([value, text]) => {
    const box = Object.assign(document.createElement('input'), {type: 'checkbox', value});
    const level = document.createElement('small');
    level.textContent = GRADES.find(g => g.techniques.includes(value as Technique))!.name;
    const label = document.createElement('label');
    label.append(box, text, level);
    document.querySelector(`#${group}`)!.append(label);
    return box;
  });
}

const boxes = [
  ...techniqueBoxes('rhythm', RHYTHMS),
  ...techniqueBoxes('right', CHORDS),
  ...techniqueBoxes('left', ACCOMPANIMENTS),
  ...techniqueBoxes('both', NOTES),
];
const clear = document.querySelector<HTMLElement>('#clear')!;
const reset = document.querySelector<HTMLElement>('#reset')!;

const getFocus = (): Focus => ({
  techniques: boxes.filter(b => b.checked).map(b => b.value as Technique),
  moves: Number(fields.moves.value),
  reach: Number(fields.reach.value),
  texture: fields.texture.value as Texture,
});

const levelFocus = (grade: number): Focus => ({...GRADES[grade], texture: 'patterns'});

function setFocus({techniques, moves, reach, texture}: Focus) {
  for (const box of boxes) box.checked = techniques.includes(box.value as Technique);
  fields.moves.value = `${moves}`;
  fields.reach.value = `${reach}`;
  fields.texture.value = texture;
}

function isLevelDefault({techniques, moves, reach, texture}: Focus, grade: number): boolean {
  const level = GRADES[grade];
  return texture === 'patterns' && moves === level.moves && reach === level.reach
    && techniques.length === level.techniques.length && techniques.every(t => level.techniques.includes(t));
}

const DEFAULTS = {grade: '2', bars: '8'};

type Address = Settings & Focus & {fingers: boolean; keys: string[]; meters: string[]};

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
  const grade = Number(read('grade'));
  const level = GRADES[grade];
  const readNumber = (name: 'moves' | 'reach') => {
    const value = params.get(name);
    return [...fields[name].options].some(o => o.value === value) ? Number(value) : level[name];
  };
  const chosen = params.get('techniques')?.split(',').filter(t => Object.hasOwn(TECHNIQUES, t)) as Technique[];
  const key = readPool('key', 'keys', KEYS, 'C');
  const meter = readPool('meter', 'meters', METERS, '4/4');
  return {
    grade,
    techniques: chosen ?? level.techniques,
    moves: readNumber('moves'),
    reach: readNumber('reach'),
    texture: Object.keys(TEXTURES).find(t => t === params.get('texture')) as Texture ?? 'patterns',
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
  const focus = getFocus();
  const isDefault = isLevelDefault(focus, Number(grade.value));
  return '#' + new URLSearchParams({
    grade: grade.value,
    ...(!isDefault && {
      techniques: focus.techniques.join(),
      moves: `${focus.moves}`,
      reach: `${focus.reach}`,
      texture: focus.texture,
    }),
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
  scrollTo(0, 0);
}

function fillForm(): Address {
  const settings = readAddress();
  fields.grade.value = `${settings.grade}`;
  setFocus(settings);
  reset.textContent = `Reset to ${GRADES[settings.grade].name}`;
  keys.set(settings.keys);
  meters.set(settings.meters);
  fields.bars.value = `${settings.bars}`;
  fields.fingers.checked = settings.fingers;
  return settings;
}

const MOVES: Record<number, string> = {
  0: 'Each hand stays in place.',
  4: 'Each hand moves every four bars.',
  2: 'Each hand moves every two bars.',
  1: 'The hands move almost every bar.',
};

function describe(settings: Address): string {
  const {name, summary, newKeys} = GRADES[settings.grade];
  if (isLevelDefault(settings, settings.grade)) {
    return newKeys ? `${summary} New keys at this level: ${newKeys}.` : summary;
  }
  const names = settings.techniques.filter(t => !(t in ACCOMPANIMENTS)).map(t => TECHNIQUES[t].toLowerCase());
  const list = new Intl.ListFormat('en').format(names);
  const content = names.length > 4 ? `${names.length} techniques` : list || 'plain rhythms';
  const takesTurns = settings.texture === 'patterns' && settings.techniques.length === names.length;
  return [
    `Your mix on ${name}: ${content}.`,
    takesTurns && 'Hands take turns.',
    settings.texture === 'line' && 'The left hand plays its own melody.',
    settings.texture === 'chords' && 'The left hand plays full chords.',
    MOVES[settings.moves],
  ].filter(Boolean).join(' ');
}

function show() {
  const settings = fillForm();
  title.textContent = `${KEYS[settings.key].name}, ${settings.meter}`;
  const unused = misfits(settings.techniques, settings.meter).map(t => TECHNIQUES[t].toLowerCase());
  about.textContent = describe(settings);
  if (unused.length) about.append(` Not possible in ${settings.meter}: ${unused.join(', ')}.`);
  draw(generate(settings), settings);
}

let drawnAt = {width: 0, height: 0};

function draw(piece: Piece, settings: Address) {
  drawnAt = {width: innerWidth, height: innerHeight};
  const below = parseFloat(getComputedStyle(card).paddingBottom)
    + parseFloat(getComputedStyle(card.parentElement!).paddingBottom);
  const room = innerHeight - (sheet.getBoundingClientRect().top + scrollY) - below;
  const width = sheet.clientWidth;
  const {barsPerLine, scale} = fitSheet(piece, width, room);
  const abc = toAbc(piece, settings.key, settings.meter, {barsPerLine, fingers: settings.fingers});
  const render = (size: number) => {
    const side = 4;
    const options = {
      responsive: 'resize',
      staffwidth: width / size - side * 2,
      paddingtop: 3, paddingbottom: 0, paddingleft: side, paddingright: side,
    } as const;
    abcjs.renderAbc(sheet, abc, options);
    return sheet.querySelector('svg')!.viewBox.baseVal.height * size;
  };
  const height = render(scale);
  // High and low notes make some pieces taller than estimated.
  if (height > room && height < room * 1.25) render((scale * room) / height);
}

/** Phone browsers change height as their toolbars hide. Redrawing then would move the music during play. */
function redrawIfResized() {
  const isSameSpace = innerWidth === drawnAt.width && Math.abs(innerHeight - drawnAt.height) < 120;
  if (isSameSpace) return;
  const settings = readAddress();
  draw(generate(settings), settings);
}

form.addEventListener('submit', event => {
  event.preventDefault();
  newPiece();
});
clear.addEventListener('click', () => {
  setFocus({techniques: [], moves: 0, reach: 5, texture: 'patterns'});
  newPiece();
});
reset.addEventListener('click', () => {
  setFocus(levelFocus(Number(fields.grade.value)));
  newPiece();
});
form.addEventListener('change', event => {
  if (event.target === fields.grade) {
    setFocus({...GRADES[Number(fields.grade.value)], texture: fields.texture.value as Texture});
  }
  const current = readAddress();
  const isPool = (event.target as HTMLElement).closest('.choices');
  const stillFits = keys.get().includes(current.key) && meters.get().includes(current.meter);
  if (event.target === fields.fingers || (isPool && stillFits)) location.replace(address(current));
  else newPiece();
});
addEventListener('hashchange', show);
addEventListener('resize', () => requestAnimationFrame(redrawIfResized));

fillForm();
if (location.hash) show();
else newPiece();
