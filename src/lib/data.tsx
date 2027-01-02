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
import { DEFAULT_PARAMS, GROUP_TAGS, type Tag } from '../../shared/constants.ts';
import type { Exercise, PlannerParams, Series, TagEntry } from '../../shared/schemas.ts';
import { useI18n } from '../i18n/index.tsx';
import { api, errorText } from './api.ts';

interface TeamData {
  exercises: Exercise[];
  /** Names of the materials trainers can choose from. */
  materials: string[];
  tagEntries: TagEntry[];
  series: Series[];
  defaults: PlannerParams;
}

interface DataContextValue extends Omit<TeamData, 'tagEntries'> {
  /** Keys of all available tags. */
  tags: Tag[];
  /** Name of a tag in the current language. */
  tagLabel: (tag: Tag) => string;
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
    const [exercises, materials, tagEntries, series, defaults] = await Promise.all([
      api.exercises.list(),
      api.materials.list(),
      api.tags.list(),
      api.series.list(),
      api.defaults.get(),
    ]);
    const params = { ...DEFAULT_PARAMS, ...defaults };
    // A removed tag must not linger invisibly in the saved settings.
    const known = (list: Tag[] = []) => list.filter((tag) => tagEntries.some((e) => e.key === tag));
    setData({ exercises, materials, tagEntries, series, defaults: { ...params, focus: known(params.focus), exclude: known(params.exclude) } });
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
    () => {
      if (!data) return null;
      const { tagEntries, ...rest } = data;
      const labels = new Map(tagEntries.map(({ key, label }) => [key, label]));
      const single = (tag: Tag) =>
        labels.get(tag) ?? (t.tags as Record<string, string>)[tag] ?? tag;
      const tagLabel = (tag: Tag) =>
        tag === 'seeker_beater' ? GROUP_TAGS.seeker_beater.map(single).join(' + ') : single(tag);
      return { ...rest, tags: tagEntries.map(({ key }) => key), tagLabel, reload, notify, notifyError };
    },
    [data, t, reload, notify, notifyError],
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
