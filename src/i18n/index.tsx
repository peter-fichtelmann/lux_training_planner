import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { readStored, writeStored } from '../lib/storage.ts';
import { de, type Messages } from './de.ts';
import { en } from './en.ts';

export type Language = 'de' | 'en';

interface I18n {
  lang: Language;
  t: Messages;
  toggle: () => void;
}

const I18nContext = createContext<I18n | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLang] = useState<Language>(() => (readStored('language') === 'en' ? 'en' : 'de'));
  const t: Messages = lang === 'de' ? de : en;

  useEffect(() => {
    document.documentElement.lang = lang;
    document.title = t.appName;
  }, [lang, t]);

  const value = useMemo(
    () => ({
      lang,
      t,
      toggle: () => {
        const next = lang === 'de' ? 'en' : 'de';
        writeStored('language', next);
        setLang(next);
      },
    }),
    [lang, t],
  );
  return <I18nContext value={value}>{children}</I18nContext>;
}

export function useI18n(): I18n {
  const value = useContext(I18nContext);
  if (!value) throw new Error('I18nProvider missing');
  return value;
}
