import { createHmac, timingSafeEqual } from 'node:crypto';
import type { CookieOptions, Response } from 'express';

export const SESSION_COOKIE = 'carpos_session';

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

function secret(): string | null {
  const value = process.env.COOKIE_SECRET;
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function cookieOptions(): CookieOptions {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: WEEK_MS,
  };
}

export function writeSessionCookie(res: Response, userId: string): void {
  const key = secret();
  if (!key) {
    throw new Error('COOKIE_SECRET is not set');
  }
  const body = Buffer.from(JSON.stringify({ userId }), 'utf8').toString(
    'base64url',
  );
  const sig = createHmac('sha256', key).update(body).digest('base64url');
  res.cookie(SESSION_COOKIE, `${body}.${sig}`, cookieOptions());
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE, { path: '/' });
}

export function readSessionUserId(
  cookieHeader: string | undefined,
): string | null {
  const token = readCookie(cookieHeader, SESSION_COOKIE);
  if (!token) {
    return null;
  }
  const key = secret();
  if (!key) {
    return null;
  }
  const dot = token.indexOf('.');
  if (dot <= 0) {
    return null;
  }
  const body = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = createHmac('sha256', key).update(body).digest('base64url');
  const actualBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expected);
  if (
    actualBuf.length !== expectedBuf.length ||
    !timingSafeEqual(actualBuf, expectedBuf)
  ) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(
      Buffer.from(body, 'base64url').toString('utf8'),
    );
    if (!parsed || typeof parsed !== 'object' || !('userId' in parsed)) {
      return null;
    }
    const userId = parsed.userId;
    return typeof userId === 'string' && userId.length > 0 ? userId : null;
  } catch {
    return null;
  }
}

function readCookie(header: string | undefined, name: string): string | null {
  if (!header) {
    return null;
  }
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) {
      continue;
    }
    const key = part.slice(0, eq).trim();
    if (key !== name) {
      continue;
    }
    return decodeURIComponent(part.slice(eq + 1).trim());
  }
  return null;
}
