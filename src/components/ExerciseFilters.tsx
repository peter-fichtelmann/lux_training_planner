import { useState } from 'react';
import { activeFilters, NO_FILTER, type ExerciseFilter, type PlayersMode } from '../../shared/exerciseFilter.ts';
import { materialLabel } from '../../shared/materials.ts';
import { parsePlayersList, playersStepOf } from '../../shared/players.ts';
import { useI18n } from '../i18n/index.tsx';
import { useData } from '../lib/data.tsx';
import { Chips, Field, NumberInput } from './Fields.tsx';
import { Icon } from './Icon.tsx';

const LEVELS = ['1', '2', '3', '4', '5'];

/** The less frequent filters, folded away until needed. */
export function ExerciseFilters({ filter, onChange }: { filter: ExerciseFilter; onChange: (filter: ExerciseFilter) => void }) {
  const { t, lang } = useI18n();
  const { exercises, materials } = useData();
  const [open, setOpen] = useState(false);
  const [listText, setListText] = useState('');
  const active = activeFilters(filter);
  const patch = (change: Partial<ExerciseFilter>) => onChange({ ...filter, ...change });

  const person = (label: string, key: 'createdBy' | 'updatedBy') => {
    const names = new Set(exercises.map((e) => e[key]).filter(Boolean));
    if (filter[key]) names.add(filter[key]);
    return (
      <Field label={label}>
        <select value={filter[key]} onChange={(e) => patch({ [key]: e.target.value })}>
          <option value="">{t.filter.anyone}</option>
          {[...names].sort((a, b) => a.localeCompare(b, lang)).map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
      </Field>
    );
  };
  const levels = (label: string, key: 'intensity' | 'complexity') => (
    <div className="field">
      <span className="field-label">{label}</span>
      <Chips options={LEVELS} selected={filter[key].map(String)} onChange={(next) => patch({ [key]: next.map(Number) })} label={label} text={(level) => level} />
    </div>
  );
  const steps = new Set([2, 3, 4, 5, 6, ...exercises.map((e) => playersStepOf(e) ?? 1)]);
  steps.delete(1);

  // Materials that were removed from the pool can still be on cards.
  const names = [...new Set([...materials, ...exercises.flatMap((e) => e.materials.map((m) => m.name)), ...filter.materials])];

  return (
    <div className="more-filters">
      <div className="button-row">
        <button type="button" className="button" aria-expanded={open} onClick={() => setOpen(!open)}>
          {active > 0 ? t.filter.moreActive(active) : t.filter.more}
          <Icon name={open ? 'up' : 'down'} />
        </button>
        {active > 0 && (
          <button type="button" className="text-button" onClick={() => {
              onChange(NO_FILTER);
              setListText('');
            }}>
            {t.filter.reset}
          </button>
        )}
      </div>
      {open && (
        <div className="filter-panel">
          <div className="field-pair">
            {person(t.filter.createdBy, 'createdBy')}
            {person(t.filter.updatedBy, 'updatedBy')}
            <div className="field">
              <span className="field-label">{t.exercise.players}</span>
              <span className="range">
                <select
                  className="mode"
                  aria-label={t.filter.players}
                  value={filter.playersMode}
                  onChange={(e) => patch({ playersMode: e.target.value as PlayersMode })}
                >
                  {(['any', 'exactly', 'more', 'less', 'list'] as const).map((mode) => (
                    <option key={mode} value={mode}>
                      {t.filter.playersModes[mode]}
                    </option>
                  ))}
                </select>
                {filter.playersMode === 'list' ? (
                  <input
                    className="list"
                    aria-label={t.filter.playersModes.list}
                    placeholder="8, 10, 11"
                    value={listText}
                    onChange={(e) => {
                      setListText(e.target.value);
                      patch({ playersList: parsePlayersList(e.target.value) });
                    }}
                  />
                ) : (
                  filter.playersMode !== 'any' && (
                    <NumberInput label={t.filter.playersValue} value={filter.playersValue} min={1} max={99} onChange={(playersValue) => patch({ playersValue })} />
                  )
                )}
              </span>
              {filter.playersMode !== 'any' && <span className="hint">{t.filter.playersHints[filter.playersMode]}</span>}
            </div>
            <Field label={t.filter.steps}>
              <select value={filter.playersStep} onChange={(e) => patch({ playersStep: Number(e.target.value) })}>
                <option value={0}>{t.planner.any}</option>
                {[...steps].sort((a, b) => a - b).map((step) => (
                  <option key={step} value={step}>
                    {t.filter.everyStep(step)}
                  </option>
                ))}
              </select>
            </Field>
            {levels(t.exercise.intensity, 'intensity')}
            {levels(t.exercise.complexity, 'complexity')}
          </div>
          <div className="field">
            <span className="field-label">{t.exercise.materials}</span>
            <Chips options={names} selected={filter.materials} onChange={(next) => patch({ materials: next })} label={t.exercise.materials} text={(name) => materialLabel(name, lang)} />
          </div>
        </div>
      )}
    </div>
  );
}
