import { useMemo, useState } from 'react';
import type { Tag } from '../../shared/constants.ts';
import { matchesFilter, NO_FILTER } from '../../shared/exerciseFilter.ts';
import { playersText } from '../../shared/players.ts';
import type { Exercise } from '../../shared/schemas.ts';
import { ExerciseFilters } from '../components/ExerciseFilters.tsx';
import { ExerciseForm } from '../components/ExerciseForm.tsx';
import { filterExercises } from '../components/ExercisePicker.tsx';
import { Chips, TagList } from '../components/Fields.tsx';
import { Icon } from '../components/Icon.tsx';
import { MaterialPoolDialog } from '../components/MaterialPool.tsx';
import { TagPoolDialog } from '../components/TagPool.tsx';
import { Complexity, Flames } from '../components/Scale.tsx';
import { useI18n } from '../i18n/index.tsx';
import { materialText } from '../lib/materialText.ts';
import { useData } from '../lib/data.tsx';
import { range } from '../lib/format.ts';

export function ExercisesPage() {
  const { t } = useI18n();
  const { exercises, tags: allTags, tagLabel } = useData();
  const [query, setQuery] = useState('');
  const [tags, setTags] = useState<Tag[]>([]);
  const [filter, setFilter] = useState(NO_FILTER);
  const [onlyReview, setOnlyReview] = useState(false);
  const [showPool, setShowPool] = useState(false);
  const [showTags, setShowTags] = useState(false);
  const [editing, setEditing] = useState<Exercise | 'new' | null>(null);

  const review = exercises.filter((e) => e.needsReview).length;
  const shown = useMemo(
    () => filterExercises(exercises, query, tags.filter((tag) => allTags.includes(tag))).filter((e) => (!onlyReview || e.needsReview) && matchesFilter(e, filter)),
    [exercises, allTags, query, tags, onlyReview, filter],
  );

  return (
    <div className="page">
      <div className="page-title">
        <h1>{t.nav.exercises}</h1>
        <div className="button-row">
          <button type="button" className="button" onClick={() => setShowTags(true)}>
            {t.tagPool.manage}
          </button>
          <button type="button" className="button" onClick={() => setShowPool(true)}>
            {t.materials.manage}
          </button>
          <button type="button" className="button button-primary" onClick={() => setEditing('new')}>
            <Icon name="plus" /> {t.exercise.new}
          </button>
        </div>
      </div>

      <div className="filters">
        <input type="search" aria-label={t.exercise.search} placeholder={t.exercise.search} value={query} onChange={(e) => setQuery(e.target.value)} />
        <Chips options={allTags} selected={tags.filter((tag) => allTags.includes(tag))} onChange={setTags} label={t.exercise.filterTags} text={tagLabel} />
        <ExerciseFilters filter={filter} onChange={setFilter} />
        {(review > 0 || onlyReview) && (
          <button type="button" className="chip chip-review" aria-pressed={onlyReview} onClick={() => setOnlyReview(!onlyReview)}>
            {t.exercise.onlyReview(review)}
          </button>
        )}
      </div>

      <p className="hint">{t.exercise.count(shown.length)}</p>
      {shown.length === 0 && <p className="empty">{exercises.length === 0 ? t.exercise.empty : t.exercise.none}</p>}

      <ul className="cards">
        {shown.map((exercise) => (
          <li key={exercise.id}>
            <ExerciseCard exercise={exercise} onEdit={() => setEditing(exercise)} />
          </li>
        ))}
      </ul>

      {showTags && <TagPoolDialog onClose={() => setShowTags(false)} />}
      {showPool && <MaterialPoolDialog onClose={() => setShowPool(false)} />}
      {editing && <ExerciseForm exercise={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function ExerciseCard({ exercise: e, onEdit }: { exercise: Exercise; onEdit: () => void }) {
  const { t, lang } = useI18n();
  return (
    <article className="card">
      <header>
        <h2>
          <button type="button" onClick={onEdit}>
            {e.name}
          </button>
        </h2>
        {e.needsReview && <span className="badge">{t.exercise.review}</span>}
      </header>
      <dl className="card-facts">
        <div>
          <dt>{t.exercise.intensity}</dt>
          <dd>
            <Flames min={e.intensityMin} max={e.intensityMax} />
          </dd>
        </div>
        <div>
          <dt>{t.exercise.complexity}</dt>
          <dd>
            <Complexity level={e.complexity} />
          </dd>
        </div>
        <div>
          <dt>{t.exercise.players}</dt>
          <dd>{playersText(e)}</dd>
        </div>
        <div>
          <dt>{t.plan.duration}</dt>
          <dd>{t.minutes(range(e.minutesMin, e.minutesMax))}</dd>
        </div>
      </dl>
      <p className={e.description ? 'description' : 'hint'}>{e.description || t.exercise.noDescription}</p>
      <p className="card-materials">
        {e.materials.length === 0
          ? t.exercise.noMaterials
          : e.materials
              .map((m) => materialText(m, lang, t))
              .join(' · ')}
      </p>
      <TagList tags={e.tags} optional={e.optionalTags} />
      <p className="card-people">{t.filter.people(e.createdBy || '–', e.updatedBy)}</p>
    </article>
  );
}
