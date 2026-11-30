import './StatCard.css';

/**
 * A summary number that toggles a filter. Used as a row of cards where one card
 * is always selected (the "all" card when no filter is active).
 * Props: label, value, detail?, tone? ('danger'), swatch? (severity key: a colour key matching the chart), pressed, onClick
 */
export default function StatCard({ label, value, detail, tone, swatch, pressed, onClick }) {
  return (
    <button
      type="button"
      className={`stat-card${pressed ? ' stat-card--pressed' : ''}`}
      aria-pressed={pressed}
      onClick={onClick}
    >
      <span className="stat-card__label">
        {swatch && <span className={`stat-card__swatch stat-card__swatch--${swatch}`} aria-hidden="true" />}
        {label}
      </span>
      <span className={`stat-card__value${tone ? ` stat-card__value--${tone}` : ''}`}>
        {Number(value || 0).toLocaleString()}
      </span>
      {detail && <span className="stat-card__detail muted">{detail}</span>}
    </button>
  );
}

/** Grid wrapper for a row of StatCards. */
export function StatCardRow({ label, children }) {
  return (
    <section className="stat-cards" aria-label={label}>
      {children}
    </section>
  );
}
