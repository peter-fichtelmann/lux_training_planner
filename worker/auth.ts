import type { Context, MiddlewareHandler } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import type { AppEnv, Env } from './env.ts';

const COOKIE = '__Host-lux_session';
const SESSION_SECONDS = 180 * 24 * 60 * 60;
const RENEW_AFTER_SECONDS = 24 * 60 * 60;

const ATTEMPT_WINDOW_SECONDS = 15 * 60;
export const MAX_ATTEMPTS = 10;

const encoder = new TextEncoder();
const now = () => Math.floor(Date.now() / 1000);

function toBase64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text.replaceAll('-', '+').replaceAll('_', '/'));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

/** The key depends on the team password, so changing the password ends every session. */
async function sessionKey(env: Env): Promise<CryptoKey> {
  const material = await crypto.subtle.digest(
    'SHA-256',
    encoder.encode(JSON.stringify([env.SESSION_SECRET, env.TEAM_PASSWORD])),
  );
  return crypto.subtle.importKey('raw', material, { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
    'verify',
  ]);
}

export async function startSession(c: Context<AppEnv>, name: string): Promise<void> {
  const payload = encoder.encode(JSON.stringify({ name, iat: now() }));
  const signature = await crypto.subtle.sign('HMAC', await sessionKey(c.env), payload);
  setCookie(c, COOKIE, `${toBase64Url(payload)}.${toBase64Url(new Uint8Array(signature))}`, {
    path: '/',
    secure: true,
    httpOnly: true,
    sameSite: 'Strict',
    maxAge: SESSION_SECONDS,
  });
}

export function endSession(c: Context<AppEnv>): void {
  setCookie(c, COOKIE, '', {
    path: '/',
    secure: true,
    httpOnly: true,
    sameSite: 'Strict',
    maxAge: 0,
  });
}

async function readSession(c: Context<AppEnv>): Promise<{ name: string; iat: number } | null> {
  const [payload, signature] = (getCookie(c, COOKIE) ?? '').split('.');
  if (!payload || !signature) return null;
  try {
    const bytes = fromBase64Url(payload);
    const valid = await crypto.subtle.verify(
      'HMAC',
      await sessionKey(c.env),
      fromBase64Url(signature),
      bytes,
    );
    if (!valid) return null;
    const session = JSON.parse(new TextDecoder().decode(bytes)) as { name: string; iat: number };
    return now() - session.iat < SESSION_SECONDS ? session : null;
  } catch {
    return null;
  }
}

export const requireSession: MiddlewareHandler<AppEnv> = async (c, next) => {
  const session = await readSession(c);
  if (!session) return c.json({ error: 'unauthorized' }, 401);
  c.set('trainer', session.name);
  if (now() - session.iat > RENEW_AFTER_SECONDS) await startSession(c, session.name);
  await next();
};

/** Blocks writes that another website triggers in a trainer's browser. */
export const requireSameOrigin: MiddlewareHandler<AppEnv> = async (c, next) => {
  const isRead = c.req.method === 'GET' || c.req.method === 'HEAD';
  if (!isRead && c.req.header('Origin') !== new URL(c.req.url).origin)
    return c.json({ error: 'forbidden' }, 403);
  await next();
};

async function sha256(text: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(text)));
}

export async function passwordMatches(env: Env, password: string): Promise<boolean> {
  const [given, expected] = await Promise.all([sha256(password), sha256(env.TEAM_PASSWORD)]);
  return crypto.subtle.timingSafeEqual(given, expected);
}

/** IPv6 users control a whole /64 network, so it counts as one address. */
function clientNetwork(ip: string): string {
  if (!ip.includes(':')) return ip;
  const [head = '', tail] = ip.split('::');
  const left = head.split(':').filter(Boolean);
  const right = tail === undefined ? [] : tail.split(':').filter(Boolean);
  const zeros = Array<string>(Math.max(0, 8 - left.length - right.length)).fill('0');
  return [...left, ...zeros, ...right].slice(0, 4).join(':');
}

/**
 * Counts login attempts per address. Each attempt is stored before the password is
 * checked, so parallel requests cannot get around the limit.
 */
export async function loginLimiter(c: Context<AppEnv>) {
  const network = clientNetwork(c.req.header('CF-Connecting-IP') ?? 'unknown');
  const ip = toBase64Url(await sha256(`${c.env.SESSION_SECRET}|${network}`));
  const since = now() - ATTEMPT_WINDOW_SECONDS;
  const count = async () =>
    (await c.env.DB.prepare('SELECT COUNT(*) AS n FROM login_attempts WHERE ip_hash = ? AND at > ?')
      .bind(ip, since)
      .first<number>('n')) ?? 0;
  return {
    /** Registers an attempt; false if this address has to wait. */
    async allow(): Promise<boolean> {
      if ((await count()) >= MAX_ATTEMPTS) return false;
      await c.env.DB.prepare('INSERT INTO login_attempts (ip_hash, at) VALUES (?, ?)')
        .bind(ip, now())
        .run();
      return (await count()) <= MAX_ATTEMPTS;
    },
    async clear(): Promise<void> {
      await c.env.DB.prepare('DELETE FROM login_attempts WHERE ip_hash = ? OR at < ?')
        .bind(ip, since)
        .run();
    },
  };
}
