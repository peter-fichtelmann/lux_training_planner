import { useState } from 'react';
import { materialLabel, normalizeMaterial } from '../../shared/materials.ts';
import { useI18n } from '../i18n/index.tsx';
import { api } from '../lib/api.ts';
import { useData } from '../lib/data.tsx';
import { Dialog } from './Dialog.tsx';
import { Field } from './Fields.tsx';
import { IconButton } from './Icon.tsx';

/** Adds a material to the pool of the whole team. Not a <form>, as it also sits inside the card form. */
export function NewMaterial({ onAdded }: { onAdded?: (name: string) => void }) {
  const { t } = useI18n();
  const { reload, notifyError } = useData();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);

  const add = async () => {
    const material = normalizeMaterial(name);
    if (!material || busy) return;
    setBusy(true);
    try {
      const added = await api.materials.add(material);
      await reload();
      setName('');
      onAdded?.(added.name);
    } catch (failure) {
      notifyError(failure);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="inline-form">
      <Field label={t.materials.new}>
        <input
          value={name}
          maxLength={60}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            void add();
          }}
        />
      </Field>
      <button type="button" className="button" disabled={busy || !name.trim()} onClick={add}>
        {t.add}
      </button>
    </div>
  );
}

export function MaterialPoolDialog({ onClose }: { onClose: () => void }) {
  const { t, lang } = useI18n();
  const { materials, exercises, reload, notifyError } = useData();

  const remove = async (name: string) => {
    const uses = exercises.filter((e) => e.materials.some((m) => m.name === name)).length;
    if (!window.confirm(t.materials.confirmRemove(materialLabel(name, lang), uses))) return;
    try {
      await api.materials.remove(name);
      await reload();
    } catch (failure) {
      notifyError(failure);
    }
  };

  return (
    <Dialog title={t.materials.manage} onClose={onClose}>
      <p className="hint">{t.materials.hint}</p>
      <ul className="series-list">
        {materials.map((name) => (
          <li key={name}>
            <strong>{materialLabel(name, lang)}</strong>
            <IconButton
              icon="trash"
              label={`${t.plan.remove}: ${materialLabel(name, lang)}`}
              onClick={() => void remove(name)}
            />
          </li>
        ))}
      </ul>
      <NewMaterial />
    </Dialog>
  );
}
