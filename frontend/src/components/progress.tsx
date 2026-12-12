export function ProgressBar({ passed, total }: { passed: number; total: number }) {
  const pct = total ? Math.round((passed / total) * 100) : 0;
  return (
    <div className="progress" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
      <span style={{ width: `${pct}%` }} />
    </div>
  );
}
