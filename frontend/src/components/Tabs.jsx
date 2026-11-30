import { useRef } from 'react';
import './Tabs.css';

/**
 * Tab bar with optional counts. Keyboard follows the ARIA tabs pattern:
 * ←/→ move and select, Home/End jump; only the selected tab is in the Tab order.
 * Props: label, idPrefix, tabs [{ id, label, count? }], value, onChange(id)
 */
export default function Tabs({ label, idPrefix = 'tab', tabs, value, onChange }) {
  const refs = useRef({});

  function onKeyDown(e) {
    const idx = tabs.findIndex((t) => t.id === value);
    let next = null;
    if (e.key === 'ArrowRight') next = (idx + 1) % tabs.length;
    else if (e.key === 'ArrowLeft') next = (idx - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = tabs.length - 1;
    if (next === null) return;
    e.preventDefault();
    const id = tabs[next].id;
    onChange(id);
    refs.current[id]?.focus();
  }

  return (
    <div className="tabs" role="tablist" aria-label={label} onKeyDown={onKeyDown}>
      {tabs.map((t) => {
        const selected = t.id === value;
        const hasCount = typeof t.count === 'number';
        return (
          <button
            key={t.id}
            ref={(el) => {
              refs.current[t.id] = el;
            }}
            type="button"
            role="tab"
            id={`${idPrefix}-${t.id}`}
            aria-label={hasCount ? `${t.label} (${t.count.toLocaleString()})` : undefined}
            aria-selected={selected}
            aria-controls={`panel-${t.id}`}
            tabIndex={selected ? 0 : -1}
            className={`tabs__tab${selected ? ' tabs__tab--active' : ''}`}
            onClick={() => onChange(t.id)}
          >
            <span>{t.label}</span>
            {hasCount && (
              <span className="tabs__count" aria-hidden="true">
                {t.count.toLocaleString()}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
