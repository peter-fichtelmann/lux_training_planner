import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';
import {
  dateSchema,
  exerciseInputSchema,
  loginSchema,
  newMaterialSchema,
  newTagSchema,
  plannerParamsSchema,
  renameTagSchema,
  seriesInputSchema,
  trainingInputSchema,
  type ExerciseInput,
  type SeriesInput,
  type TagEntry,
  type TrainingInput,
} from '../shared/schemas.ts';
import { REQUIRED_TAGS } from '../shared/constants.ts';
import { normalizeMaterial } from '../shared/materials.ts';
import {
  endSession,
  loginLimiter,
  passwordMatches,
  requireSameOrigin,
  requireSession,
  startSession,
} from './auth.ts';
import type { AppEnv } from './env.ts';
import {
  toExercise,
  toSeries,
  toTraining,
  type ExerciseRow,
  type SeriesRow,
  type TrainingRow,
} from './rows.ts';

class ApiError extends Error {
  constructor(
    readonly status: 400 | 404 | 409,
    readonly code: string,
  ) {
    super(code);
  }
}

const app = new Hono<AppEnv>().basePath('/api');

app.onError((error, c) => {
  if (error instanceof ApiError) return c.json({ error: error.code }, error.status);
  console.error(error);
  return c.json({ error: 'server' }, 500);
});
app.notFound((c) => c.json({ error: 'not_found' }, 404));

app.use(async (c, next) => {
  // Without both secrets nobody could be told apart from an intruder, so refuse everything.
  if (!c.env.TEAM_PASSWORD || !c.env.SESSION_SECRET)
    return c.json({ error: 'not_configured' }, 503);
  await next();
  c.header('Cache-Control', 'no-store');
});
app.use(requireSameOrigin);
app.use(bodyLimit({ maxSize: 512 * 1024, onError: (c) => c.json({ error: 'too_large' }, 413) }));

async function readBody<T>(c: Context<AppEnv>, schema: z.ZodType<T>): Promise<T> {
  const parsed = schema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) throw new ApiError(400, 'invalid');
  return parsed.data;
}

const versioned = <T>(schema: z.ZodType<T>) =>
  z.object({ version: z.number().int().min(1), data: schema });

// --- Login ------------------------------------------------------------------

app.post('/login', async (c) => {
  const { password, name } = await readBody(c, loginSchema);
  const limiter = await loginLimiter(c);
  if (!(await limiter.allow())) return c.json({ error: 'too_many_attempts' }, 429);
  if (!(await passwordMatches(c.env, password))) return c.json({ error: 'wrong_password' }, 401);
  await limiter.clear();
  await startSession(c, name);
  return c.json({ name });
});

app.post('/logout', (c) => {
  endSession(c);
  return c.json({ ok: true });
});

// Everything below needs a valid session.
app.use(requireSession);

app.get('/me', (c) => c.json({ name: c.get('trainer') }));

// --- Generic writes ---------------------------------------------------------

type Table = 'exercises' | 'series' | 'trainings';
type Columns = Record<string, string | number | null>;

async function insert<Row>(c: Context<AppEnv>, table: Table, columns: Columns): Promise<Row> {
  const all: Columns = {
    id: crypto.randomUUID(),
    ...columns,
    version: 1,
    updated_by: c.get('trainer'),
    updated_at: new Date().toISOString(),
  };
  const names = Object.keys(all);
  const row = await c.env.DB.prepare(
    `INSERT INTO ${table} (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')}) RETURNING *`,
  )
    .bind(...Object.values(all))
    .first<Row>();
  return row!;
}

/** Only succeeds if nobody else has saved since the trainer loaded the row. */
async function update<Row>(
  c: Context<AppEnv>,
  table: Table,
  version: number,
  columns: Columns,
): Promise<Row> {
  const id = c.req.param('id') ?? '';
  const names = Object.keys(columns);
  const row = await c.env.DB.prepare(
    `UPDATE ${table} SET ${names.map((name) => `${name} = ?`).join(', ')},
       version = version + 1, updated_by = ?, updated_at = ?
     WHERE id = ? AND version = ? RETURNING *`,
  )
    .bind(...Object.values(columns), c.get('trainer'), new Date().toISOString(), id, version)
    .first<Row>();
  if (row) return row;
  const exists = await c.env.DB.prepare(`SELECT 1 FROM ${table} WHERE id = ?`).bind(id).first();
  throw exists ? new ApiError(409, 'conflict') : new ApiError(404, 'not_found');
}

// --- Exercises --------------------------------------------------------------

const exerciseColumns = (e: ExerciseInput): Columns => ({
  name: e.name,
  description: e.description,
  materials: JSON.stringify(e.materials),
  intensity_min: e.intensityMin,
  intensity_max: e.intensityMax,
  complexity: e.complexity,
  players_min: e.playersMin,
  players_max: e.playersMax,
  players_step: e.playersStep ?? 1,
  players_list: JSON.stringify(e.playersList ?? []),
  minutes_min: e.minutesMin,
  minutes_max: e.minutesMax,
  tags: JSON.stringify(e.tags),
  // A tag cannot be both; "always" wins.
  optional_tags: JSON.stringify((e.optionalTags ?? []).filter((tag) => !e.tags.includes(tag))),
  real_quadball: e.realQuadball ? 1 : 0,
  before_contact: e.beforeContact ? 1 : 0,
  needs_review: 0,
});

app.get('/exercises', async (c) => {
  const { results } = await c.env.DB.prepare(
    'SELECT * FROM exercises ORDER BY name COLLATE NOCASE',
  ).all<ExerciseRow>();
  return c.json(results.map(toExercise));
});

app.post('/exercises', async (c) => {
  const input = await readBody(c, exerciseInputSchema);
  const columns = { ...exerciseColumns(input), created_by: c.get('trainer') };
  return c.json(toExercise(await insert<ExerciseRow>(c, 'exercises', columns)), 201);
});

app.put('/exercises/:id', async (c) => {
  const { version, data } = await readBody(c, versioned(exerciseInputSchema));
  return c.json(
    toExercise(await update<ExerciseRow>(c, 'exercises', version, exerciseColumns(data))),
  );
});

app.delete('/exercises/:id', async (c) => {
  await c.env.DB.prepare('DELETE FROM exercises WHERE id = ?').bind(c.req.param('id')).run();
  return c.json({ ok: true });
});

// --- Material pool ----------------------------------------------------------

app.get('/materials', async (c) => {
  const { results } = await c.env.DB.prepare('SELECT name FROM materials ORDER BY rowid').all<{
    name: string;
  }>();
  return c.json(results.map((row) => row.name));
});

/** Adding a name that exists already (in any case) returns the existing one. */
app.post('/materials', async (c) => {
  const name = normalizeMaterial((await readBody(c, newMaterialSchema)).name);
  await c.env.DB.prepare(
    'INSERT OR IGNORE INTO materials (name, created_by, created_at) VALUES (?, ?, ?)',
  )
    .bind(name, c.get('trainer'), new Date().toISOString())
    .run();
  const stored = await c.env.DB.prepare('SELECT name FROM materials WHERE name = ?')
    .bind(name)
    .first<string>('name');
  return c.json({ name: stored ?? name }, 201);
});

/** Cards that use the material keep it. */
app.delete('/materials', async (c) => {
  await c.env.DB.prepare('DELETE FROM materials WHERE name = ?')
    .bind(c.req.query('name') ?? '')
    .run();
  return c.json({ ok: true });
});

// --- Tags -------------------------------------------------------------------

function explainTagError(error: unknown): never {
  if (String(error).includes('UNIQUE constraint')) throw new ApiError(409, 'tag_exists');
  throw error;
}

app.get('/tags', async (c) => {
  const { results } = await c.env.DB.prepare(
    'SELECT key, label FROM tags ORDER BY rowid',
  ).all<TagEntry>();
  return c.json(results);
});

app.post('/tags', async (c) => {
  const { label } = await readBody(c, newTagSchema);
  const row = await c.env.DB.prepare(
    'INSERT INTO tags (key, label, created_by, created_at) VALUES (?, ?, ?, ?) RETURNING key, label',
  )
    .bind(crypto.randomUUID(), label, c.get('trainer'), new Date().toISOString())
    .first<TagEntry>()
    .catch(explainTagError);
  return c.json(row, 201);
});

app.put('/tags/:key', async (c) => {
  const { label } = await readBody(c, renameTagSchema);
  const row = await c.env.DB.prepare('UPDATE tags SET label = ? WHERE key = ? RETURNING key, label')
    .bind(label, c.req.param('key'))
    .first<TagEntry>()
    .catch(explainTagError);
  if (!row) throw new ApiError(404, 'not_found');
  return c.json(row);
});

/** Also takes the tag off every card. */
app.delete('/tags/:key', async (c) => {
  const key = c.req.param('key');
  if (REQUIRED_TAGS.includes(key)) throw new ApiError(400, 'invalid');
  const { DB } = c.env;
  await DB.batch([
    DB.prepare(
      `UPDATE exercises SET version = version + 1,
         tags = (SELECT json_group_array(value) FROM json_each(exercises.tags) WHERE value <> ?1),
         optional_tags = (SELECT json_group_array(value) FROM json_each(exercises.optional_tags) WHERE value <> ?1)
       WHERE EXISTS (SELECT 1 FROM json_each(exercises.tags) WHERE value = ?1)
          OR EXISTS (SELECT 1 FROM json_each(exercises.optional_tags) WHERE value = ?1)`,
    ).bind(key),
    DB.prepare('DELETE FROM tags WHERE key = ?').bind(key),
  ]);
  return c.json({ ok: true });
});

// --- Recurring trainings ----------------------------------------------------

const seriesColumns = (s: SeriesInput): Columns => ({
  title: s.title,
  weekday: s.weekday,
  interval_weeks: s.intervalWeeks,
  start_date: s.startDate,
  end_date: s.endDate,
  start_time: s.startTime,
  end_time: s.endTime,
});

app.get('/series', async (c) => {
  const { results } = await c.env.DB.prepare(
    'SELECT * FROM series ORDER BY weekday, start_time',
  ).all<SeriesRow>();
  return c.json(results.map(toSeries));
});

app.post('/series', async (c) => {
  const input = await readBody(c, seriesInputSchema);
  return c.json(toSeries(await insert<SeriesRow>(c, 'series', seriesColumns(input))), 201);
});

app.put('/series/:id', async (c) => {
  const { version, data } = await readBody(c, versioned(seriesInputSchema));
  return c.json(toSeries(await update<SeriesRow>(c, 'series', version, seriesColumns(data))));
});

/** Planned trainings survive as single trainings; cancelled dates disappear with the series. */
app.delete('/series/:id', async (c) => {
  const id = c.req.param('id');
  const { DB } = c.env;
  await DB.batch([
    DB.prepare("DELETE FROM trainings WHERE series_id = ? AND status = 'cancelled'").bind(id),
    DB.prepare(
      'UPDATE trainings SET series_id = NULL, series_date = NULL, version = version + 1 WHERE series_id = ?',
    ).bind(id),
    DB.prepare('DELETE FROM series WHERE id = ?').bind(id),
  ]);
  return c.json({ ok: true });
});

// --- Trainings --------------------------------------------------------------

const trainingColumns = (t: TrainingInput): Columns => ({
  series_id: t.seriesId,
  series_date: t.seriesDate,
  date: t.date,
  start_time: t.startTime,
  end_time: t.endTime,
  title: t.title,
  status: t.status,
  note: t.note,
  plan: t.plan === null ? null : JSON.stringify(t.plan),
});

/** Turns database constraint errors into answers the app can explain. */
function explainConstraint(error: unknown): never {
  const message = String(error);
  if (message.includes('UNIQUE constraint')) throw new ApiError(409, 'conflict');
  if (message.includes('FOREIGN KEY constraint')) throw new ApiError(404, 'not_found');
  throw error;
}

app.get('/trainings', async (c) => {
  const range = z.object({ from: dateSchema, to: dateSchema }).safeParse(c.req.query());
  if (!range.success) throw new ApiError(400, 'invalid');
  const { from, to } = range.data;
  const { results } = await c.env.DB.prepare(
    `SELECT * FROM trainings
     WHERE date BETWEEN ?1 AND ?2 OR series_date BETWEEN ?1 AND ?2
     ORDER BY date, start_time`,
  )
    .bind(from, to)
    .all<TrainingRow>();
  return c.json(results.map(toTraining));
});

app.get('/trainings/:id', async (c) => {
  const row = await c.env.DB.prepare('SELECT * FROM trainings WHERE id = ?')
    .bind(c.req.param('id'))
    .first<TrainingRow>();
  if (!row) throw new ApiError(404, 'not_found');
  return c.json(toTraining(row));
});

app.post('/trainings', async (c) => {
  const input = await readBody(c, trainingInputSchema);
  const row = await insert<TrainingRow>(c, 'trainings', trainingColumns(input)).catch(
    explainConstraint,
  );
  return c.json(toTraining(row), 201);
});

app.put('/trainings/:id', async (c) => {
  const { version, data } = await readBody(c, versioned(trainingInputSchema));
  const row = await update<TrainingRow>(c, 'trainings', version, trainingColumns(data)).catch(
    explainConstraint,
  );
  return c.json(toTraining(row));
});

app.delete('/trainings/:id', async (c) => {
  await c.env.DB.prepare('DELETE FROM trainings WHERE id = ?').bind(c.req.param('id')).run();
  return c.json({ ok: true });
});

// --- Team-wide planner defaults ----------------------------------------------

app.get('/defaults', async (c) => {
  const value = await c.env.DB.prepare(
    "SELECT value FROM settings WHERE key = 'planner_defaults'",
  ).first<string>('value');
  return c.json(value === null ? null : JSON.parse(value));
});

app.put('/defaults', async (c) => {
  const params = await readBody(c, plannerParamsSchema);
  await c.env.DB.prepare(
    `INSERT INTO settings (key, value, updated_by, updated_at) VALUES ('planner_defaults', ?1, ?2, ?3)
     ON CONFLICT (key) DO UPDATE SET value = ?1, updated_by = ?2, updated_at = ?3`,
  )
    .bind(JSON.stringify(params), c.get('trainer'), new Date().toISOString())
    .run();
  return c.json(params);
});

export default app;
