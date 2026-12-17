import abcjs from 'abcjs';
import {fitSheet, toAbc} from './abc.ts';
import {BAR_COUNTS, generate, misfits, type Piece, type Settings} from './generate.ts';
import {
  ACCOMPANIMENTS, CHORDS, COMMON, GRADES, INSTRUMENTS, LEVELS, nameOf, NOTES, playable, RHYTHMS, TECHNIQUES, TEXTURES,
  THUMB, type Focus, type Grade, type Instrument, type Technique, type Texture,
} from './grades.ts';
import {KEYS, METERS} from './theory.ts';

const find = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const practice = find('#practice');
const toolbar = find<HTMLFormElement>('#settings');
const setup = find<HTMLFormElement>('#setup');
const title = find('#title');
const about = find('#about');
const summary = find('#summary');
const sheet = find('#sheet');
const card = sheet.parentElement!;
const reset = find('#reset');
const cancel = find('#cancel');

type SelectName = 'grade' | 'bars' | 'moves' | 'reach' | 'neck';
type RadioName = 'texture' | 'instrument';
const fields = setup.elements as unknown as Record<SelectName, HTMLSelectElement> & Record<RadioName, RadioNodeList>;
const quick = toolbar.elements as unknown as Record<'grade' | 'bars', HTMLSelectElement> & {fingers: HTMLInputElement};

for (const {grade, bars} of [fields, quick]) {
  grade.append(...GRADES.map((g, i) => new Option(`${g.name} (${g.experience})`, `${i}`)));
  bars.append(...BAR_COUNTS.map(n => new Option(`${n} bars`, `${n}`)));
}

type Options = [value: string, text: string][];

function choice(type: 'checkbox' | 'radio', value: string, ...content: (string | Node)[]) {
  const box = Object.assign(document.createElement('input'), {type, value});
  const label = document.createElement('label');
  label.append(box, ...content);
  return {box, label};
}

/** Checkboxes where at least one always stays ticked. */
function pool(list: HTMLElement, options: Options) {
  const boxes = options.map(([value, text]) => {
    const {box, label} = choice('checkbox', value, text);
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
    },
  };
}

/** A pool that opens from a button. */
function picker(name: string, plural: string, options: Options) {
  const button = find(`#${name}-button`);
  const list = pool(find(`#${name}-list`), options);
  return {
    get: list.get,
    set(values: string[]) {
      list.set(values);
      const chosen = options.filter(([value]) => values.includes(value));
      button.textContent = chosen.length === 1 ? chosen[0][1] : `${chosen.length} random ${plural}`;
    },
  };
}

const keyOptions: Options = Object.entries(KEYS).map(([id, k]) => [id, k.name]);
const meterOptions: Options = Object.keys(METERS).map(m => [m, m]);
const quickKeys = picker('key', 'keys', keyOptions);
const quickMeters = picker('meter', 'times', meterOptions);
const keys = pool(find('#keys'), keyOptions);
for (const box of document.querySelectorAll<HTMLInputElement>('#keys input')) {
  const [tonic, mode] = KEYS[box.value].name.split(' ');
  box.ariaLabel = KEYS[box.value].name;
  box.nextSibling!.textContent = tonic;
  find(`#keys .chips:${mode === 'major' ? 'nth-of-type(1)' : 'nth-of-type(2)'}`).append(box.parentElement!);
}
const meters = pool(find('#meters'), meterOptions);

find('#instruments').append(...Object.entries(INSTRUMENTS).map(([value, name]) => {
  const {box, label} = choice('radio', value, name);
  box.name = 'instrument';
  return label;
}));

find('#textures').append(...Object.entries(TEXTURES).map(([value, {name, note}]) => {
  const text = document.createElement('span');
  const small = document.createElement('small');
  small.textContent = note;
  text.append(name, small);
  const {box, label} = choice('radio', value, text);
  box.name = 'texture';
  return label;
}));

function techniqueBoxes(group: string, names: Partial<Record<Technique, string>>) {
  return Object.keys(names).map(value => {
    const name = document.createElement('span');
    const level = document.createElement('small');
    const isCommon = COMMON.includes(value as Technique);
    const {box, label} = choice('checkbox', value, name, ...(isCommon ? [] : [level]));
    find(isCommon ? '#common' : `#${group}`).append(label);
    return {box, label, name, level, technique: value as Technique};
  });
}

const techniqueRows = [
  ...techniqueBoxes('rhythm', RHYTHMS),
  ...techniqueBoxes('right', CHORDS),
  ...techniqueBoxes('right', THUMB),
  ...techniqueBoxes('left', ACCOMPANIMENTS),
  ...techniqueBoxes('both', NOTES),
];
const getInstrument = () => fields.instrument.value as Instrument;

function setInstrument(instrument: Instrument) {
  fields.instrument.value = instrument;
  document.body.dataset.instrument = instrument;
  for (const {label, name, level, technique} of techniqueRows) {
    label.hidden = !playable([technique], instrument).length;
    name.textContent = nameOf(technique, instrument);
    level.textContent = LEVELS[instrument].find(g => g.techniques.includes(technique))?.name ?? '';
  }
}

function getFocus(): Focus {
  const isGuitar = getInstrument() === 'guitar';
  const ticked = techniqueRows.filter(r => r.box.checked).map(r => r.technique);
  return {
    techniques: playable(ticked, getInstrument()),
    moves: Number(fields.moves.value),
    reach: isGuitar ? getLevel().reach : Number(fields.reach.value),
    texture: isGuitar ? 'patterns' : fields.texture.value as Texture,
    neck: isGuitar ? Number(fields.neck.value) : undefined,
  };
}

const getGrade = () => Number(fields.grade.value);
const getLevel = () => LEVELS[getInstrument()][getGrade()];

function setFocus({techniques, moves, reach, texture, neck}: Focus) {
  for (const {box, technique} of techniqueRows) box.checked = techniques.includes(technique);
  fields.moves.value = `${moves}`;
  fields.reach.value = `${reach}`;
  if (getInstrument() === 'piano') fields.texture.value = texture;
  else fields.neck.value = `${neck}`;
  const text = describe(getFocus(), getGrade(), getInstrument());
  // Screen readers read this line again on every write.
  if (summary.textContent !== text) summary.textContent = text;
  const tucked = techniques.filter(t => !COMMON.includes(t) && (texture === 'patterns' || !(t in ACCOMPANIMENTS)));
  find('summary').textContent = tucked.length ? `More options (${tucked.length} on)` : 'More options';
}

function isLevelDefault({techniques, moves, reach, texture, neck}: Focus, level: Grade): boolean {
  return texture === 'patterns' && moves === level.moves && reach === level.reach && neck === level.neck
    && techniques.length === level.techniques.length && techniques.every(t => level.techniques.includes(t));
}

const DEFAULTS = {grade: '2', bars: '8'};
const isInstrument = (name: string | null): name is Instrument => Object.hasOwn(INSTRUMENTS, name ?? '');

// Some browsers block storage. The app then starts from its defaults.
function remember(hash: string) {
  try {
    localStorage.setItem('last-piece', hash);
  } catch {}
}

function recall(): string {
  try {
    return localStorage.getItem('last-piece') ?? '';
  } catch {
    return '';
  }
}

const steps = [...document.querySelectorAll<HTMLElement>('.step')];
const stepButtons = [...document.querySelectorAll<HTMLElement>('#steps button')];

/** The open setup step, from 1. 0 means the music is showing. */
function openStep(): number {
  if (!location.hash) return 1;
  const value = new URLSearchParams(location.hash.slice(1)).get('setup');
  if (value === null) return 0;
  return steps[Number(value) - 1] ? Number(value) : 1;
}

/** The address without the setup step. Empty before the first piece. */
function pieceAddress(): string {
  const params = new URLSearchParams(location.hash.slice(1));
  params.delete('setup');
  return `${params}`;
}

function goToStep(step: number) {
  const params = new URLSearchParams(pieceAddress());
  params.set('setup', `${step}`);
  location.hash = `${params}`;
}

type Address = Settings & Focus & {instrument: Instrument; fingers: boolean; keys: string[]; meters: string[]};

/** The address holds the whole piece, so Back, reload and shared links all work. */
function readAddress(): Address {
  const params = new URLSearchParams(pieceAddress() || recall().slice(1));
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
  const named = params.get('instrument');
  const instrument = isInstrument(named) ? named : 'piano';
  const level = LEVELS[instrument][grade];
  const readNumber = <T extends number | undefined>(name: 'moves' | 'reach' | 'neck', fallback: T) => {
    const value = params.get(name);
    return [...fields[name].options].some(o => o.value === value) ? Number(value) : fallback;
  };
  const chosen = params.get('techniques')?.split(',').filter(t => Object.hasOwn(TECHNIQUES, t)) as Technique[];
  const key = readPool('key', 'keys', KEYS, 'C');
  const meter = readPool('meter', 'meters', METERS, '4/4');
  return {
    instrument,
    grade,
    techniques: playable(chosen ?? level.techniques, instrument),
    moves: readNumber('moves', level.moves),
    reach: instrument === 'guitar' ? level.reach : readNumber('reach', level.reach),
    neck: instrument === 'guitar' ? readNumber('neck', level.neck) : undefined,
    texture: instrument === 'piano' && Object.hasOwn(TEXTURES, params.get('texture') ?? '')
      ? params.get('texture') as Texture : 'patterns',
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
  const {grade, bars} = fields;
  const focus = getFocus();
  const isDefault = isLevelDefault(focus, getLevel());
  return '#' + new URLSearchParams({
    instrument: getInstrument(),
    grade: grade.value,
    ...(!isDefault && {
      techniques: focus.techniques.join(),
      moves: `${focus.moves}`,
      ...(focus.neck ? {neck: `${focus.neck}`} : {reach: `${focus.reach}`, texture: focus.texture}),
    }),
    key,
    keys: keys.get().join(),
    meter,
    meters: meters.get().join(),
    bars: bars.value,
    fingers: quick.fingers.checked ? 'on' : 'off',
    seed: `${seed}`,
  });
}

const pick = <T>(items: T[]) => items[Math.floor(Math.random() * items.length)];

let asksForPiece = false;

function newPiece() {
  asksForPiece = true;
  const seed = crypto.getRandomValues(new Uint32Array(1))[0];
  location.hash = address({key: pick(keys.get()), meter: pick(meters.get()), seed});
  scrollTo(0, 0);
}

function fillForms(): Address {
  const settings = readAddress();
  setInstrument(settings.instrument);
  for (const {grade, bars} of [fields, quick]) {
    grade.value = `${settings.grade}`;
    bars.value = `${settings.bars}`;
  }
  for (const list of [keys, quickKeys]) list.set(settings.keys);
  for (const list of [meters, quickMeters]) list.set(settings.meters);
  quick.fingers.checked = settings.fingers;
  setFocus(settings);
  nameReset();
  return settings;
}

const nameReset = () => {
  reset.textContent = `Reset to ${GRADES[getGrade()].name}`;
};

const MOVES: Record<number, string> = {
  0: 'Each hand stays in one position.',
  4: 'Each hand changes position every 4 bars.',
  2: 'Each hand changes position every 2 bars.',
  1: 'The hands change position almost every bar.',
};

const ORDINALS: Record<number, string> = {1: '1st', 2: '2nd', 5: '5th', 9: '9th'};

function describeNeck({moves, neck = 1}: Focus): string {
  if (neck === 1) return 'The hand stays in 1st position.';
  if (!moves) return `Each piece stays in one position, the ${ORDINALS[neck]} or lower.`;
  return `The hand changes position every ${moves === 1 ? 'bar' : `${moves} bars`}, up to the ${ORDINALS[neck]}.`;
}

function describe(focus: Focus, grade: number, instrument: Instrument): string {
  const level = LEVELS[instrument][grade];
  const {name, summary, newKeys} = level;
  if (isLevelDefault(focus, level)) {
    return newKeys ? `${summary} New keys at this level: ${newKeys}.` : summary;
  }
  const names = focus.techniques.filter(t => !(t in ACCOMPANIMENTS)).map(t => nameOf(t, instrument).toLowerCase());
  const list = new Intl.ListFormat('en').format(names);
  const content = names.length > 4 ? `${names.length} techniques` : list || 'plain rhythms';
  if (instrument === 'guitar') return `Your mix on ${name}: ${content}. ${describeNeck(focus)}`;
  const takesTurns = focus.texture === 'patterns' && focus.techniques.length === names.length;
  return [
    `Your mix on ${name}: ${content}.`,
    takesTurns && 'Hands take turns.',
    focus.texture === 'line' && 'The left hand plays its own melody.',
    focus.texture === 'chords' && 'The left hand plays full chords.',
    MOVES[focus.moves],
  ].filter(Boolean).join(' ');
}

function showStep(step: number) {
  const isLast = step === steps.length;
  steps.forEach((s, i) => (s.hidden = i !== step - 1));
  stepButtons.forEach((b, i) => (b.ariaCurrent = i === step - 1 ? 'step' : null));
  cancel.hidden = !pieceAddress();
  find('#previous').hidden = step === 1;
  find('#start-now').hidden = isLast;
  find('#forward').textContent = isLast ? 'Start' : 'Next';
  scrollTo(0, 0);
  steps[step - 1].focus();
}

/** Shows the setup screen or the music, and moves focus along when the screen changes. */
function show() {
  const step = openStep();
  const isSettingUp = step > 0;
  const changesScreen = isSettingUp === setup.hidden;
  setup.hidden = !isSettingUp;
  practice.hidden = isSettingUp;
  if (isSettingUp) {
    // The address has the last piece, so a refill here would undo the choices from other steps.
    if (changesScreen) fillForms();
    showStep(step);
    return;
  }
  const settings = fillForms();
  if (changesScreen) {
    scrollTo(0, 0);
    find(asksForPiece ? '#next' : '#open-setup').focus();
  }
  asksForPiece = false;
  remember(location.hash);
  title.textContent = `${KEYS[settings.key].name}, ${settings.meter}`;
  const unused = misfits(settings.techniques, settings.meter).map(t => TECHNIQUES[t].toLowerCase());
  about.textContent = describe(settings, settings.grade, settings.instrument);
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
  if (isSameSpace || practice.hidden) return;
  const settings = readAddress();
  draw(generate(settings), settings);
}

toolbar.addEventListener('submit', event => {
  event.preventDefault();
  newPiece();
});
setup.addEventListener('submit', event => {
  event.preventDefault();
  if (openStep() < steps.length) goToStep(openStep() + 1);
  else newPiece();
});
stepButtons.forEach((button, i) => button.addEventListener('click', () => goToStep(i + 1)));
find('#previous').addEventListener('click', () => goToStep(openStep() - 1));
find('#start-now').addEventListener('click', newPiece);

/** A new level brings its own techniques. The left-hand choice stays. */
const useLevel = () => setFocus({...getLevel(), texture: fields.texture.value as Texture});

toolbar.addEventListener('change', event => {
  fields.grade.value = quick.grade.value;
  fields.bars.value = quick.bars.value;
  keys.set(quickKeys.get());
  meters.set(quickMeters.get());
  if (event.target === quick.grade) useLevel();
  const current = readAddress();
  const isPool = (event.target as HTMLElement).closest('.choices');
  const stillFits = keys.get().includes(current.key) && meters.get().includes(current.meter);
  if (event.target === quick.fingers || (isPool && stillFits)) location.replace(address(current));
  else newPiece();
});

setup.addEventListener('change', event => {
  const isInstrumentChange = (event.target as HTMLInputElement).name === 'instrument';
  if (isInstrumentChange) setInstrument(getInstrument());
  if (isInstrumentChange || event.target === fields.grade) useLevel();
  else setFocus(getFocus());
  nameReset();
});
find('#clear').addEventListener('click', () => {
  setFocus({...getFocus(), techniques: []});
});
reset.addEventListener('click', useLevel);

find('details').addEventListener('toggle', event => {
  const details = event.target as HTMLDetailsElement;
  if (details.open) details.scrollIntoView({block: 'nearest'});
});

find('#open-setup').addEventListener('click', () => goToStep(1));
cancel.addEventListener('click', () => location.replace('#' + pieceAddress()));

addEventListener('hashchange', show);
addEventListener('resize', () => requestAnimationFrame(redrawIfResized));

show();
