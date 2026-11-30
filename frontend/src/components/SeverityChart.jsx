import { useLayoutEffect, useRef, useState } from 'react';
import './SeverityChart.css';

// Block order = severity order. "Other" folds none + unknown, shown only when present.
const PARTS = [
  { key: 'critical', label: 'Critical' },
  { key: 'high', label: 'High' },
  { key: 'medium', label: 'Medium' },
  { key: 'low', label: 'Low' },
  { key: 'other', label: 'Other' },
];

function share(value, total) {
  const pct = (value / total) * 100;
  if (pct > 0 && pct < 1) return '<1%';
  return `${Math.round(pct)}%`;
}

/**
 * Tall segmented bar: how the findings split by severity.
 * Each block is a button (hover/focus shows the details; click filters like the cards).
 * Props: title, counts { critical, high, medium, low, none, unknown }, selected, onSelect(key)
 */
export default function SeverityChart({ title, counts, selected = '', onSelect }) {
  const values = {
    critical: counts?.critical || 0,
    high: counts?.high || 0,
    medium: counts?.medium || 0,
    low: counts?.low || 0,
    other: (counts?.none || 0) + (counts?.unknown || 0),
  };
  const parts = PARTS.filter((p) => values[p.key] > 0);
  const total = parts.reduce((sum, p) => sum + values[p.key], 0);

  const barRef = useRef(null);
  const [fits, setFits] = useState({});
  const [tip, setTip] = useState(null); // { key, left }

  // A share label is printed inside its block only when it fits with padding; measure, don't guess.
  useLayoutEffect(() => {
    const bar = barRef.current;
    if (!bar) return undefined;
    function measure() {
      const next = {};
      bar.querySelectorAll('[data-part]').forEach((block) => {
        const label = block.querySelector('.sev-chart__share');
        next[block.dataset.part] = Boolean(label) && label.scrollWidth + 16 <= block.clientWidth;
      });
      setFits((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
    }
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(measure);
    ro.observe(bar);
    return () => ro.disconnect();
  }, [total, values.critical, values.high, values.medium, values.low, values.other]);

  if (total === 0) return null;

  function showTip(key, el) {
    setTip({ key, left: el.offsetLeft + el.offsetWidth / 2 });
  }

  const tipPart = tip && parts.find((p) => p.key === tip.key);
  const canFilter = typeof onSelect === 'function';

  return (
    <section className="card sev-chart" aria-label={title}>
      <div className="sev-chart__head">
        <h2 className="sev-chart__title">{title}</h2>
        <span className="sev-chart__total muted">
          {total.toLocaleString()} {total === 1 ? 'finding' : 'findings'}
        </span>
      </div>

      <div className="sev-chart__plot">
        <div className="sev-chart__bar" ref={barRef} onMouseLeave={() => setTip(null)}>
          {parts.map((p) => {
            const value = values[p.key];
            const isSelected = selected === p.key;
            const dimmed = selected && !isSelected;
            return (
              <button
                key={p.key}
                type="button"
                data-part={p.key}
                className={`sev-chart__block sev-chart__block--${p.key}${dimmed ? ' sev-chart__block--dim' : ''}`}
                style={{ flexGrow: value }}
                aria-label={`${p.label}: ${value.toLocaleString()} ${value === 1 ? 'finding' : 'findings'}, ${share(value, total)}`}
                aria-pressed={canFilter && p.key !== 'other' ? isSelected : undefined}
                disabled={!canFilter || p.key === 'other'}
                onClick={() => canFilter && p.key !== 'other' && onSelect(p.key)}
                onMouseEnter={(e) => showTip(p.key, e.currentTarget)}
                onFocus={(e) => showTip(p.key, e.currentTarget)}
                onBlur={() => setTip(null)}
              >
                <span className={`sev-chart__share${fits[p.key] ? '' : ' sev-chart__share--hidden'}`} aria-hidden="true">
                  {share(value, total)}
                </span>
              </button>
            );
          })}
        </div>

        {tipPart && (
          <div className="sev-chart__tip" role="presentation" style={{ left: tip.left }}>
            <span className="sev-chart__tip-value">
              {values[tipPart.key].toLocaleString()} · {share(values[tipPart.key], total)}
            </span>
            <span className="sev-chart__tip-label">
              <span className={`sev-chart__key sev-chart__key--${tipPart.key}`} aria-hidden="true" />
              {tipPart.label}
            </span>
          </div>
        )}
      </div>

      <ul className="sev-chart__legend" aria-hidden="true">
        {parts.map((p) => (
          <li key={p.key}>
            <span className={`sev-chart__swatch sev-chart__swatch--${p.key}`} />
            {p.label}
          </li>
        ))}
      </ul>

      {/* Table view: every value reachable without hover. */}
      <table className="sr-only">
        <caption>{title}</caption>
        <thead>
          <tr>
            <th scope="col">Severity</th>
            <th scope="col">Findings</th>
            <th scope="col">Share</th>
          </tr>
        </thead>
        <tbody>
          {parts.map((p) => (
            <tr key={p.key}>
              <th scope="row">{p.label}</th>
              <td>{values[p.key]}</td>
              <td>{share(values[p.key], total)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
