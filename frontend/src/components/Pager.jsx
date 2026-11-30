import './Pager.css';

/**
 * "1-10 of 45 · Previous · Page 1 of 5 · Next" under a table. Renders nothing for a single page.
 * Props: label (accessible name), page, pageSize, total, onChange(page)
 */
export default function Pager({ label, page, pageSize, total, onChange }) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  if (totalPages <= 1) return null;
  const current = Math.min(Math.max(1, page), totalPages);
  const from = (current - 1) * pageSize + 1;
  const to = Math.min(current * pageSize, total);

  return (
    <nav className="pager" aria-label={label}>
      <span className="muted">
        {from}-{to} of {total}
      </span>
      <div className="pager__btns">
        <button type="button" className="btn btn--small" disabled={current <= 1} onClick={() => onChange(current - 1)}>
          Previous
        </button>
        <span aria-live="polite">
          Page {current} of {totalPages}
        </span>
        <button
          type="button"
          className="btn btn--small"
          disabled={current >= totalPages}
          onClick={() => onChange(current + 1)}
        >
          Next
        </button>
      </div>
    </nav>
  );
}
