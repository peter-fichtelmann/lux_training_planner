import { useState } from 'react';
import { activeFilters, NO_FILTER, type ExerciseFilter } from '../../shared/exerciseFilter.ts';
import { materialLabel } from '../../shared/materials.ts';
import { useI18n } from '../i18n/index.tsx';
import { useData } from '../lib/data.tsx';
import { Chips, Field } from './Fields.tsx';
import { Icon } from './Icon.tsx';

const LEVELS = ['1', '2', '3', '4', '5'];

/** The less frequent filters, folded away until needed. */
export function ExerciseFilters({ filter, onChange }: { filter: ExerciseFilter; onChange: (filter: ExerciseFilter) => void }) {
  const { t, lang } = useI18n();
  const { exercises, materials } = useData();
  const [open, setOpen] = useState(false);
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
          <button type="button" className="text-button" onClick={() => onChange(NO_FILTER)}>
            {t.filter.reset}
          </button>
        )}
      </div>
      {open && (
        <div className="filter-panel">
          <div className="field-pair">
            {person(t.filter.createdBy, 'createdBy')}
            {person(t.filter.updatedBy, 'updatedBy')}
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
