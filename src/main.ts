import abcjs, {type AbsoluteElement, type TuneObject, type VoiceItemNote} from 'abcjs';
import {fillPages, fitSheet, toAbc} from './abc.ts';
import {leewayOf} from './along.ts';
import {initCoach, isPlayingAlong, moveWithClicks, showSheet, stopCoach, stopPlayAlong} from './coach.ts';
import {stepsOf, type Step} from './follow.ts';
import {BAR_COUNTS, generate, misfits, type Piece, type Settings} from './generate.ts';
import {
  ACCOMPANIMENTS, CHORDS, COMMON, GRADES, harderKeys, INSTRUMENTS, LEVELS, nameOf, NOTES, playable, RHYTHMS,
  TECHNIQUES, TEXTURES, THUMB, type Focus, type Grade, type Instrument, type Technique, type Texture,
} from './grades.ts';
import {clickGaps, Metronome, TEMPOS} from './metronome.ts';
import {KEYS, METERS, sum} from './theory.ts';

const find = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const practice = find('#practice');
const toolbar = find<HTMLFormElement>('#settings');
const setup = find<HTMLFormElement>('#setup');
const title = find('#title');
const about = find('#about');
const summary = find('#summary');
const sheet = find('#sheet');
const card = sheet.parentElement!;
const foot = find('#foot');
const marks = find('#marks');
const pager = find('#pager');
const resetLevel = find('#reset-level');
const cancel = find('#cancel');
const tick = find('#tick');
const tempo = find<HTMLSelectElement>('#tempo');
const follow = find<HTMLInputElement>('#follow');
const count = find('#count');

type SelectName = 'grade' | 'bars' | 'moves' | 'reach' | 'neck';
type RadioName = 'texture' | 'instrument';
const fields = setup.elements as unknown as Record<SelectName, HTMLSelectElement> & Record<RadioName, RadioNodeList>;
const quick = toolbar.elements as unknown as Record<'grade' | 'bars', HTMLSelectElement> & {fingers: HTMLInputElement};

for (const {grade, bars} of [fields, quick]) {
  grade.append(...GRADES.map((g, i) => new Option(`${g.name} (${g.experience})`, `${i}`)));
  bars.append(...BAR_COUNTS.map(n => new Option(`${n} bars`, `${n}`)));
}

tempo.append(...TEMPOS.map(t => new Option(`♩ = ${t}`, `${t}`)));

type Options = [value: string, text: string][];

function choice(type: 'checkbox' | 'radio', value: string, ...content: (string | Node)[]) {
  const box = Object.assign(document.createElement('input'), {type, value});
  const label = document.createElement('label');
  label.append(box, ...content);
  return {box, label};
}

/** Checkboxes. With a help line, the form asks for a choice there and cannot continue while none is checked. */
function pool(list: HTMLElement, options: Options, help?: HTMLElement, message = '') {
  const hint = help?.textContent ?? '';
  const boxes = options.map(([value, text]) => {
    const {box, label} = choice('checkbox', value, text);
    list.append(label);
    return box;
  });
  const validate = () => {
    if (!help) return;
    const isEmpty = !boxes.some(b => b.checked);
    boxes[0].setCustomValidity(isEmpty ? message : '');
    help.textContent = isEmpty ? message : hint;
  };
  list.addEventListener('change', validate);
  return {
    get: () => boxes.filter(b => b.checked).map(b => b.value),
    set(values: string[]) {
      for (const box of boxes) box.checked = values.includes(box.value);
      validate();
    },
  };
}

/** A pool that opens from a button. */
function picker(name: string, plural: string, options: Options) {
  const button = find(`#${name}-button`);
  const popover = find(`#${name}-list`);
  const list = pool(popover, options);
  return {
    popover,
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
const keys = pool(find('#keys'), keyOptions, find('#keys-help'), 'Choose at least one key.');
for (const box of document.querySelectorAll<HTMLInputElement>('#keys input')) {
  const [tonic, mode] = KEYS[box.value].name.split(' ');
  box.ariaLabel = KEYS[box.value].name;
  box.nextSibling!.textContent = tonic;
  find(`#keys .chips:${mode === 'major' ? 'nth-of-type(1)' : 'nth-of-type(2)'}`).append(box.parentElement!);
}
const meters = pool(find('#meters'), meterOptions, find('#meters-help'), 'Choose at least one time signature.');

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
const getInstrument = () => document.body.dataset.instrument as Instrument;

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

/** The player changed what the level brings. The left-hand choice does not count. */
let isMix = false;

function setFocus({techniques, moves, reach, texture, neck}: Focus) {
  for (const {box, technique} of techniqueRows) box.checked = techniques.includes(technique);
  fields.moves.value = `${moves}`;
  fields.reach.value = `${reach}`;
  if (getInstrument() === 'piano') fields.texture.value = texture;
  else fields.neck.value = `${neck}`;
  fields.moves.closest('label')!.hidden = neck === 1;
  const focus = getFocus();
  const level = getLevel();
  isMix = !matchesLevel(focus, level);
  for (const button of document.querySelectorAll('.reset')) button.textContent = `Reset to ${level.name}`;
  resetLevel.hidden = isLevelDefault(focus, level);
  const tooHard = harderKeys(keys.get(), getGrade(), getInstrument());
  const warning = tooHard.length ? ` Harder than this level: ${listKeys(tooHard)}.` : '';
  const text = describe(focus, getGrade(), getInstrument()) + warning;
  // Screen readers read this line again on every write.
  if (summary.textContent !== text) summary.textContent = text;
  const tucked = techniques.filter(t => !COMMON.includes(t) && (texture === 'patterns' || !(t in ACCOMPANIMENTS)));
  find('summary').textContent = tucked.length ? `More options (${tucked.length} on)` : 'More options';
}

function matchesLevel({techniques, moves, reach, neck}: Focus, level: Grade): boolean {
  return moves === level.moves && reach === level.reach && neck === level.neck
    && techniques.length === level.techniques.length && techniques.every(t => level.techniques.includes(t));
}

const isLevelDefault = (focus: Focus, level: Grade) => focus.texture === 'patterns' && matchesLevel(focus, level);

const DEFAULTS = {grade: '2', bars: '8'};
const isInstrument = (name: string | null): name is Instrument => Object.hasOwn(INSTRUMENTS, name ?? '');

// Some browsers block storage. The app then starts from its defaults.
function remember(hash: string) {
  try {
    localStorage.setItem('last-piece', hash);
    localStorage.setItem(`last-piece-${getInstrument()}`, hash);
  } catch {}
}

function recall(name = 'last-piece'): string {
  try {
    return localStorage.getItem(name) ?? '';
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

/** Counts the setup steps in the browser history, so Cancel can go back past all of them. */
function goToStep(step: number) {
  const params = new URLSearchParams(pieceAddress());
  params.set('setup', `${step}`);
  const depth = openStep() ? history.state?.depth && history.state.depth + 1 : 1;
  history.pushState({depth}, '', `#${params}`);
  show();
}

type Address = Settings & Focus & {
  instrument: Instrument; fingers: boolean; keys: string[]; meters: string[]; tempo: number; line: boolean;
};

/** The address holds the whole piece, so Back, reload and shared links all work. */
function readAddress(source = pieceAddress() || recall().slice(1)): Address {
  const params = new URLSearchParams(source);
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
    tempo: TEMPOS.find(t => `${t}` === params.get('tempo')) ?? level.tempo,
    line: params.get('line') === 'on',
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
    ...(Number(tempo.value) !== getLevel().tempo && {tempo: tempo.value}),
    ...(follow.checked && {line: 'on'}),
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
  tempo.value = `${settings.tempo}`;
  follow.checked = settings.line;
  setFocus(settings);
  drafts = {};
  return settings;
}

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

function listKeys(ids: string[]): string {
  return ['major', 'minor'].flatMap(mode => {
    const tonics = ids.map(id => KEYS[id].name.split(' ')).filter(name => name[1] === mode).map(name => name[0]);
    return tonics.length ? `${new Intl.ListFormat('en-GB').format(tonics)} ${mode}` : [];
  }).join(', ');
}

function describe(focus: Focus, grade: number, instrument: Instrument): string {
  const level = LEVELS[instrument][grade];
  const {name, summary, newKeys} = level;
  if (isLevelDefault(focus, level)) {
    return newKeys.length ? `${summary} New keys at this level: ${listKeys(newKeys)}.` : summary;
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
    stopCoach();
    setTicking(false);
    // The address has the last piece, so a refill here would undo the choices from other steps.
    if (changesScreen) fillForms();
    if (step > 1 && !setup.checkValidity()) goToStep(1);
    else showStep(step);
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
  const piece = generate(settings);
  const missing = piece.missing.map(t => nameOf(t, piece.instrument).toLowerCase());
  if (missing.length) about.append(` Not in this piece: ${missing.join(', ')}.`);
  draw(piece, settings);
  if (isTicking && settings.seed !== tickedSeed && !isPlayingAlong()) void startTicking();
}

let drawnAt = {width: 0, height: 0};

let tune: TuneObject;

function draw(piece: Piece, settings: Address) {
  lay(piece, settings);
  const steps = stepsOf(piece);
  showSheet({
    steps: steps.map(step => step.pitches),
    ticks: steps.map(step => step.t),
    ...playedNotes(tune, steps),
    leeway: leewayOf(settings.grade),
    useFlats: piece.key.fifths < 0,
    reveal,
  });
}

/** The drawn shapes of the notes of each step, and the line of music it is on. Tied notes are one note */
function playedNotes({lines}: TuneObject, steps: Step[]): {marks: Element[][]; rows: number[]} {
  const played = {right: [] as {shapes: Element[]; row: number}[], left: [] as {shapes: Element[]; row: number}[]};
  for (const hand of ['right', 'left'] as const) {
    // The left hand is a second staff on piano and a second voice on guitar
    const voice = lines.flatMap(({staff}, row) => {
      const voice = hand === 'right' ? staff?.[0].voices?.[0] : staff?.[1]?.voices?.[0] ?? staff?.[0].voices?.[1];
      return (voice ?? []).map(item => ({item, row}));
    });
    for (const {item, row} of voice) {
      if (item.el_type !== 'note' || !item.pitches) continue;
      const shapes = (item as VoiceItemNote & {abselem: AbsoluteElement}).abselem.elemset;
      if (item.pitches[0].endTie) played[hand].at(-1)?.shapes.push(...shapes);
      else played[hand].push({shapes: [...shapes], row});
    }
  }
  const next = {right: 0, left: 0};
  const found = steps.map(step => step.hands.map(hand => played[hand][next[hand]++]).filter(Boolean));
  return {marks: found.map(notes => notes.flatMap(n => n.shapes)), rows: found.map(notes => notes[0]?.row ?? 0)};
}

/** Turns to the page of a note, or scrolls to it when there are no pages. */
function reveal(shape: Element) {
  const index = pages.findIndex(lines => lines.some(line => line.contains(shape)));
  if (index >= 0) {
    if (index !== page) openPage(index);
    return;
  }
  const {top, bottom} = shape.getBoundingClientRect();
  if (top < 80 || bottom > innerHeight - 140) shape.scrollIntoView({block: 'center', behavior: 'smooth'});
}

/** Draws the music at the size that fits the screen. */
function lay(piece: Piece, settings: Address) {
  drawnAt = {width: innerWidth, height: innerHeight};
  const below = parseFloat(getComputedStyle(card).paddingBottom)
    + parseFloat(getComputedStyle(card.parentElement!).paddingBottom);
  const getRoom = () => innerHeight - (sheet.getBoundingClientRect().top + scrollY) - below - foot.offsetHeight;
  marks.hidden = piece.instrument !== 'guitar' || !settings.fingers;
  pager.hidden = true;
  pages = [];
  sheet.style.minHeight = '';
  const room = getRoom();
  const width = sheet.clientWidth;
  const {barsPerLine, scale} = fitSheet(piece, width, room);
  const abc = toAbc(piece, settings.key, settings.meter, {barsPerLine, fingers: settings.fingers});
  const render = (size: number, oneSvgPerLine = false) => {
    const side = 4;
    const options = {
      responsive: 'resize',
      oneSvgPerLine,
      staffwidth: width / size - side * 2,
      paddingtop: 3, paddingbottom: 0, paddingleft: side, paddingright: side,
    } as const;
    [tune] = abcjs.renderAbc(sheet, abc, options);
    return sheet.querySelector('svg')!.viewBox.baseVal.height * size;
  };
  const height = render(scale);
  // High and low notes make some pieces taller than estimated.
  if (height <= room) return;
  if (height < room * 1.25) {
    render((scale * room) / height);
    return;
  }
  render(scale, true);
  pager.hidden = false;
  const lines = [...sheet.children] as HTMLElement[];
  const heights = lines.map(line => line.getBoundingClientRect().height);
  const filled = fillPages(heights, getRoom());
  // Scrolling beats a page turn every bar or two, which is all that a phone has room for.
  if (filled[0].length < 2 || filled[0].length * barsPerLine < 4) {
    pager.hidden = true;
    return;
  }
  pages = filled.map(page => page.map(i => lines[i]));
  sheet.style.minHeight = `${Math.max(...pages.map(page => sum(page.map(line => line.offsetHeight))))}px`;
  openPage(0);
}

let pages: HTMLElement[][] = [];
let page = 0;

function openPage(index: number) {
  if (!pages[index]) return;
  page = index;
  pages.forEach((lines, i) => lines.forEach(line => (line.hidden = i !== page)));
  find('#page').textContent = `Page ${page + 1} of ${pages.length}`;
  find('#page-back').ariaDisabled = `${page === 0}`;
  find('#page-on').ariaDisabled = `${page === pages.length - 1}`;
}

find('#page-back').addEventListener('click', () => openPage(page - 1));
find('#page-on').addEventListener('click', () => openPage(page + 1));
sheet.addEventListener('click', event => {
  const {left, width} = sheet.getBoundingClientRect();
  openPage(page + (event.clientX < left + width / 3 ? -1 : 1));
});

// Page-turn pedals send these keys.
const TURNS: Record<string, number> = {ArrowRight: 1, PageDown: 1, ArrowLeft: -1, PageUp: -1};

addEventListener('keydown', event => {
  const turn = TURNS[event.key];
  const isBusy = (event.target as HTMLElement).closest?.('select, input, [popover]');
  if (!turn || practice.hidden || !pages.length || isBusy || event.ctrlKey || event.metaKey || event.altKey) return;
  event.preventDefault();
  openPage(page + turn);
});

/** Phone browsers change height as their toolbars hide. Redrawing then would move the music during play. */
function redrawIfResized() {
  const isSameSpace = innerWidth === drawnAt.width && Math.abs(innerHeight - drawnAt.height) < 120;
  if (!isSameSpace) redraw();
}

function redraw() {
  if (practice.hidden) return;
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
stepButtons.forEach((button, i) => button.addEventListener('click', () => {
  if (setup.reportValidity()) goToStep(i + 1);
}));
find('#previous').addEventListener('click', () => goToStep(openStep() - 1));
find('#start-now').addEventListener('click', () => {
  if (setup.reportValidity()) newPiece();
});

/** A new level brings its own techniques, unless the player has made a mix. The left-hand choice stays. */
function useLevel() {
  tempo.value = `${getLevel().tempo}`;
  setFocus(isMix ? getFocus() : {...getLevel(), texture: fields.texture.value as Texture});
}

/** Setup choices for the instrument that is not selected. */
let drafts: Partial<Record<Instrument, string>> = {};

function changeInstrument(instrument: Instrument) {
  drafts[getInstrument()] = address({key: 'C', meter: '4/4', seed: 0});
  setInstrument(instrument);
  const saved = drafts[instrument] ?? recall(`last-piece-${instrument}`);
  if (!saved) {
    setFocus({...getLevel(), texture: 'patterns'});
    return;
  }
  const settings = readAddress(saved.slice(1));
  fields.grade.value = `${settings.grade}`;
  setFocus(settings);
}

toolbar.addEventListener('change', event => {
  if (!quickKeys.get().length || !quickMeters.get().length) return;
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
  if ((event.target as HTMLInputElement).name === 'instrument') changeInstrument(fields.instrument.value as Instrument);
  else if (event.target === fields.grade) useLevel();
  else setFocus(getFocus());
});
for (const [quickList, list] of [[quickKeys, keys], [quickMeters, meters]] as const) {
  quickList.popover.addEventListener('toggle', () => {
    if (!quickList.get().length) quickList.set(list.get());
  });
}
find('#clear').addEventListener('click', () => {
  setFocus({...getFocus(), techniques: []});
});
for (const button of document.querySelectorAll('.reset')) {
  button.addEventListener('click', () => {
    setFocus({...getLevel(), texture: 'patterns'});
    if (button === resetLevel) fields.grade.focus();
  });
}

find('details').addEventListener('toggle', event => {
  const details = event.target as HTMLDetailsElement;
  if (details.open) details.scrollIntoView({block: 'nearest'});
});

const info = find('#info');
info.addEventListener('pointerenter', event => {
  if (event.pointerType === 'mouse') about.showPopover();
});
info.addEventListener('pointerleave', event => {
  if (event.pointerType === 'mouse') about.hidePopover();
});
// A mouse has already opened the text, so its click must not close it.
info.addEventListener('click', event => {
  if ((event as PointerEvent).pointerType === 'mouse') event.preventDefault();
});

find('#open-setup').addEventListener('click', () => goToStep(1));
cancel.addEventListener('click', () => {
  if (history.state?.depth) history.go(-history.state.depth);
  else location.replace('#' + pieceAddress());
});

const metronome = new Metronome((beat, isCountIn) => (count.textContent = isCountIn ? `${beat + 1}` : ''));
/** The piece the count-in was for. A new piece gets its own count-in. */
let tickedSeed = 0;
/** The player turned the metronome on. Playing along also counts in with it, without this */
let isTicking = false;
/** When the first beat after the player's own count-in sounds, on the audio clock */
let lineStart: number | null = null;

function gaps() {
  const {meter} = readAddress();
  return clickGaps(METERS[meter], Number(tempo.value));
}

async function startTicking() {
  tickedSeed = readAddress().seed;
  const beats = gaps();
  const first = await metronome.start(beats);
  if (first === null) return;
  lineStart = first + sum(beats);
  if (follow.checked) moveWithClicks(lineStart);
}

function stopLine() {
  lineStart = null;
  moveWithClicks(null);
}

/** While the coach plays along, the clicks keep its time, so the switch only mutes or unmutes them */
function setTicking(isOn: boolean) {
  isTicking = isOn;
  if (isPlayingAlong()) metronome.isQuiet = !isOn;
  else if (isOn) void startTicking();
  else metronome.stop();
  if (!isOn) stopLine();
  tick.ariaPressed = `${isOn}`;
  tick.textContent = isOn ? 'Stop metronome' : 'Metronome';
  if (!isPlayingAlong()) count.textContent = '';
}

tick.addEventListener('click', () => setTicking(!isTicking));
// Not through the hash, since a redraw would also reset the notes the coach has heard.
tempo.addEventListener('change', () => {
  history.replaceState(history.state, '', address(readAddress()));
  remember(location.hash);
  stopPlayAlong();
  // A new count-in, so that the line keeps time with the new tempo.
  if (isTicking) void startTicking();
});
follow.addEventListener('change', () => {
  history.replaceState(history.state, '', address(readAddress()));
  remember(location.hash);
  moveWithClicks(follow.checked ? lineStart : null);
});
find('#again').addEventListener('click', () => {
  if (isTicking && find<HTMLSelectElement>('#mode').value === 'wait') void startTicking();
});

initCoach(redraw, {
  tempo: () => Number(tempo.value),
  async countIn() {
    stopLine();
    tickedSeed = readAddress().seed;
    const beats = gaps();
    const first = await metronome.start(beats, {isQuiet: !isTicking});
    return first === null ? null : first + sum(beats);
  },
  clicks(clicks, gap) {
    stopLine();
    return metronome.start([gap, gap, gap, gap], {clicks});
  },
  // The player's own metronome goes on, with a new count-in.
  stop() {
    count.textContent = '';
    if (isTicking) void startTicking();
    else metronome.stop();
  },
});
addEventListener('hashchange', show);
addEventListener('resize', () => requestAnimationFrame(redrawIfResized));

show();
