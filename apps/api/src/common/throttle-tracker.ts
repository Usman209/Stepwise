import { createHash, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import { JwtService } from '@nestjs/jwt';
import type { ThrottlerGetTrackerFunction } from '@nestjs/throttler';

type Req = { ip?: string; headers?: Record<string, unknown>; body?: unknown };

/**
 * Real client address. Web traffic arrives from the Next.js BFF, which forwards the browser's
 * IP in x-client-ip; that header is trusted only together with the shared BFF secret.
 */
export function clientIp(req: Req, bffSecret?: string): string {
  const h = req.headers ?? {};
  const given = h['x-bff-secret'];
  const fwd = h['x-client-ip'];
  if (bffSecret && typeof given === 'string' && typeof fwd === 'string' && isIP(fwd)) {
    const a = Buffer.from(given);
    const b = Buffer.from(bffSecret);
    if (a.length === b.length && timingSafeEqual(a, b)) return fwd;
  }
  return req.ip ?? 'unknown';
}

const short = (s: string) => createHash('sha256').update(s).digest('base64url').slice(0, 16);

/**
 * Who a rate limit applies to. A whole university lab often shares one public IP (NAT), so:
 * - signed-in requests count per user (the token is verified here, so a forged `sub` can't
 *   spread one client over many buckets);
 * - sign-in/sign-up count per IP + email, so 40 classmates can log in together while
 *   guessing one account's password stays limited;
 * - everything else counts per IP.
 * A separate, generous per-IP throttler (see app.module) still caps any single address.
 */
export function userOrIpTracker(
  accessSecret: string,
  bffSecret?: string,
): ThrottlerGetTrackerFunction {
  const jwt = new JwtService({ secret: accessSecret, verifyOptions: { algorithms: ['HS256'] } });
  return (req: Req) => {
    const auth = req.headers?.authorization;
    if (typeof auth === 'string' && auth.startsWith('Bearer ')) {
      try {
        const p = jwt.verify<{ sub?: unknown }>(auth.slice(7));
        if (typeof p.sub === 'string') return `u:${p.sub}`;
      } catch {
        // Invalid or expired: fall back to the IP; the auth guard rejects the request anyway.
      }
    }
    const email = (req.body as { email?: unknown } | undefined)?.email;
    const ip = clientIp(req, bffSecret);
    // Hash, not the address itself: tracker keys can end up in Redis.
    return typeof email === 'string' && email.length <= 320
      ? `ip:${ip}:e:${short(email.trim().toLowerCase())}`
      : `ip:${ip}`;
  };
}

export const ipTracker =
  (bffSecret?: string): ThrottlerGetTrackerFunction =>
  (req: Req) =>
    `ip:${clientIp(req, bffSecret)}`;
