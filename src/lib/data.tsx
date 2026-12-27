import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { DEFAULT_PARAMS } from '../../shared/constants.ts';
import type { Exercise, PlannerParams, Series } from '../../shared/schemas.ts';
import { useI18n } from '../i18n/index.tsx';
import { api, errorText } from './api.ts';

interface TeamData {
  exercises: Exercise[];
  /** Names of the materials trainers can choose from. */
  materials: string[];
  series: Series[];
  defaults: PlannerParams;
}

interface DataContextValue extends TeamData {
  reload: () => Promise<void>;
  /** Shows a short message at the bottom of the screen. */
  notify: (message: string) => void;
  notifyError: (error: unknown) => void;
}

const DataContext = createContext<DataContextValue | null>(null);

/** Loads what every page needs and keeps it fresh when the trainer returns to the app. */
export function DataProvider({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const [data, setData] = useState<TeamData | null>(null);
  const [failure, setFailure] = useState<unknown>(null);
  const [message, setMessage] = useState<string | null>(null);
  const timer = useRef(0);

  const reload = useCallback(async () => {
    const [exercises, materials, series, defaults] = await Promise.all([
      api.exercises.list(),
      api.materials.list(),
      api.series.list(),
      api.defaults.get(),
    ]);
    setData({ exercises, materials, series, defaults: { ...DEFAULT_PARAMS, ...defaults } });
  }, []);

  const load = useCallback(() => {
    setFailure(null);
    reload().catch(setFailure);
  }, [reload]);

  useEffect(() => {
    load();
    const refresh = () => {
      if (document.visibilityState === 'visible') reload().catch(() => {});
    };
    document.addEventListener('visibilitychange', refresh);
    return () => document.removeEventListener('visibilitychange', refresh);
  }, [load, reload]);

  const notify = useCallback((text: string) => {
    window.clearTimeout(timer.current);
    setMessage(text);
    timer.current = window.setTimeout(() => setMessage(null), 5000);
  }, []);
  const notifyError = useCallback((error: unknown) => notify(errorText(error, t)), [notify, t]);

  const value = useMemo(
    () => data && { ...data, reload, notify, notifyError },
    [data, reload, notify, notifyError],
  );

  if (!value)
    return failure ? (
      <div className="page notice-page">
        <p>{errorText(failure, t)}</p>
        <button className="button" onClick={load}>
          {t.retry}
        </button>
      </div>
    ) : (
      <p className="page notice-page">{t.loading}</p>
    );
  return (
    <DataContext value={value}>
      {children}
      <div className="toast" role="status" data-visible={message !== null}>
        {message}
      </div>
    </DataContext>
  );
}

export function useData(): DataContextValue {
  const value = useContext(DataContext);
  if (!value) throw new Error('DataProvider missing');
  return value;
}
