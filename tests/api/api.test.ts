import { applyD1Migrations, createExecutionContext, env } from 'cloudflare:test';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_PARAMS } from '../../shared/constants.ts';
import { exerciseInputSchema, type Exercise, type Series, type TagEntry, type Training } from '../../shared/schemas.ts';
import { MAX_ATTEMPTS } from '../../worker/auth.ts';
import app from '../../worker/index.ts';

const ORIGIN = 'https://planner.test';

interface Options {
  method?: string;
  body?: unknown;
  cookie?: string;
  ip?: string;
  origin?: string | null;
  env?: Partial<typeof env>;
}

async function call(path: string, options: Options = {}): Promise<Response> {
  const headers = new Headers({ 'CF-Connecting-IP': options.ip ?? '192.0.2.1' });
  if (options.cookie) headers.set('Cookie', options.cookie);
  if (options.origin !== null) headers.set('Origin', options.origin ?? ORIGIN);
  const method = options.method ?? (options.body === undefined ? 'GET' : 'POST');
  const body = options.body === undefined ? undefined : JSON.stringify(options.body);
  const request = new Request(`${ORIGIN}/api${path}`, { method, headers, body });
  return app.fetch(request, { ...env, ...options.env }, createExecutionContext());
}

async function login(name = 'Kim', password = 'test-password', options: Options = {}): Promise<string> {
  const response = await call('/login', { ...options, body: { name, password } });
  expect(response.status).toBe(200);
  return response.headers.get('Set-Cookie')!.split(';')[0]!;
}

const exercise = {
  name: 'Testübung', description: '', materials: [{ name: 'hoop', qty: 1, perPerson: false }],
  intensityMin: 2, intensityMax: 3, complexity: 2, playersMin: 4, playersMax: 20,
  minutesMin: 10, minutesMax: 15, tags: ['chaser'],
};
const series = {
  title: 'Donnerstag', weekday: 4, intervalWeeks: 1, startDate: '2026-10-01', endDate: null,
  startTime: '18:30', endTime: '20:30',
};
const training = {
  seriesId: null, seriesDate: null, date: '2026-10-08', startTime: '18:30', endTime: '20:30',
  title: 'Training', status: 'planned', note: '', plan: null,
};

beforeAll(() => applyD1Migrations(env.DB, env.TEST_MIGRATIONS));
beforeEach(async () => {
  await env.DB.batch(
    ['trainings', 'series', 'login_attempts', 'settings'].map((t) => env.DB.prepare(`DELETE FROM ${t}`)),
  );
});

describe('access', () => {
  it('refuses every route without a session', async () => {
    for (const path of ['/me', '/exercises', '/series', '/trainings?from=2026-01-01&to=2026-12-31', '/trainings/x', '/defaults', '/unknown'])
      expect((await call(path)).status, path).toBe(401);
    for (const [method, path] of [['POST', '/exercises'], ['PUT', '/exercises/starter-01'], ['DELETE', '/exercises/starter-01'], ['POST', '/series'], ['DELETE', '/series/x'], ['POST', '/trainings'], ['PUT', '/defaults']])
      expect((await call(path!, { method, body: {} })).status, path).toBe(401);
  });

  it('sets a secure cookie and remembers the name', async () => {
    const response = await call('/login', { body: { name: ' Kim ', password: 'test-password' } });
    const header = response.headers.get('Set-Cookie')!;
    for (const part of ['__Host-', 'HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/', `Max-Age=${180 * 86400}`])
      expect(header).toContain(part);
    const me = await call('/me', { cookie: header.split(';')[0] });
    expect(await me.json()).toEqual({ name: 'Kim' });
  });

  it('rejects a wrong password and a tampered cookie', async () => {
    expect((await call('/login', { body: { name: 'Kim', password: 'nope' } })).status).toBe(401);
    const cookie = await login();
    const [name, value] = cookie.split('=') as [string, string];
    const [, signature] = value.split('.');
    const forged = btoa(JSON.stringify({ name: 'Eve', iat: Math.floor(Date.now() / 1000) })).replace(/=+$/, '');
    for (const bad of [`${name}=${forged}.${signature}`, `${name}=${value}x`, `${name}=${value.split('.')[0]}`, `${name}=%%%.%%%`])
      expect((await call('/me', { cookie: bad })).status, bad).toBe(401);
  });

  it('ends all sessions when the password or the secret changes', async () => {
    const cookie = await login();
    expect((await call('/me', { cookie })).status).toBe(200);
    expect((await call('/me', { cookie, env: { TEAM_PASSWORD: 'new' } })).status).toBe(401);
    expect((await call('/me', { cookie, env: { SESSION_SECRET: 'new' } })).status).toBe(401);
  });

  it('refuses everything while the secrets are missing', async () => {
    for (const missing of [{ TEAM_PASSWORD: '' }, { SESSION_SECRET: '' }])
      expect((await call('/login', { env: missing, body: { name: 'x', password: 'x' } })).status).toBe(503);
  });

  it('locks an address after too many wrong attempts, but no other address', async () => {
    const attempt = (ip: string, password: string) => call('/login', { ip, body: { name: 'x', password } });
    for (let i = 0; i < MAX_ATTEMPTS; i++) expect((await attempt('192.0.2.9', 'nope')).status).toBe(401);
    expect((await attempt('192.0.2.9', 'test-password')).status).toBe(429);
    expect((await attempt('192.0.2.10', 'test-password')).status).toBe(200);
  });

  it('counts parallel attempts and treats an IPv6 network as one address', async () => {
    const results = await Promise.all(
      Array.from({ length: 25 }, (_, i) =>
        call('/login', { ip: `2001:db8::${i + 1}`, body: { name: 'x', password: 'nope' } })),
    );
    expect(results.filter((r) => r.status === 401).length).toBeLessThanOrEqual(MAX_ATTEMPTS);
    expect((await call('/login', { ip: '2001:db8:0:0:ffff::1', body: { name: 'x', password: 'nope' } })).status).toBe(429);
    expect((await call('/login', { ip: '2001:db8:0:1::1', body: { name: 'x', password: 'nope' } })).status).toBe(401);
  });

  it('forgets failed attempts after a successful login', async () => {
    for (let i = 0; i < MAX_ATTEMPTS - 1; i++) await call('/login', { body: { name: 'x', password: 'nope' } });
    await login();
    expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM login_attempts').first('n')).toBe(0);
  });

  it('blocks writes from other websites', async () => {
    const cookie = await login();
    for (const origin of ['https://evil.test', null])
      expect((await call('/exercises', { cookie, origin, body: exercise })).status).toBe(403);
  });
});

describe('exercises', () => {
  it('ships 26 valid starter cards marked for review', async () => {
    const cookie = await login();
    const cards = await (await call('/exercises', { cookie })).json<Exercise[]>();
    expect(cards).toHaveLength(26);
    for (const card of cards) {
      expect(exerciseInputSchema.safeParse(card).success, card.name).toBe(true);
      expect(card.needsReview).toBe(true);
    }
  });

  it('creates, updates and deletes, and records who did it', async () => {
    const cookie = await login('Jörg 🧹');
    const created = await call('/exercises', { cookie, body: exercise });
    expect(created.status).toBe(201);
    const card = await created.json<Exercise>();
    expect(card).toMatchObject({ ...exercise, version: 1, updatedBy: 'Jörg 🧹', needsReview: false });
    const updated = await call(`/exercises/${card.id}`, { cookie, method: 'PUT', body: { version: 1, data: { ...exercise, name: 'Neu' } } });
    expect(await updated.json()).toMatchObject({ name: 'Neu', version: 2 });
    await call(`/exercises/${card.id}`, { cookie, method: 'DELETE' });
    expect((await call(`/exercises/${card.id}`, { cookie, method: 'PUT', body: { version: 2, data: exercise } })).status).toBe(404);
  });

  it('refuses invalid cards', async () => {
    const cookie = await login();
    for (const patch of [{ name: ' ' }, { intensityMin: 4, intensityMax: 2 }, { complexity: 6 }, { tags: [''] }, { playersMin: 0 }])
      expect((await call('/exercises', { cookie, body: { ...exercise, ...patch } })).status).toBe(400);
  });

  it('does not overwrite a newer version', async () => {
    const cookie = await login();
    const card = await (await call('/exercises', { cookie, body: exercise })).json<Exercise>();
    const save = (name: string) => call(`/exercises/${card.id}`, { cookie, method: 'PUT', body: { version: 1, data: { ...exercise, name } } });
    expect((await save('first')).status).toBe(200);
    const second = await save('second');
    expect(second.status).toBe(409);
    expect(await second.json()).toEqual({ error: 'conflict' });
    await call(`/exercises/${card.id}`, { cookie, method: 'DELETE' });
  });
});

it('stores player counts and optional tags', async () => {
  const cookie = await login();
  const create = async (patch: object) => call('/exercises', { cookie, body: { ...exercise, ...patch } });
  const old = await (await create({})).json<Exercise>();
  expect(old).toMatchObject({ playersStep: 1, playersList: [], optionalTags: [] });
  const key = (await (await call('/tags', { cookie, body: { label: 'Testtag' } })).json<TagEntry>()).key;
  const card = await (await create({ playersMin: 8, playersMax: 11, playersList: [8, 10, 11], optionalTags: ['chaser', 'physical', key] })).json<Exercise>();
  expect(card).toMatchObject({ playersList: [8, 10, 11], tags: ['chaser'], optionalTags: ['physical', key] });
  expect((await create({ playersStep: 4 })).status).toBe(201);
  expect(await (await create({ realQuadball: true })).json()).toMatchObject({ realQuadball: true });
  expect(old.realQuadball).toBe(false);
  expect(await (await create({ beforeContact: true })).json()).toMatchObject({ beforeContact: true });
  const perSix = [{ name: 'hoopset', qty: 1, perPerson: true, persons: 6 }];
  expect((await (await create({ materials: perSix })).json<Exercise>()).materials).toEqual(perSix);
  for (const bad of [{ playersStep: 0 }, { playersList: [50] }, { playersList: [5.5] }]) expect((await create(bad)).status).toBe(400);
  await call(`/tags/${key}`, { cookie, method: 'DELETE' });
  const cards = await (await call('/exercises', { cookie })).json<Exercise[]>();
  expect(cards.find((e) => e.id === card.id)).toMatchObject({ tags: ['chaser'], optionalTags: ['physical'], version: 2 });
  for (const e of cards.filter((c) => !c.id.startsWith('starter-'))) await call(`/exercises/${e.id}`, { cookie, method: 'DELETE' });
});

it('remembers the creator when someone else edits a card', async () => {
  const [kim, alex] = [await login('Kim'), await login('Alex')];
  const card = await (await call('/exercises', { cookie: kim, body: exercise })).json<Exercise>();
  expect(card).toMatchObject({ createdBy: 'Kim', updatedBy: 'Kim' });
  const edited = await call(`/exercises/${card.id}`, { cookie: alex, method: 'PUT', body: { version: 1, data: exercise } });
  expect(await edited.json()).toMatchObject({ createdBy: 'Kim', updatedBy: 'Alex' });
  const cards = await (await call('/exercises', { cookie: kim })).json<Exercise[]>();
  expect(cards.find((e) => e.id === 'starter-01')!).toMatchObject({ createdBy: 'Peter', updatedBy: 'Peter' });
  await call(`/exercises/${card.id}`, { cookie: kim, method: 'DELETE' });
});

describe('materials', () => {
  const list = async (cookie: string) => (await call('/materials', { cookie })).json<string[]>();
  const add = async (cookie: string, name: string) =>
    (await (await call('/materials', { cookie, body: { name } })).json<{ name: string }>()).name;

  it('needs a session', async () => {
    for (const method of ['GET', 'POST', 'DELETE'])
      expect((await call('/materials?name=hoop', { method, ...(method === 'POST' ? { body: { name: 'x' } } : {}) })).status).toBe(401);
  });

  it('starts without the retired materials, also on the cards', async () => {
    const cookie = await login();
    const pool = await list(cookie);
    expect(pool).toEqual(['sticks', 'hoop', 'hoopset', 'volleyball', 'dodgeball', 'flagset', 'cones', 'agility_ladder', 'tackle_pad']);
    const cards = await (await call('/exercises', { cookie })).json<Exercise[]>();
    for (const { materials } of cards) for (const m of materials) expect(pool).toContain(m.name);
    expect(cards.filter((e) => e.tags.includes('throwing_warmup')).map((e) => e.name)).toEqual(['Einwerfen']);
    expect(cards.find((e) => e.name === 'Spielen (5 vs 5)')!.materials).toEqual([
      { name: 'sticks', qty: 1, perPerson: true },
      { name: 'volleyball', qty: 1, perPerson: false },
      { name: 'dodgeball', qty: 2, perPerson: false },
      { name: 'hoopset', qty: 2, perPerson: false },
    ]);
  });

  it('adds once, recognises known names and removes', async () => {
    const cookie = await login();
    expect(await add(cookie, ' Pylone 50% / groß ')).toBe('Pylone 50% / groß');
    expect(await add(cookie, 'PYLONE 50% / groß')).toBe('Pylone 50% / groß');
    expect(await add(cookie, 'Hütchen')).toBe('cones');
    expect(await list(cookie)).toHaveLength(10);
    await call(`/materials?name=${encodeURIComponent('Pylone 50% / groß')}`, { cookie, method: 'DELETE' });
    expect(await list(cookie)).toHaveLength(9);
    expect((await call('/materials', { cookie, body: { name: ' ' } })).status).toBe(400);
  });
});

describe('tags', () => {
  const list = async (cookie: string) => (await call('/tags', { cookie })).json<TagEntry[]>();

  it('needs a session', async () => {
    expect((await call('/tags')).status).toBe(401);
    expect((await call('/tags', { body: { label: 'x' } })).status).toBe(401);
    for (const method of ['PUT', 'DELETE'])
      expect((await call('/tags/longshots', { method, body: { label: 'x' } })).status).toBe(401);
  });

  it('adds, renames and removes a tag, also from cards', async () => {
    const cookie = await login();
    expect(await list(cookie)).toHaveLength(14);
    const added = await call('/tags', { cookie, body: { label: ' Keeper ' } });
    expect(added.status).toBe(201);
    const { key, label } = await added.json<TagEntry>();
    expect(label).toBe('Keeper');
    expect((await call('/tags', { cookie, body: { label: 'keeper' } })).status).toBe(409);
    const card = await (await call('/exercises', { cookie, body: { ...exercise, tags: ['chaser', key] } })).json<Exercise>();
    expect((await call(`/tags/${key}`, { cookie, method: 'PUT', body: { label: 'Torwart' } })).status).toBe(200);
    expect(await list(cookie)).toContainEqual({ key, label: 'Torwart' });
    const only = await (await call('/exercises', { cookie, body: { ...exercise, tags: [key] } })).json<Exercise>();

    expect((await call(`/tags/${key}`, { cookie, method: 'DELETE' })).status).toBe(200);
    expect(await list(cookie)).toHaveLength(14);
    const cards = await (await call('/exercises', { cookie })).json<Exercise[]>();
    expect(cards.find((e) => e.id === card.id)).toMatchObject({ tags: ['chaser'], version: 2 });
    expect(cards.find((e) => e.id === only.id)!.tags).toEqual([]);
    expect(cards.find((e) => e.id === 'starter-01')).toMatchObject({ tags: ['warmup'], version: 1 });
    for (const e of [card, only]) await call(`/exercises/${e.id}`, { cookie, method: 'DELETE' });
  });

  it('renames built-in tags and back, but never removes those the planner needs', async () => {
    const cookie = await login();
    const rename = (label: string | null) => call('/tags/chaser', { cookie, method: 'PUT', body: { label } });
    await rename('Jäger');
    expect(await list(cookie)).toContainEqual({ key: 'chaser', label: 'Jäger' });
    await rename(null);
    expect(await list(cookie)).toContainEqual({ key: 'chaser', label: null });
    expect((await call('/tags/chaser', { cookie, method: 'DELETE' })).status).toBe(400);
    expect((await call('/tags/nope', { cookie, method: 'PUT', body: { label: 'x' } })).status).toBe(404);
  });
});

describe('calendar', () => {
  it('allows only one stored training per series date', async () => {
    const cookie = await login();
    const s = await (await call('/series', { cookie, body: series })).json<Series>();
    const body = { ...training, seriesId: s.id, seriesDate: '2026-10-08' };
    expect((await call('/trainings', { cookie, body })).status).toBe(201);
    expect((await call('/trainings', { cookie, body })).status).toBe(409);
    expect((await call('/trainings', { cookie, body: { ...body, seriesId: 'missing' } })).status).toBe(404);
  });

  it('finds moved trainings by their old and new date', async () => {
    const cookie = await login();
    const s = await (await call('/series', { cookie, body: series })).json<Series>();
    await call('/trainings', { cookie, body: { ...training, seriesId: s.id, seriesDate: '2026-10-08', date: '2026-11-20' } });
    const count = async (from: string, to: string) =>
      (await (await call(`/trainings?from=${from}&to=${to}`, { cookie })).json<Training[]>()).length;
    expect(await count('2026-10-01', '2026-10-31')).toBe(1);
    expect(await count('2026-11-01', '2026-11-30')).toBe(1);
    expect(await count('2026-12-01', '2026-12-31')).toBe(0);
  });

  it('keeps planned trainings when their series is deleted', async () => {
    const cookie = await login();
    const s = await (await call('/series', { cookie, body: series })).json<Series>();
    await call('/trainings', { cookie, body: { ...training, seriesId: s.id, seriesDate: '2026-10-08' } });
    await call('/trainings', { cookie, body: { ...training, seriesId: s.id, seriesDate: '2026-10-15', date: '2026-10-15', status: 'cancelled' } });
    expect((await call(`/series/${s.id}`, { cookie, method: 'DELETE' })).status).toBe(200);
    const left = await (await call('/trainings?from=2026-10-01&to=2026-10-31', { cookie })).json<Training[]>();
    expect(left.map((t) => [t.date, t.seriesId, t.seriesDate])).toEqual([['2026-10-08', null, null]]);
  });

  it('refuses invalid dates and times', async () => {
    const cookie = await login();
    for (const patch of [{ date: '2026-02-30' }, { startTime: '21:00' }, { startTime: '25:00' }, { seriesDate: '2026-10-08' }])
      expect((await call('/trainings', { cookie, body: { ...training, ...patch } })).status).toBe(400);
    expect((await call('/trainings?from=x', { cookie })).status).toBe(400);
  });
});

it('stores planner defaults for the whole team', async () => {
  const cookie = await login();
  expect(await (await call('/defaults', { cookie })).json()).toBeNull();
  const params = { ...DEFAULT_PARAMS, participants: 20, groupSizes: { beater: 6 } };
  for (let i = 0; i < 2; i++)
    expect((await call('/defaults', { cookie, method: 'PUT', body: params })).status).toBe(200);
  expect(await (await call('/defaults', { cookie: await login('Alex') })).json()).toEqual(params);
});
