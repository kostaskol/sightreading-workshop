import {choice, find, pool, type Options} from './form.ts';
import {INSTRUMENTS, type Instrument} from './grades.ts';
import {toTempo} from './metronome.ts';
import {
  drillsOf, HANDS, hasKey, SCALES, SHAPES, TONICS, type Choices, type Hands, type ScaleName, type Tonic,
} from './scales.ts';

export interface ScaleAddress extends Choices {
  fingers: boolean;
  tempo: number;
  line: boolean;
  /** Which of the chosen scales is showing, from 0 */
  at: number;
}

const TEMPO = 60;

/** Start notes that can be written in at least one of the scales */
const tonicsFor = (scales: ScaleName[]) => {
  return (Object.keys(TONICS) as Tonic[]).filter(tonic => scales.some(scale => hasKey({scale, tonic})));
};

/** Reads the scale choices from an address. Unknown values fall back to the defaults */
export function readScales(source: string): ScaleAddress {
  const params = new URLSearchParams(source);
  const readPool = (name: string, known: string[], fallback: string) => {
    const chosen = params.get(name)?.split(',') ?? [];
    const values = known.filter(value => chosen.includes(value));
    return values.length ? values : [fallback];
  };
  const readOne = <T extends string>(name: string, known: Record<T, string>, fallback: T): T => {
    const value = params.get(name) ?? '';
    return Object.hasOwn(known, value) ? value as T : fallback;
  };
  const scales = readPool('scales', Object.keys(SCALES), 'major') as ScaleName[];
  const choices: Choices = {
    instrument: readOne<Instrument>('instrument', INSTRUMENTS, 'piano'),
    scales,
    tonics: readPool('tonics', tonicsFor(scales), 'C') as Tonic[],
    shapes: readPool('shapes', SHAPES.map(String), '1').map(Number),
    hands: readOne<Hands>('hands', HANDS, 'right'),
  };
  const at = Number(params.get('at'));
  return {
    ...choices,
    fingers: params.get('fingers') !== 'off',
    tempo: toTempo(params.get('tempo')) ?? TEMPO,
    line: params.get('line') === 'on',
    at: Number.isInteger(at) && at >= 0 && at < drillsOf(choices).length ? at : 0,
  };
}

export function addressOfScales({instrument, scales, tonics, shapes, hands, fingers, tempo, line, at}: ScaleAddress) {
  return '#' + new URLSearchParams({
    mode: 'scales',
    instrument,
    scales: scales.join(),
    tonics: tonics.join(),
    shapes: shapes.join(),
    hands,
    fingers: fingers ? 'on' : 'off',
    ...(tempo !== TEMPO && {tempo: `${tempo}`}),
    ...(line && {line: 'on'}),
    at: `${at}`,
  });
}

type FormChoices = Choices & Pick<ScaleAddress, 'fingers'>;

/**
 * Builds the setup form
 * @param onStart gets the choices when the player starts
 * @returns puts choices into the form
 */
export function initScales(onStart: (choices: FormChoices) => void): (choices: FormChoices) => void {
  const form = find<HTMLFormElement>('#scale-setup');
  const fields = form.elements as unknown as {
    'scale-instrument': RadioNodeList; hands: RadioNodeList; fingers: HTMLInputElement;
  };
  const radios = (list: HTMLElement, name: string, options: Record<string, string>) => {
    list.append(...Object.entries(options).map(([value, text]) => {
      const {box, label} = choice('radio', value, text);
      box.name = name;
      return label;
    }));
  };
  const boxes = (id: string, options: Options, message: string) => pool(find(id), options, find(`${id}-help`), message);
  radios(find('#scale-instruments'), 'scale-instrument', INSTRUMENTS);
  radios(find('#hands'), 'hands', HANDS);
  const scales = boxes('#scales', Object.entries(SCALES).map(([id, s]) => [id, s.name]), 'Choose at least one scale.');
  const tonics = boxes('#tonics', Object.entries(TONICS), 'Choose at least one start note.');
  const shapes = boxes('#shapes', SHAPES.map(n => [`${n}`, `Shape ${n}`]), 'Choose at least one shape.');

  const limitTonics = () => {
    const chosen = scales.get() as ScaleName[];
    const possible: string[] = tonicsFor(chosen);
    for (const box of document.querySelectorAll<HTMLInputElement>('#tonics input')) {
      box.disabled = chosen.length > 0 && !possible.includes(box.value);
    }
    if (chosen.length) tonics.set(tonics.get().filter(tonic => possible.includes(tonic)));
  };
  find('#scales').addEventListener('change', limitTonics);

  const setInstrument = (instrument: string) => {
    document.body.dataset.instrument = instrument;
    // A hidden box that is not valid would stop the form with no message.
    for (const box of document.querySelectorAll<HTMLInputElement>('#shapes input')) {
      box.disabled = instrument !== 'guitar';
    }
  };
  find('#scale-instruments').addEventListener('change', () => setInstrument(fields['scale-instrument'].value));
  form.addEventListener('submit', event => {
    event.preventDefault();
    const chosen = shapes.get().map(Number);
    onStart({
      instrument: fields['scale-instrument'].value as Instrument,
      scales: scales.get() as ScaleName[],
      tonics: tonics.get() as Tonic[],
      shapes: chosen.length ? chosen : [1],
      hands: fields.hands.value as Hands,
      fingers: fields.fingers.checked,
    });
  });
  return choices => {
    fields['scale-instrument'].value = choices.instrument;
    fields.hands.value = choices.hands;
    fields.fingers.checked = choices.fingers;
    scales.set(choices.scales);
    tonics.set(choices.tonics);
    limitTonics();
    shapes.set(choices.shapes.map(String));
    setInstrument(choices.instrument);
  };
}
