/** Small, dependency-free SVG charts. Each one states its empty state instead of drawing placeholder data. */
export type Bar = { label: string; value: number; note?: string };

/**
 * `caption` shows the figure's label as visible text. `aligned` gives every row (and every chart drawn with it) the same
 * label, track and value columns, so equal values have equal fill lengths across charts.
 */
export function Bars({ data, max, unit = "", empty, label, caption, aligned }: { data: Bar[]; max?: number; unit?: string; empty: string; label: string; caption?: boolean; aligned?: boolean }) {
  if (!data.length) return <div className="chart empty-chart" role="img" aria-label={`${label}: ${empty}`}><p className="muted">{empty}</p></div>;
  const m = max ?? Math.max(...data.map((d) => d.value), 1e-9);
  return (
    <figure className="chart" aria-label={caption ? undefined : label}>
      {caption && <figcaption className="bars-cap">{label}</figcaption>}
      <ul className={aligned ? "bars aligned" : "bars"}>{data.map((d) => (
        <li key={d.label}><span className="bar-l">{d.label}</span><span className="bar-t" aria-hidden="true"><span className="bar-f" style={{ width: `${Math.max(2, (d.value / m) * 100)}%` }} /></span><span className="bar-v num">{d.note ?? `${d.value}${unit}`}</span></li>
      ))}</ul>
    </figure>
  );
}

/** Predicted probability against observed hit rate, per 10-point bucket. The diagonal is perfect calibration. */
export function Calibration({ points, empty }: { points: { p: number; hit: number; n: number }[]; empty: string }) {
  if (!points.length) return <div className="chart empty-chart" role="img" aria-label={`Calibration: ${empty}`}><p className="muted">{empty}</p></div>;
  const x = (v: number) => 24 + v * 260, y = (v: number) => 176 - v * 160;
  return (
    <figure className="chart">
      <svg viewBox="0 0 300 200" role="img" aria-label="Calibration chart: predicted probability against observed win rate">
        <line x1={x(0)} y1={y(0)} x2={x(1)} y2={y(1)} className="axis" strokeDasharray="4 4" />
        <line x1={x(0)} y1={y(0)} x2={x(1)} y2={y(0)} className="axis" /><line x1={x(0)} y1={y(0)} x2={x(0)} y2={y(1)} className="axis" />
        {points.map((p) => <circle key={p.p} cx={x(p.p)} cy={y(p.hit)} r={3 + Math.min(p.n, 10)} className="dot-mint" />)}
        <text x={x(0)} y="196" className="tick">0%</text><text x={x(1) - 24} y="196" className="tick">100%</text>
      </svg>
      <figcaption className="fine">Dots: predicted probability (across) against how often those picks won (up). Size grows with the number of picks.</figcaption>
    </figure>
  );
}

/** Running total over time, for hypothetical ROI in units. */
export function Line({ values, empty, label }: { values: number[]; empty: string; label: string }) {
  if (values.length < 2) return <div className="chart empty-chart" role="img" aria-label={`${label}: ${empty}`}><p className="muted">{empty}</p></div>;
  const lo = Math.min(0, ...values), hi = Math.max(0, ...values), span = hi - lo || 1;
  const pts = values.map((v, i) => `${10 + (i / (values.length - 1)) * 280},${150 - ((v - lo) / span) * 130}`).join(" ");
  return (
    <figure className="chart">
      <svg viewBox="0 0 300 160" role="img" aria-label={`${label}, latest ${values[values.length - 1].toFixed(2)} units`}>
        <line x1="10" x2="290" y1={150 - ((0 - lo) / span) * 130} y2={150 - ((0 - lo) / span) * 130} className="axis" strokeDasharray="4 4" />
        <polyline points={pts} className="line-mint" />
      </svg>
    </figure>
  );
}

/** Two probabilities side by side: the Swarm's own estimate and the bookmaker's no-vig price. */
export function Compare({ swarm, book }: { swarm?: number; book?: number }) {
  const row = (l: string, v: number | undefined, cls: string) => (
    <div className="cmp-row"><span>{l}</span><span className="bar-t" aria-hidden="true"><span className={`bar-f ${cls}`} style={{ width: `${(v ?? 0) * 100}%` }} /></span><span className="num">{v === undefined ? "n/a" : `${(v * 100).toFixed(1)}%`}</span></div>
  );
  return <div className="cmp">{row("Swarm", swarm, "")}{row("Bookmaker", book, "book")}</div>;
}
