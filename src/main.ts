import abcjs, {type AbsoluteElement, type TuneObject, type VoiceItemNote} from 'abcjs';
import {fitSheet, READABLE, toAbc} from './abc.ts';
import {leewayOf} from './along.ts';
import {audioContext} from './audio.ts';
import {keepAwake} from './awake.ts';
import {backingOf, leadBars} from './backing.ts';
import {isAtOwnPace, initCoach, isPlayingAlong, moveWithClicks, showSheet, stopCoach, stopPlayAlong} from './coach.ts';
import {stepsOf, type Step} from './follow.ts';
import {choice, find, pool, type Options} from './form.ts';
import {BAR_COUNTS, generate, misfits, type Piece, type Settings} from './generate.ts';
import {
  ACCOMPANIMENTS, BACKINGS, CHORDS, COMMON, GRADES, harderKeys, harderMeters, INSTRUMENTS, LEVELS, nameOf, NOTES,
  playable, RHYTHMS, TECHNIQUES, TEXTURES, THUMB,
  type Backing, type Focus, type Grade, type Instrument, type Technique, type Texture,
} from './grades.ts';
import {clickGaps, clickNote, Metronome, TEMPO, toTempo, type Run} from './metronome.ts';
import {playChords, prepare} from './piano.ts';
import {
  addressOfScales, initScales, limitTonics, readScales, type ScaleAddress,
} from './scale-setup.ts';
import {
  drillsOf, keyOf, METER, SCALES, titleOf, TONICS, writeScale, type ScaleName, type Tonic,
} from './scales.ts';
import {KEYS, METERS, QUARTER, sum} from './theory.ts';

const home = find('#home');
const scaleSetup = find<HTMLFormElement>('#scale-setup');
const practice = find('#practice');
const cover = find('#cover');
const pieceHead = find('#piece-head');
const controls = find('#controls');
const setupHead = find('#setup-head');
const setupTitle = find('#setup-title');
const setup = find<HTMLFormElement>('#setup');
const title = find('#title');
const about = find('#about');
const summary = find('#summary');
const sheet = find('#sheet');
const frame = find('#frame');
const card = frame.parentElement!;
const foot = find('#foot');
const marks = find('#marks');
const resetLevel = find('#reset-level');
const cancel = find('#cancel');
const tick = find('#tick');
const tempo = find<HTMLInputElement>('#tempo');
const tempoSlider = find<HTMLInputElement>('#tempo-slider');
const follow = find<HTMLInputElement>('#follow');
const tickNote = find('#tick-note');
const tickTempo = find('#tick-count');
const position = find('#position');
const quickGrade = find<HTMLSelectElement>('#quick-grade');
const quickBars = find<HTMLSelectElement>('#quick-bars');
const next = find('#next');
const count = find('#count');

type SelectName = 'grade' | 'bars' | 'moves' | 'reach' | 'neck' | 'backing';
const fields = setup.elements as unknown as Record<SelectName, HTMLSelectElement> & {
  texture: RadioNodeList; fingers: HTMLInputElement;
};

fields.grade.append(...GRADES.map((g, i) => new Option(`${g.name} (${g.experience})`, `${i}`)));
quickGrade.append(...GRADES.map((g, i) => new Option(g.name, `${i}`)));
for (const select of [fields.bars, quickBars]) {
  select.append(...BAR_COUNTS.map(n => new Option(`${n} bars`, `${n}`)));
}

const keyOptions: Options = Object.entries(KEYS).map(([id, k]) => [id, k.name]);
const meterOptions: Options = Object.keys(METERS).map(m => [m, m]);
const keys = pool(find('#keys'), keyOptions, find('#keys-help'), 'Choose at least one key.');

function splitKeys(list: HTMLElement) {
  const [major, minor] = list.querySelectorAll('.chips');
  for (const box of list.querySelectorAll('input')) {
    const [tonic, mode] = KEYS[box.value].name.split(' ');
    box.ariaLabel = KEYS[box.value].name;
    box.nextSibling!.textContent = tonic;
    (mode === 'major' ? major : minor).append(box.parentElement!);
  }
}
splitKeys(find('#keys'));
const meters = pool(find('#meters'), meterOptions, find('#meters-help'), 'Choose at least one time signature.');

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
  document.body.dataset.instrument = instrument;
  for (const {label, name, level, technique} of techniqueRows) {
    label.hidden = !playable([technique], instrument).length;
    name.textContent = nameOf(technique, instrument);
    level.textContent = LEVELS[instrument].find(g => g.techniques.includes(technique))?.name ?? '';
  }
}

function getFocus(): Focus {
  const instrument = getInstrument();
  const isGuitar = instrument === 'guitar';
  const isPiano = instrument === 'piano';
  const ticked = techniqueRows.filter(r => r.box.checked).map(r => r.technique);
  return {
    techniques: playable(ticked, instrument),
    moves: Number(fields.moves.value),
    reach: isPiano ? Number(fields.reach.value) : getLevel().reach,
    texture: isPiano ? fields.texture.value as Texture : 'patterns',
    neck: isGuitar ? Number(fields.neck.value) : undefined,
  };
}

const getGrade = () => Number(fields.grade.value);
/** Undefined when the level decides */
const getBacking = () => (getInstrument() === 'voice' && fields.backing.value as Backing) || undefined;
const getLevel = () => LEVELS[getInstrument()][getGrade()];

/** The player changed what the level brings. The left-hand choice does not count. */
let isMix = false;

function setFocus({techniques, moves, reach, texture, neck}: Focus) {
  for (const {box, technique} of techniqueRows) box.checked = techniques.includes(technique);
  fields.moves.value = `${moves}`;
  fields.reach.value = `${reach}`;
  if (getInstrument() === 'piano') fields.texture.value = texture;
  if (neck) fields.neck.value = `${neck}`;
  fields.moves.closest('label')!.hidden = neck === 1;
  const focus = getFocus();
  const level = getLevel();
  isMix = !matchesLevel(focus, level);
  for (const button of document.querySelectorAll('.reset')) button.textContent = `Reset to ${level.name}`;
  resetLevel.hidden = isLevelDefault(focus, level);
  const tooHard = harderKeys(keys.get(), getGrade(), getInstrument());
  const hard = [listKeys(tooHard), ...harderMeters(meters.get(), getGrade())].filter(Boolean).join(', ');
  const warning = hard && ` Harder than this level: ${hard}.`;
  const text = describe(focus, getGrade(), getInstrument(), getBacking()) + warning;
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
  store('last-piece', hash);
  store(`last-piece-${getInstrument()}`, hash);
}

function store(name: string, hash: string) {
  try {
    localStorage.setItem(name, hash);
  } catch {}
}

function recall(name = 'last-piece'): string {
  try {
    return localStorage.getItem(name) ?? '';
  } catch {
    return '';
  }
}

type Mode = 'reading' | 'scales';

/** Old links have no mode, and open sight-reading */
const getMode = (): Mode => {
  return new URLSearchParams(location.hash.slice(1)).get('mode') === 'scales' ? 'scales' : 'reading';
};

const HOME = '#home';
const isHome = () => !location.hash || location.hash === HOME;
const isSettingUp = () => new URLSearchParams(location.hash.slice(1)).has('setup');

/** The address without the open setup. Empty before the first piece. */
function pieceAddress(): string {
  if (isHome()) return '';
  const params = new URLSearchParams(location.hash.slice(1));
  params.delete('setup');
  return params.size === 1 && params.has('mode') ? '' : `${params}`;
}

/** Leaves a mark in the browser history, so Cancel can go back to the screen before. */
function goToSetup(source = pieceAddress()) {
  const params = new URLSearchParams(source);
  params.set('setup', '1');
  history.pushState({isFromApp: true}, '', `#${params}`);
  show();
}

type Address = Settings & Focus & {
  instrument: Instrument; fingers: boolean; keys: string[]; meters: string[]; tempo: number; line: boolean;
  backing?: Backing;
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
    moves: instrument === 'voice' ? level.moves : readNumber('moves', level.moves),
    reach: instrument === 'piano' ? readNumber('reach', level.reach) : level.reach,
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
    backing: instrument === 'voice' && Object.hasOwn(BACKINGS, params.get('chords') ?? '')
      ? params.get('chords') as Backing : undefined,
    tempo: toTempo(params.get('tempo')) ?? level.tempo,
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
    fingers: fields.fingers.checked ? 'on' : 'off',
    ...(getBacking() && {chords: getBacking()}),
    ...(bpm !== getLevel().tempo && {tempo: `${bpm}`}),
    ...(follow.checked && {line: 'on'}),
    seed: `${seed}`,
  });
}

const pick = <T>(items: T[]) => items[Math.floor(Math.random() * items.length)];

let asksForPiece = false;

function newAddress(): string {
  const seed = crypto.getRandomValues(new Uint32Array(1))[0];
  return address({key: pick(keys.get()), meter: pick(meters.get()), seed});
}

function newPiece() {
  asksForPiece = true;
  location.hash = newAddress();
}

function fillForms(settings = readAddress()): Address {
  setInstrument(settings.instrument);
  fields.grade.value = quickGrade.value = `${settings.grade}`;
  fields.bars.value = quickBars.value = `${settings.bars}`;
  keys.set(settings.keys);
  meters.set(settings.meters);
  fields.fingers.checked = settings.fingers;
  fields.backing.value = settings.backing ?? '';
  keysMenu.button.textContent = nameChoice(settings.keys, id => KEYS[id].name, 'keys');
  metersMenu.button.textContent = nameChoice(settings.meters, id => id, 'time signatures');
  setTempo(settings.tempo, settings.meter);
  follow.checked = settings.line;
  setFocus(settings);
  return settings;
}

const nameChoice = (ids: string[], name: (id: string) => string, many: string) => {
  return ids.length === 1 ? name(ids[0]) : `${ids.length} ${many}`;
};

/** A list in the top bar. It uses the choices once, when it closes. */
function menu(id: string, options: Options, read: () => string[], use: (values: string[]) => void) {
  const panel = find(`#${id}`);
  const button = find(`[popovertarget='${id}']`);
  const choices = pool(panel.querySelector('.chips')!, options, panel.querySelector('p')!,
    'Choose at least one. If you close the list now, your last choice stays.');
  button.style.setProperty('anchor-name', `--${id}`);
  panel.style.setProperty('position-anchor', `--${id}`);
  panel.addEventListener('beforetoggle', event => {
    if (event.newState === 'open') {
      choices.set(read());
      return;
    }
    const values = choices.get();
    if (values.length && values.join() !== read().join()) use(values);
  });
  return {panel, button, choices};
}

const keysMenu = menu('keys-menu', keyOptions, keys.get, values => {
  keys.set(values);
  newPiece();
});
splitKeys(keysMenu.panel);
const metersMenu = menu('meters-menu', meterOptions, meters.get, values => {
  meters.set(values);
  newPiece();
});

function changeScale(change: Partial<ScaleAddress>) {
  asksForPiece = true;
  location.hash = addressOfScales({...readScaleAddress(), at: 0, ...change});
}

const scalesMenu = menu('scales-menu', Object.entries(SCALES).map(([id, s]) => [id, s.name]),
  () => readScaleAddress().scales, values => changeScale({scales: values as ScaleName[]}));
const tonicsMenu = menu('tonics-menu', Object.entries(TONICS),
  () => readScaleAddress().tonics, values => changeScale({tonics: values as Tonic[]}));

quickGrade.addEventListener('change', () => {
  fields.grade.value = quickGrade.value;
  useLevel();
  newPiece();
});
quickBars.addEventListener('change', () => {
  fields.bars.value = quickBars.value;
  newPiece();
});

/** The tempo in use, in quarter notes. The field can hold half-typed text */
let bpm = 0;
/** What the clicks count. The tempo on the screen counts the same */
let click = clickNote(METERS[METER]);

function setTempo(value: number, meter?: string) {
  bpm = value;
  if (meter) click = clickNote(METERS[meter]);
  const {rate} = click;
  const range = {min: Math.ceil(TEMPO.min * rate), max: Math.floor(TEMPO.max * rate), step: Math.max(1, rate)};
  for (const input of [tempo, tempoSlider]) Object.assign(input, range);
  tempoSlider.value = `${Math.round(value * rate)}`;
  showTempo(tempoSlider.value);
}

function showTempo(value: string) {
  tempo.value = value;
  tickNote.textContent = click.sign;
  tickTempo.textContent = value;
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

function describe(focus: Focus, grade: number, instrument: Instrument, chosen?: Backing): string {
  const level = LEVELS[instrument][grade];
  const {name, summary, newKeys} = level;
  const backing = chosen ?? level.backing;
  const chords = backing ? ` ${BACKINGS[backing]}` : '';
  if (isLevelDefault(focus, level)) {
    return `${summary}${chords}${newKeys.length ? ` New keys at this level: ${listKeys(newKeys)}.` : ''}`;
  }
  const names = focus.techniques.filter(t => !(t in ACCOMPANIMENTS)).map(t => nameOf(t, instrument).toLowerCase());
  const list = new Intl.ListFormat('en').format(names);
  const content = names.length > 4 ? `${names.length} techniques` : list || 'plain rhythms';
  if (instrument === 'voice') return `Your mix on ${name}: ${content}.${chords}`;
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

const LAST_MODE = 'last-mode';

/** Selects the instrument in use. After a reload, that is the one last played. */
function showInstrument() {
  const wasScales = recall(LAST_MODE) === 'scales';
  const instrument = getInstrument() ?? (wasScales ? readScaleAddress() : readAddress()).instrument;
  setInstrument(instrument);
  find<HTMLInputElement>(`#instrument [value='${instrument}']`).checked = true;
}

/** Shows the setup screen or the music, and moves focus along when the screen changes. */
function show() {
  const mode = getMode();
  const screen = isHome() ? home : !isSettingUp() ? practice : mode === 'scales' ? scaleSetup : setup;
  const changesScreen = screen.hidden;
  for (const other of [home, setup, scaleSetup, practice]) other.hidden = other !== screen;
  keepAwake(screen === practice);
  cover.hidden = screen === home;
  pieceHead.hidden = controls.hidden = next.hidden = screen !== practice;
  setupHead.hidden = screen === practice;
  document.body.dataset.mode = mode;
  if (screen !== practice) {
    stopCoach();
    setTicking(false);
    cancel.hidden = !pieceAddress() && !history.state?.isFromApp;
    if (changesScreen && screen === scaleSetup) fillScales(readScaleAddress());
    if (changesScreen && screen === setup) fillForms();
    if (screen === home) showInstrument();
    const instrument = getInstrument();
    setupTitle.textContent = `${INSTRUMENTS[instrument]} ${mode === 'scales' ? 'scales' : 'sight-reading'} settings`;
    scrollTo(0, 0);
    (screen === home ? find('#home h1') : setupTitle).focus();
    return;
  }
  next.textContent = mode === 'scales' ? 'Next scale' : 'New piece';
  const music = mode === 'scales' ? showScale() : showPiece();
  store(LAST_MODE, mode);
  tick.ariaLabel = tick.title = music.piece.instrument === 'voice' ? 'Metronome and piano chords' : 'Metronome';
  if (changesScreen || music.id !== shown.id) toTop();
  if (changesScreen) {
    find(asksForPiece ? '#next' : '#open-setup').focus();
  }
  asksForPiece = false;
  draw(music);
  if (isTicking && music.id !== tickedId && !isPlayingAlong()) void startTicking();
}

/** What the music screen needs to know, in both modes */
interface Music extends Pick<Address, 'key' | 'meter' | 'fingers' | 'grade' | 'backing'> {
  piece: Piece;
  /** Tells one piece or scale from the next */
  id: string;
}

function showPiece(): Music {
  const settings = fillForms();
  remember(location.hash);
  title.textContent = `${KEYS[settings.key].name}, ${settings.meter}`;
  const unused = misfits(settings.techniques, settings.meter).map(t => TECHNIQUES[t].toLowerCase());
  about.textContent = describe(settings, settings.grade, settings.instrument, settings.backing);
  if (unused.length) about.append(` Not possible in ${settings.meter}: ${unused.join(', ')}.`);
  const piece = generate(settings);
  const missing = piece.missing.map(t => nameOf(t, piece.instrument).toLowerCase());
  if (missing.length) about.append(` Not in this piece: ${missing.join(', ')}.`);
  if (piece.instrument === 'voice') {
    about.append(' To hear your first note and the chords, press the metronome or "Listen to me".');
  }
  return {...settings, piece, id: location.hash};
}

const LAST_SCALE = 'last-scale';
const readScaleAddress = () => readScales(pieceAddress() || recall(LAST_SCALE).slice(1));

function scaleMusic(address: ScaleAddress, id: string): Music {
  const {instrument, hands, fingers, at} = address;
  const drill = drillsOf(address)[at];
  const piece = writeScale(drill, instrument, hands);
  return {piece, key: keyOf(drill), meter: METER, fingers, grade: 0, id};
}

function showScale(): Music {
  const address = readScaleAddress();
  store(LAST_SCALE, location.hash);
  document.body.dataset.instrument = address.instrument;
  setTempo(address.tempo, METER);
  follow.checked = address.line;
  const drills = drillsOf(address);
  const name = titleOf(drills[address.at], address.instrument);
  title.textContent = name;
  position.textContent = drills.length > 1 ? `${address.at + 1} of ${drills.length}` : '';
  scalesMenu.button.textContent = nameChoice(address.scales, id => SCALES[id as ScaleName].name, 'scales');
  tonicsMenu.button.textContent = nameChoice(address.tonics, id => `Start note ${TONICS[id as Tonic]}`, 'start notes');
  limitTonics(tonicsMenu.panel, address.scales);
  return scaleMusic(address, name);
}

const showNext = () => (getMode() === 'scales' ? nextScale() : newPiece());

function nextScale() {
  const address = readScaleAddress();
  const at = (address.at + 1) % drillsOf(address).length;
  if (at !== address.at) {
    asksForPiece = true;
    location.hash = addressOfScales({...address, at});
    return;
  }
  toTop();
  if (find('#listen').ariaPressed === 'true') find('#again').click();
  else if (isTicking) void startTicking();
}

let drawnAt = {width: 0, height: 0};

let tune: TuneObject;

let shown = {id: ''} as Music;

function draw(music: Music) {
  shown = music;
  const {piece, grade} = music;
  lay(music);
  const steps = stepsOf(piece);
  const isVoice = piece.instrument === 'voice';
  showSheet({
    steps: steps.map(step => step.pitches),
    ticks: steps.map(step => step.t),
    ...playedNotes(tune, steps),
    // A voice slides into its notes, so a singer gets the room of a beginner.
    leeway: leewayOf(isVoice ? 0 : grade),
    useFlats: piece.key.fifths < 0,
    isVoice,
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

const prefersStill = matchMedia('(prefers-reduced-motion: reduce)');

/** What moves the music. On a small screen that is the whole page, so that the controls make room */
const scroller = () => (getComputedStyle(frame).overflowY === 'auto' ? frame : document.scrollingElement!);

function toTop() {
  scrollTo(0, 0);
  frame.scrollTo(0, 0);
}

/** The part of the screen that shows music, from top to bottom */
function view(): {top: number; bottom: number} {
  if (scroller() === frame) return frame.getBoundingClientRect();
  const isFloating = getComputedStyle(next).position === 'fixed';
  return {top: 0, bottom: isFloating ? next.getBoundingClientRect().top : innerHeight};
}

/** Keeps the line of a note and the one after it in view, so that the player can always read ahead */
function reveal(shape: Element) {
  const lines = [...sheet.children];
  const at = lines.findIndex(line => line.contains(shape));
  const {top, bottom} = view();
  const start = lines[at].getBoundingClientRect().top;
  const end = (lines[at + 1] ?? lines[at]).getBoundingClientRect().bottom;
  if (start < top - 1 || end > bottom + 1) glide(start - top);
}

function glide(distance: number) {
  scroller().scrollBy({top: distance, behavior: prefersStill.matches ? 'instant' : 'smooth'});
}

/** Draws the music at the size that fits the screen. */
function lay({piece, key, meter, fingers}: Music) {
  drawnAt = {width: innerWidth, height: innerHeight};
  const below = parseFloat(getComputedStyle(card).paddingBottom)
    + parseFloat(getComputedStyle(card.parentElement!).paddingBottom);
  marks.hidden = piece.instrument !== 'guitar' || !fingers;
  const room = innerHeight - (frame.getBoundingClientRect().top + scrollY) - below - foot.offsetHeight;
  const width = sheet.clientWidth;
  const {barsPerLine, scale} = fitSheet(piece, width, room);
  const abc = toAbc(piece, key, meter, {barsPerLine, fingers});
  const render = (size: number, oneSvgPerLine = false) => {
    const side = 4;
    const options = {
      responsive: 'resize',
      oneSvgPerLine,
      staffwidth: width / size - side * 2,
      // Room for a sign above the highest finger number.
      paddingtop: 12, paddingbottom: 0, paddingleft: side, paddingright: side,
    } as const;
    [tune] = abcjs.renderAbc(sheet, abc, options);
    return sheet.querySelector('svg')!.viewBox.baseVal.height * size;
  };
  const height = render(scale);
  // High and low notes make some pieces taller than estimated.
  if (height <= room) return;
  const smaller = (scale * room) / height;
  if (smaller >= READABLE || height < room * 1.25) {
    render(smaller);
    return;
  }
  render(scale, true);
}

// Page-turn pedals send these keys.
const TURNS: Record<string, number> = {ArrowRight: 1, PageDown: 1, ArrowLeft: -1, PageUp: -1};

addEventListener('keydown', event => {
  const turn = TURNS[event.key];
  const isBusy = (event.target as HTMLElement).closest?.('select, input, [popover]');
  if (!turn || practice.hidden || isBusy || event.ctrlKey || event.metaKey || event.altKey) return;
  event.preventDefault();
  const {top, bottom} = view();
  const lines = [...sheet.children].map(line => line.getBoundingClientRect());
  // The line that the edge of the screen cuts off comes next, so no line is skipped or split.
  const after = lines.find(line => line.bottom > bottom + 1 && line.top > top + 1);
  const before = lines.findLast(line => line.top < top - 1 && line.bottom < bottom - 1);
  if (turn > 0 && after) glide(after.top - top);
  if (turn < 0 && before) glide(before.bottom - bottom);
});

/** Phone browsers change height as their toolbars hide. Redrawing then would move the music during play. */
function redrawIfResized() {
  const isSameSpace = innerWidth === drawnAt.width && Math.abs(innerHeight - drawnAt.height) < 120;
  if (!isSameSpace) redraw();
}

function redraw() {
  if (practice.hidden) return;
  draw(shown);
}

next.addEventListener('click', showNext);
setup.addEventListener('submit', event => {
  event.preventDefault();
  newPiece();
});

/** A new level brings its own techniques, unless the player has made a mix. The left-hand choice stays. */
function useLevel() {
  setTempo(getLevel().tempo);
  setFocus(isMix ? getFocus() : {...getLevel(), texture: fields.texture.value as Texture});
}

find('#instrument').addEventListener('change', event => {
  setInstrument((event.target as HTMLInputElement).value as Instrument);
});

/** Opens the settings of a mode, filled in with the last choices */
function openMode(mode: Mode) {
  const instrument = getInstrument();
  const last = recall(mode === 'scales' ? LAST_SCALE : `last-piece-${instrument}`).slice(1);
  const source = new URLSearchParams(last || {mode});
  source.set('instrument', instrument);
  goToSetup(`${source}`);
}

setup.addEventListener('change', event => {
  if (event.target === fields.grade) useLevel();
  else setFocus(getFocus());
});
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

const INFO_ICON = `<svg viewBox="0 0 20 20" width="22" height="22" aria-hidden="true">
  <circle cx="10" cy="10" r="8.25" fill="none" stroke="currentColor" stroke-width="1.5" />
  <path d="M10 9v5" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" />
  <circle cx="10" cy="6.25" r="1.1" fill="currentColor" />
</svg>`;

document.querySelectorAll<HTMLElement>('.info').forEach((info, i) => {
  const button = info.querySelector('button')!;
  const tip = info.querySelector<HTMLElement>('[popover]')!;
  button.innerHTML = INFO_ICON;
  button.style.setProperty('anchor-name', `--info-${i}`);
  tip.style.setProperty('position-anchor', `--info-${i}`);
  info.addEventListener('pointerenter', event => {
    if (event.pointerType === 'mouse') tip.showPopover();
  });
  info.addEventListener('pointerleave', event => {
    if (event.pointerType === 'mouse') tip.hidePopover();
  });
  // A mouse has already opened the text, so its click must not close it.
  info.addEventListener('click', event => {
    if ((event as PointerEvent).pointerType === 'mouse') event.preventDefault();
  });
});

find('#open-setup').addEventListener('click', () => goToSetup());
cancel.addEventListener('click', () => {
  if (history.state?.isFromApp) history.back();
  else location.replace('#' + pieceAddress());
});

find('#to-home').addEventListener('click', () => (location.hash = HOME));
find('#to-reading').addEventListener('click', () => openMode('reading'));
find('#to-scales').addEventListener('click', () => openMode('scales'));
const fillScales = initScales(changeScale);

const metronome = new Metronome((beat, isCountIn) => (count.textContent = isCountIn ? `${beat + 1}` : ''));
/** The piece the count-in was for. A new piece gets its own count-in. */
let tickedId = '';
/** The player turned the metronome on. Playing along also counts in with it, without this */
let isTicking = false;
/** When the first beat after the player's own count-in sounds, on the audio clock */
let lineStart: number | null = null;

function gaps() {
  return clickGaps(METERS[shown.meter], bpm);
}

let stopChords = () => {};

const chimes = () => {
  const backing = shown.backing ?? LEVELS[shown.piece.instrument][shown.grade].backing;
  return backing ? backingOf(shown.piece, backing) : [];
};

/** What a singer hears before the first beat */
const leadIn = () => chimes().filter(c => c.t < 0);

const isWaiting = () => isAtOwnPace() && find('#listen').ariaPressed === 'true';

const countInBars = () => (shown.piece.instrument === 'voice' ? leadBars(METERS[shown.meter]) : 1);

/**
 * Counts in, and plays the chords of a sung piece. Only the lead-in sounds where the music waits for the singer
 * @returns the time of the first beat after the count-in, or null when stopped first
 */
async function startClicks(beats: number[], run?: Run): Promise<number | null> {
  stopChords();
  const chords = isWaiting() ? leadIn() : chimes();
  prepare(chords);
  const countIn = countInBars();
  const first = await metronome.start(beats, {...run, countIn});
  if (first === null) return null;
  const start = first + countIn * sum(beats);
  // A lead-in can have started since.
  stopChords();
  if (chords.length) stopChords = playChords(chords, start, 60 / bpm / QUARTER);
  return start;
}

function stopClicks() {
  metronome.stop();
  stopChords();
}

async function startTicking() {
  tickedId = shown.id;
  stopLine();
  const beats = gaps();
  const {instrument, bars} = shown.piece;
  // A singer needs no clicks once the chords are over.
  const isEnding = instrument === 'voice' && !isWaiting();
  const start = await startClicks(beats, isEnding ? {
    clicks: beats.length * (bars.length + countInBars()),
    onEnd: () => setTicking(false),
  } : {});
  if (start === null) return;
  lineStart = start;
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
  else stopClicks();
  if (!isOn) stopLine();
  tick.ariaPressed = `${isOn}`;
  if (!isPlayingAlong()) count.textContent = '';
}

tick.addEventListener('click', () => setTicking(!isTicking));

/** Keeps the tempo and the moving line in the address */
function saveSound() {
  const isScales = getMode() === 'scales';
  const hash = isScales ? addressOfScales({...readScaleAddress(), tempo: bpm, line: follow.checked})
    : address(readAddress());
  history.replaceState(history.state, '', hash);
  if (isScales) store(LAST_SCALE, hash);
  else remember(hash);
}

// Not through the hash, since a redraw would also reset the notes the coach has heard.
function changeTempo(text: string) {
  const value = toTempo(text, click.rate) ?? bpm;
  const isSame = value === bpm;
  setTempo(value);
  if (isSame) return;
  saveSound();
  stopPlayAlong();
  // A new count-in, so that the line keeps time with the new tempo.
  if (isTicking) void startTicking();
}

tempo.addEventListener('change', () => changeTempo(tempo.value));
for (const [id, turn] of [['#slower', -1], ['#faster', 1]] as const) {
  find(id).addEventListener('click', () => changeTempo(`${Number(tempoSlider.value) + turn * Number(tempo.step)}`));
}
// A drag only shows the number, since each new tempo starts the count-in again.
tempoSlider.addEventListener('input', () => showTempo(tempoSlider.value));
tempoSlider.addEventListener('change', () => changeTempo(tempoSlider.value));
follow.addEventListener('change', () => {
  saveSound();
  moveWithClicks(follow.checked ? lineStart : null);
});
find('#again').addEventListener('click', () => {
  if (isTicking && isAtOwnPace()) void startTicking();
});

initCoach(redraw, {
  tempo: () => bpm,
  countIn() {
    stopLine();
    tickedId = shown.id;
    return startClicks(gaps(), {isQuiet: !isTicking});
  },
  clicks(clicks, gap) {
    stopLine();
    stopChords();
    return metronome.start([gap, gap, gap, gap], {clicks});
  },
  giveKey() {
    stopChords();
    // Singers at their own pace can take longer than the clock.
    metronome.left = Infinity;
    const chords = leadIn();
    const tick = 60 / bpm / QUARTER;
    if (chords.length) stopChords = playChords(chords, audioContext().currentTime - chords[0].t * tick, tick);
  },
  // The player's own metronome goes on, with a new count-in. For a singer, that would play the piece again.
  stop(isFinished) {
    count.textContent = '';
    if (isFinished && shown.piece.instrument === 'voice') setTicking(false);
    else if (isTicking) void startTicking();
    else stopClicks();
  },
}, showNext);
addEventListener('hashchange', show);
addEventListener('resize', () => requestAnimationFrame(redrawIfResized));

show();
