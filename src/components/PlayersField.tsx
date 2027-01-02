import { useState } from 'react';
import { parsePlayersList, playersText } from '../../shared/players.ts';
import type { ExerciseInput } from '../../shared/schemas.ts';
import { useI18n } from '../i18n/index.tsx';
import { NumberInput } from './Fields.tsx';

type Mode = 'range' | 'step' | 'list';

/** Participants as a range, as every n-th number, or as single numbers. */
export function PlayersField({
  form,
  onChange,
  onListMode,
}: {
  form: ExerciseInput;
  onChange: (patch: Partial<ExerciseInput>) => void;
  /** Tells the form whether an empty list is a mistake. */
  onListMode: (on: boolean) => void;
}) {
  const { t } = useI18n();
  const [mode, setMode] = useState<Mode>(
    form.playersList?.length ? 'list' : (form.playersStep ?? 1) > 1 ? 'step' : 'range',
  );
  const [text, setText] = useState(form.playersList?.join(', ') ?? '');
  const setList = (value: string) => {
    setText(value);
    const list = parsePlayersList(value);
    onChange(
      list.length > 0
        ? { playersList: list, playersMin: list[0]!, playersMax: list.at(-1)! }
        : { playersList: [] },
    );
  };
  const change = (next: Mode) => {
    setMode(next);
    onListMode(next === 'list');
    if (next === 'range') onChange({ playersStep: 1, playersList: [] });
    if (next === 'step') onChange({ playersStep: 4, playersList: [] });
    if (next === 'list') {
      onChange({ playersStep: 1 });
      setList(text);
    }
  };

  return (
    <div className="field">
      <span className="field-label">{t.exercise.players}</span>
      <span className="range">
        <select className="mode" aria-label={t.exercise.playersMode} value={mode} onChange={(e) => change(e.target.value as Mode)}>
          <option value="range">{t.exercise.modeRange}</option>
          <option value="step">{t.exercise.modeStep}</option>
          <option value="list">{t.exercise.modeList}</option>
        </select>
        {mode === 'list' ? (
          <input
            className="list"
            aria-label={t.exercise.modeList}
            placeholder="8, 10, 11"
            value={text}
            onChange={(e) => setList(e.target.value)}
            onBlur={() => setText(parsePlayersList(text).join(', '))}
          />
        ) : (
          <>
            {mode === 'step' && (
              <>
                {t.exercise.every}
                <NumberInput label={t.exercise.every} value={form.playersStep ?? 1} min={2} max={50} onChange={(playersStep) => onChange({ playersStep })} />
                {t.from}
              </>
            )}
            <NumberInput label={`${t.exercise.players} ${t.from}`} value={form.playersMin} min={1} max={99} onChange={(playersMin) => onChange({ playersMin })} />
            {t.to}
            <NumberInput label={`${t.exercise.players} ${t.to}`} value={form.playersMax} min={1} max={99} onChange={(playersMax) => onChange({ playersMax })} />
          </>
        )}
      </span>
      {mode === 'step' && form.playersMin <= form.playersMax && <strong>{playersText(form)}</strong>}
      <span className="hint">{t.exercise.playersHint}</span>
    </div>
  );
}
