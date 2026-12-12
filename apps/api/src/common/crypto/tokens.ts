import { createHmac, randomBytes } from 'node:crypto';

/** 256-bit random token, URL-safe. */
export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

/**
 * Keyed hash for storing high-entropy tokens (refresh tokens, invite tokens, login codes).
 * HMAC with a server secret means a leaked DB alone cannot be used to forge lookups.
 */
export function hashToken(token: string, key: string): string {
  return createHmac('sha256', key).update(token).digest('hex');
}
