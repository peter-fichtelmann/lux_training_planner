import { useMemo, useState } from 'react';
import type { Tag } from '../../shared/constants.ts';
import { playersText } from '../../shared/players.ts';
import { possibleTags, textItem, toItem } from '../../shared/plan.ts';
import type { Exercise, PlanItem } from '../../shared/schemas.ts';
import { useI18n } from '../i18n/index.tsx';
import { useData } from '../lib/data.tsx';
import { range } from '../lib/format.ts';
import { Dialog } from './Dialog.tsx';
import { Chips, Field } from './Fields.tsx';
import { Complexity, Flames } from './Scale.tsx';

export function filterExercises(exercises: Exercise[], query: string, tags: readonly Tag[]) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return exercises.filter((e) => {
    const text = `${e.name} ${e.description}`.toLowerCase();
    return words.every((word) => text.includes(word)) && tags.every((tag) => possibleTags(e).includes(tag));
  });
}

export function ExercisePicker({
  initialTags = [],
  onPick,
  onClose,
}: {
  initialTags?: Tag[];
  onPick: (item: PlanItem, exercise: Exercise | null) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const { exercises, tags: allTags, tagLabel } = useData();
  const [query, setQuery] = useState('');
  const [tags, setTags] = useState<Tag[]>(initialTags);
  const [text, setText] = useState('');
  const matches = useMemo(() => filterExercises(exercises, query, tags), [exercises, query, tags]);

  return (
    <Dialog title={t.plan.pickExercise} onClose={onClose}>
      <form
        className="inline-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (text.trim()) onPick(textItem(text.trim()), null);
        }}
      >
        <Field label={t.plan.freeText}>
          <input value={text} maxLength={200} placeholder={t.plan.freeTextHint} onChange={(e) => setText(e.target.value)} />
        </Field>
        <button className="button" disabled={!text.trim()}>
          {t.add}
        </button>
      </form>
      <Field label={t.exercise.search}>
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} />
      </Field>
      <Chips options={allTags} selected={tags} onChange={setTags} label={t.exercise.filterTags} text={tagLabel} />
      <ul className="picker-list">
        {matches.map((exercise) => (
          <li key={exercise.id}>
            <button type="button" onClick={() => onPick(toItem(exercise), exercise)}>
              <strong>{exercise.name}</strong>
              <span className="meta">
                <Flames min={exercise.intensityMin} max={exercise.intensityMax} />
                <Complexity level={exercise.complexity} />
                <span>{t.minutes(range(exercise.minutesMin, exercise.minutesMax))}</span>
                <span>{t.people(playersText(exercise))}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {matches.length === 0 && <p className="hint">{t.exercise.none}</p>}
    </Dialog>
  );
}
