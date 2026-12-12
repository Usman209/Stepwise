/** Only same-site relative paths are allowed as post-login destinations (no open redirects). */
export function safeNext(next: string | string[] | undefined, fallback = "/tracks"): string {
  const v = Array.isArray(next) ? next[0] : next;
  if (!v || !v.startsWith("/") || v.startsWith("//") || v.startsWith("/\\")) return fallback;
  return v;
}

export function one(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}
