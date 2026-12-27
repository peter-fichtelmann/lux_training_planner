import type {
  Exercise,
  ExerciseInput,
  PlannerParams,
  Series,
  SeriesInput,
  TagEntry,
  Training,
  TrainingInput,
} from '../../shared/schemas.ts';
import type { Messages } from '../i18n/de.ts';

export class ApiFailure extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
  ) {
    super(code);
  }
}

export function errorText(error: unknown, t: Messages): string {
  const code = error instanceof ApiFailure ? error.code : 'unknown';
  return code in t.errors ? t.errors[code as keyof Messages['errors']] : t.errors.unknown;
}

let onSessionLost = () => {};
export function setSessionLostHandler(handler: () => void): void {
  onSessionLost = handler;
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? null : JSON.stringify(body),
    });
  } catch {
    throw new ApiFailure('network', 0);
  }
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const code = (data as { error?: string } | null)?.error ?? 'unknown';
    if (code === 'unauthorized') onSessionLost();
    throw new ApiFailure(code, response.status);
  }
  return data as T;
}

/** Create and update for one kind of row. Updates carry the version that was loaded. */
const crud = <Input, Row extends { id: string; version: number }>(path: string) => ({
  create: (data: Input) => request<Row>('POST', path, data),
  update: (row: Pick<Row, 'id' | 'version'>, data: Input) =>
    request<Row>('PUT', `${path}/${row.id}`, { version: row.version, data }),
  remove: (id: string) => request<unknown>('DELETE', `${path}/${id}`),
});

export const api = {
  me: () => request<{ name: string }>('GET', '/me'),
  login: (name: string, password: string) =>
    request<{ name: string }>('POST', '/login', { name, password }),
  logout: () => request<unknown>('POST', '/logout'),
  exercises: { ...crud<ExerciseInput, Exercise>('/exercises'), list: () => request<Exercise[]>('GET', '/exercises') },
  materials: {
    list: () => request<string[]>('GET', '/materials'),
    add: (name: string) => request<{ name: string }>('POST', '/materials', { name }),
    remove: (name: string) => request<unknown>('DELETE', `/materials?name=${encodeURIComponent(name)}`),
  },
  tags: {
    list: () => request<TagEntry[]>('GET', '/tags'),
    add: (label: string) => request<TagEntry>('POST', '/tags', { label }),
    rename: (key: string, label: string | null) =>
      request<TagEntry>('PUT', `/tags/${encodeURIComponent(key)}`, { label }),
    remove: (key: string) => request<unknown>('DELETE', `/tags/${encodeURIComponent(key)}`),
  },
  series: { ...crud<SeriesInput, Series>('/series'), list: () => request<Series[]>('GET', '/series') },
  trainings: {
    ...crud<TrainingInput, Training>('/trainings'),
    range: (from: string, to: string) =>
      request<Training[]>('GET', `/trainings?from=${from}&to=${to}`),
    get: (id: string) => request<Training>('GET', `/trainings/${encodeURIComponent(id)}`),
  },
  defaults: {
    get: () => request<PlannerParams | null>('GET', '/defaults'),
    save: (params: PlannerParams) => request<PlannerParams>('PUT', '/defaults', params),
  },
};
