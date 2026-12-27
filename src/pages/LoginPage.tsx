import { useState } from 'react';
import { LanguageSwitch } from '../App.tsx';
import { Field } from '../components/Fields.tsx';
import { useI18n } from '../i18n/index.tsx';
import { api, errorText } from '../lib/api.ts';
import { readStored, writeStored } from '../lib/storage.ts';

export function LoginPage({ onLogin }: { onLogin: (name: string) => void }) {
  const { t } = useI18n();
  const [name, setName] = useState(() => String(readStored('name') ?? ''));
  const [password, setPassword] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const session = await api.login(name, password);
      writeStored('name', session.name);
      onLogin(session.name);
    } catch (failure) {
      setError(failure);
      setBusy(false);
    }
  };

  return (
    <div className="login">
      <form onSubmit={submit}>
        <img src="/icon.svg" alt="" width="52" height="52" />
        <h1>{t.appName}</h1>
        <Field label={t.login.name} hint={t.login.nameHint}>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoComplete="nickname" required />
        </Field>
        <Field label={t.login.password}>
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
        </Field>
        {error !== null && (
          <p className="error-box" role="alert">
            {errorText(error, t)}
          </p>
        )}
        <button className="button button-primary" disabled={busy}>
          {t.login.submit}
        </button>
        <LanguageSwitch />
      </form>
    </div>
  );
}
