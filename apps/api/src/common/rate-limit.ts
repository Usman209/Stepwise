/**
 * Per-route rate limits, per client IP per minute. Read per request from AUTH_RATE_LIMIT_PER_MIN
 * (validated in EnvVars, default 10) so tests and deployments can tune them.
 */
const authBase = () => {
  const n = Number(process.env.AUTH_RATE_LIMIT_PER_MIN);
  return Number.isInteger(n) && n > 0 ? n : 10;
};

/** Credential endpoints: login, register, Google code exchange. */
export const AUTH_THROTTLE = { default: { ttl: 60_000, limit: () => authBase() } };
/** Token refresh and invitation lookups: 3x the credential limit. */
export const SESSION_THROTTLE = { default: { ttl: 60_000, limit: () => authBase() * 3 } };
