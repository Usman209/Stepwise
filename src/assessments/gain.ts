/**
 * Normalized learning gain (Hake): how much of the possible improvement was achieved.
 * g = (post - pre) / (1 - pre). Undefined when pre is already perfect.
 */
export function normalizedGain(pre: number, post: number): number | null {
  if (pre >= 1) return null;
  return Math.round(((post - pre) / (1 - pre)) * 100) / 100;
}

export function summarizeGain(pairs: { pre: number | null; post: number | null }[]) {
  const both = pairs.filter(
    (p): p is { pre: number; post: number } => p.pre !== null && p.post !== null,
  );
  const avg = (xs: number[]) =>
    xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 100) / 100 : null;
  const gains = both
    .map((p) => normalizedGain(p.pre, p.post))
    .filter((g): g is number => g !== null);
  return {
    learners: pairs.length,
    withPre: pairs.filter((p) => p.pre !== null).length,
    withBoth: both.length,
    avgPre: avg(both.map((p) => p.pre)),
    avgPost: avg(both.map((p) => p.post)),
    avgNormalizedGain: avg(gains),
  };
}
