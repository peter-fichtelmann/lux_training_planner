import { useState } from 'react';
import { REQUIRED_TAGS, type Tag } from '../../shared/constants.ts';
import { possibleTags } from '../../shared/plan.ts';
import { useI18n } from '../i18n/index.tsx';
import { api } from '../lib/api.ts';
import { useData } from '../lib/data.tsx';
import { Dialog } from './Dialog.tsx';
import { Field } from './Fields.tsx';
import { IconButton } from './Icon.tsx';

/** Add, rename and remove the tags of the whole team. */
export function TagPoolDialog({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const { tags, tagLabel, exercises, reload, notify, notifyError } = useData();
  const [added, setAdded] = useState('');
  const [editing, setEditing] = useState<{ key: Tag; label: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (action: () => Promise<unknown>, done: () => void) => {
    setBusy(true);
    try {
      await action();
      await reload();
      done();
    } catch (failure) {
      notifyError(failure);
    } finally {
      setBusy(false);
    }
  };
  const isTaken = (label: string, except?: Tag) =>
    tags.some((tag) => tag !== except && tagLabel(tag).toLowerCase() === label.toLowerCase());

  const add = (event: React.FormEvent) => {
    event.preventDefault();
    const label = added.trim();
    if (isTaken(label)) return notify(t.errors.tag_exists);
    void run(() => api.tags.add(label), () => setAdded(''));
  };
  const rename = (event: React.FormEvent) => {
    event.preventDefault();
    if (!editing) return;
    const { key } = editing;
    const label = editing.label.trim();
    if (isTaken(label, key)) return notify(t.errors.tag_exists);
    // Going back to the built-in name also brings back its translation.
    const builtIn = (t.tags as Record<string, string>)[key];
    void run(() => api.tags.rename(key, label === builtIn ? null : label), () => setEditing(null));
  };
  const remove = (key: Tag) => {
    const uses = exercises.filter((e) => possibleTags(e).includes(key)).length;
    if (window.confirm(t.tagPool.confirmRemove(tagLabel(key), uses)))
      void run(() => api.tags.remove(key), () => {});
  };

  return (
    <Dialog title={t.tagPool.manage} onClose={onClose}>
      <p className="hint">{t.tagPool.hint}</p>
      <ul className="series-list">
        {tags.map((key) => (
          <li key={key}>
            {editing?.key === key ? (
              <form className="inline-form" onSubmit={rename}>
                <Field label={t.tagPool.name}>
                  <input autoFocus maxLength={40} value={editing.label} onChange={(e) => setEditing({ key, label: e.target.value })} />
                </Field>
                <button className="button button-primary" disabled={busy || !editing.label.trim()}>
                  {t.save}
                </button>
                <IconButton icon="close" label={t.cancel} onClick={() => setEditing(null)} />
              </form>
            ) : (
              <>
                <div>
                  <strong>{tagLabel(key)}</strong>
                  {REQUIRED_TAGS.includes(key) && <span className="hint">{t.tagPool.required}</span>}
                </div>
                <span>
                  <IconButton icon="edit" label={`${t.edit}: ${tagLabel(key)}`} onClick={() => setEditing({ key, label: tagLabel(key) })} />
                  {!REQUIRED_TAGS.includes(key) && (
                    <IconButton icon="trash" label={`${t.plan.remove}: ${tagLabel(key)}`} disabled={busy} onClick={() => remove(key)} />
                  )}
                </span>
              </>
            )}
          </li>
        ))}
      </ul>
      <form className="inline-form" onSubmit={add}>
        <Field label={t.tagPool.new}>
          <input maxLength={40} value={added} onChange={(e) => setAdded(e.target.value)} />
        </Field>
        <button className="button" disabled={busy || !added.trim()}>
          {t.add}
        </button>
      </form>
    </Dialog>
  );
}
