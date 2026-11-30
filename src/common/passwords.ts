import { createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt);

export async function hashSecret(secret: string): Promise<string> {
  const salt = randomBytes(16);
  const derived = await scryptAsync(secret, salt, 32);
  if (!Buffer.isBuffer(derived)) {
    throw new Error('scrypt failed');
  }
  return `scrypt$${salt.toString('base64url')}$${derived.toString('base64url')}`;
}

export async function verifySecret(
  secret: string,
  stored: string | null | undefined,
): Promise<boolean> {
  if (!stored) {
    return false;
  }
  const [algo, saltB64, hashB64] = stored.split('$');
  if (algo !== 'scrypt' || !saltB64 || !hashB64) {
    return false;
  }
  const salt = Buffer.from(saltB64, 'base64url');
  const expected = Buffer.from(hashB64, 'base64url');
  const derived = await scryptAsync(secret, salt, expected.length);
  if (!Buffer.isBuffer(derived) || derived.length !== expected.length) {
    return false;
  }
  return timingSafeEqual(derived, expected);
}

/**
 * PINs are 4 to 6 digits, so the hash is deterministic and can be compared
 * with the other active operators. The pepper is the cookie secret.
 */
export function hashPin(pin: string): string {
  const pepper = process.env.COOKIE_SECRET;
  if (!pepper) {
    throw new Error('COOKIE_SECRET is not set');
  }
  const digest = createHmac('sha256', pepper).update(pin).digest('base64url');
  return `hmac$${digest}`;
}

export function verifyPin(
  pin: string,
  stored: string | null | undefined,
): boolean {
  if (!stored) {
    return false;
  }
  const expected = Buffer.from(hashPin(pin));
  const actual = Buffer.from(stored);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
