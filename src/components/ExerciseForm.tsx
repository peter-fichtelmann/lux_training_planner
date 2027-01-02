import { useState } from 'react';
import { CONTACT_TAG } from '../../shared/constants.ts';
import { materialLabel } from '../../shared/materials.ts';
import type { Exercise, ExerciseInput, MaterialEntry } from '../../shared/schemas.ts';
import { useI18n } from '../i18n/index.tsx';
import { api, errorText } from '../lib/api.ts';
import { useData } from '../lib/data.tsx';
import { Dialog } from './Dialog.tsx';
import { Chips, Field, NumberInput } from './Fields.tsx';
import { Icon, IconButton } from './Icon.tsx';
import { NewMaterial } from './MaterialPool.tsx';
import { PlayersField } from './PlayersField.tsx';
import { Complexity, Flames } from './Scale.tsx';

const EMPTY: ExerciseInput = {
  name: '',
  description: '',
  materials: [],
  intensityMin: 2,
  intensityMax: 3,
  complexity: 2,
  playersMin: 4,
  playersMax: 30,
  minutesMin: 10,
  minutesMax: 15,
  tags: [],
};
const LEVELS = [1, 2, 3, 4, 5];

export function ExerciseForm({ exercise, onClose }: { exercise: Exercise | null; onClose: () => void }) {
  const { t } = useI18n();
  const { reload, notify, tags, tagLabel } = useData();
  const [form, setForm] = useState<ExerciseInput>(() => {
    if (!exercise) return EMPTY;
    const { id: _id, version: _v, updatedAt: _at, updatedBy: _by, createdBy: _creator, needsReview: _r, ...input } = exercise;
    return input;
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [listMode, setListMode] = useState((exercise?.playersList?.length ?? 0) > 0);
  const patch = (change: Partial<ExerciseInput>) => setForm((current) => ({ ...current, ...change }));

  const finish = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      await reload();
      onClose();
      return true;
    } catch (failure) {
      setError(errorText(failure, t));
      setBusy(false);
      return false;
    }
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!form.name.trim()) return setError(t.exercise.nameError);
    if (form.playersMin > form.playersMax || form.minutesMin > form.minutesMax)
      return setError(t.exercise.rangeError);
    if (listMode && !form.playersList?.length) return setError(t.exercise.listError);
    const known = (list: string[] = []) => list.filter((tag) => tags.includes(tag));
    const input = { ...form, tags: known(form.tags), optionalTags: known(form.optionalTags), materials: form.materials.filter((m) => m.name.trim()) };
    if (await finish(() => (exercise ? api.exercises.update(exercise, input) : api.exercises.create(input))))
      notify(t.saved);
  };

  const level = (label: string, value: number, onChange: (value: number) => void) => (
    <select aria-label={label} value={value} onChange={(e) => onChange(Number(e.target.value))}>
      {LEVELS.map((n) => (
        <option key={n}>{n}</option>
      ))}
    </select>
  );

  return (
    <Dialog title={exercise ? t.exercise.editTitle : t.exercise.new} onClose={onClose}>
      <form onSubmit={submit} className="form" noValidate>
        {exercise?.needsReview && <p className="info-box">{t.exercise.reviewHint}</p>}
        <Field label={t.exercise.name}>
          <input value={form.name} maxLength={120} onChange={(e) => patch({ name: e.target.value })} />
        </Field>
        <Field label={t.exercise.description}>
          <textarea rows={4} value={form.description} maxLength={5000} onChange={(e) => patch({ description: e.target.value })} />
        </Field>

        <div className="field">
          <span className="field-label">{t.exercise.tags}</span>
          <span className="hint">{t.exercise.tagsAlways}</span>
          <Chips
            options={tags}
            selected={form.tags}
            onChange={(selected) => patch({ tags: selected, optionalTags: form.optionalTags?.filter((tag) => !selected.includes(tag)) })}
            label={t.exercise.tagsAlways}
            text={tagLabel}
          />
          <span className="hint">{t.exercise.tagsOptional}</span>
          <Chips
            options={tags}
            selected={form.optionalTags ?? []}
            onChange={(selected) => patch({ optionalTags: selected, tags: form.tags.filter((tag) => !selected.includes(tag)) })}
            label={t.exercise.tagsOptional}
            text={tagLabel}
          />
        </div>

        {(form.realQuadball || [...form.tags, ...(form.optionalTags ?? [])].includes('game')) && (
          <div className="field">
            <label className="check">
              <input type="checkbox" checked={form.realQuadball ?? false} onChange={(e) => patch({ realQuadball: e.target.checked })} />
              {t.exercise.realQuadball}
            </label>
            <span className="hint">{t.exercise.realQuadballHint}</span>
          </div>
        )}

        {(form.beforeContact || [...form.tags, ...(form.optionalTags ?? [])].includes(CONTACT_TAG)) && (
          <div className="field">
            <label className="check">
              <input type="checkbox" checked={form.beforeContact ?? false} onChange={(e) => patch({ beforeContact: e.target.checked })} />
              {t.exercise.beforeContact(tagLabel(CONTACT_TAG))}
            </label>
            <span className="hint">{t.exercise.beforeContactHint}</span>
          </div>
        )}

        <div className="field">
          <span className="field-label">{t.exercise.intensity}</span>
          <span className="range">
            {level(`${t.exercise.intensity} ${t.from}`, form.intensityMin, (n) => patch({ intensityMin: n, intensityMax: Math.max(n, form.intensityMax) }))}
            {t.to}
            {level(`${t.exercise.intensity} ${t.to}`, form.intensityMax, (n) => patch({ intensityMax: n, intensityMin: Math.min(n, form.intensityMin) }))}
            <Flames min={form.intensityMin} max={form.intensityMax} />
          </span>
        </div>
        <div className="field">
          <span className="field-label">{t.exercise.complexity}</span>
          <span className="range">
            {level(t.exercise.complexity, form.complexity, (complexity) => patch({ complexity }))}
            <Complexity level={form.complexity} />
          </span>
          <span className="hint">{t.exercise.complexityHint}</span>
        </div>
        <PlayersField form={form} onChange={patch} onListMode={setListMode} />
        <div className="field">
          <span className="field-label">{t.exercise.time}</span>
          <span className="range">
            <NumberInput label={`${t.exercise.time} ${t.from}`} value={form.minutesMin} min={1} max={240} onChange={(minutesMin) => patch({ minutesMin })} />
            {t.to}
            <NumberInput label={`${t.exercise.time} ${t.to}`} value={form.minutesMax} min={1} max={240} onChange={(minutesMax) => patch({ minutesMax })} />
          </span>
        </div>

        <MaterialsEditor materials={form.materials} onChange={(materials) => patch({ materials })} />

        {error && (
          <p className="error-box" role="alert">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          {exercise && (
            <button
              type="button"
              className="button button-danger"
              disabled={busy}
              onClick={() => {
                if (window.confirm(t.exercise.confirmDelete(exercise.name)))
                  void finish(() => api.exercises.remove(exercise.id));
              }}
            >
              {t.delete}
            </button>
          )}
          <button type="button" className="button" onClick={onClose}>
            {t.cancel}
          </button>
          <button className="button button-primary" disabled={busy}>
            {t.save}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

const NEW = '\0new';

function MaterialsEditor({ materials, onChange }: { materials: MaterialEntry[]; onChange: (materials: MaterialEntry[]) => void }) {
  const { t, lang } = useI18n();
  const { materials: pool } = useData();
  /** Row that is waiting for a material to be created. */
  const [creating, setCreating] = useState<number | null>(null);
  const patch = (index: number, change: Partial<MaterialEntry>) =>
    onChange(materials.map((m, i) => (i === index ? { ...m, ...change } : m)));
  const unused = pool.find((name) => !materials.some((m) => m.name === name)) ?? pool[0];

  return (
    <fieldset className="field">
      <legend className="field-label">{t.exercise.materials}</legend>
      {materials.map((material, index) => (
        <div key={index} className="material-row">
          <NumberInput label={t.exercise.quantity} value={material.qty} min={1} max={99} onChange={(qty) => patch(index, { qty })} />
          <select
            aria-label={t.exercise.materials}
            value={creating === index ? NEW : material.name}
            onChange={(e) => {
              if (e.target.value === NEW) return setCreating(index);
              setCreating(null);
              patch(index, { name: e.target.value });
            }}
          >
            {/* A material that was removed from the pool stays selectable where it is used. */}
            {[...new Set([...pool, ...(material.name ? [material.name] : [])])].map((name) => (
              <option key={name} value={name}>
                {materialLabel(name, lang)}
              </option>
            ))}
            {!material.name && <option value="" />}
            <option value={NEW}>{t.materials.create}</option>
          </select>
          <label className="check">
            <input type="checkbox" checked={material.perPerson} onChange={(e) => patch(index, { perPerson: e.target.checked })} />
            {material.perPerson ? t.exercise.per : t.exercise.perPersons(1)}
          </label>
          {material.perPerson && (
            <span className="range">
              <NumberInput label={t.exercise.personsPerQuantity} value={material.persons ?? 1} min={1} max={99} onChange={(persons) => patch(index, { persons })} />
              {t.exercise.persons(material.persons ?? 1)}
            </span>
          )}
          <IconButton
            icon="trash"
            label={t.plan.remove}
            onClick={() => {
              setCreating(null);
              onChange(materials.filter((_, i) => i !== index));
            }}
          />
          {creating === index && (
            <div className="material-name">
              <NewMaterial
                onAdded={(name) => {
                  patch(index, { name });
                  setCreating(null);
                }}
              />
            </div>
          )}
        </div>
      ))}
      <button
        type="button"
        className="button button-quiet"
        onClick={() => {
          if (!unused) setCreating(materials.length);
          onChange([...materials, { name: unused ?? '', qty: 1, perPerson: unused === 'sticks' }]);
        }}
      >
        <Icon name="plus" /> {t.exercise.addMaterial}
      </button>
    </fieldset>
  );
}
