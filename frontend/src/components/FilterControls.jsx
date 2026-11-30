import { useCallback, useEffect, useRef, useState } from 'react';
import './FilterControls.css';

/** Ticked values -> comma list for multi-value params (e.g. ecosystem=npm,PyPI). '' when none. */
export function toCsv(values) {
  return values.join(',');
}

/** Ticked values of a true/false filter -> 'true' | 'false', or '' when none or both are ticked. */
export function toBinary(values) {
  return values.length === 1 ? values[0] : '';
}

const EMPTY = [];

function sameValues(a, b) {
  return a.length === b.length && a.every((v) => b.includes(v));
}

const SVG = { viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', 'aria-hidden': true, focusable: false };

/** One row of filters above the content they scope. */
export function FilterBar({ children, label = 'Filters' }) {
  return (
    <div className="filter-bar" role="search" aria-label={label}>
      {children}
    </div>
  );
}

/** Search box with a leading icon. The label is visually hidden; the placeholder says what's searched. */
export function SearchField({ id, label = 'Search', placeholder, value, onChange, maxLength = 100 }) {
  return (
    <div className="filter-search">
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <svg {...SVG} className="filter-search__icon" strokeWidth="1.6" strokeLinecap="round">
        <circle cx="7" cy="7" r="4.5" />
        <path d="M10.5 10.5 14 14" />
      </svg>
      <input
        id={id}
        type="search"
        className="filter-search__input"
        placeholder={placeholder}
        maxLength={maxLength}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

/**
 * Dropdown filter with checkbox options ("Ecosystem  npm, PyPI ▾").
 * Nothing ticked = no filter ("All"). Opens a panel; keyboard: ↑/↓, Home/End,
 * Space/Enter to tick, Escape to close.
 * Props: id, label, options [{ value, label, count? }], value: string[], onChange(string[]),
 *        defaultValue? (string[], default []): the unfiltered state. It isn't highlighted, and Clear returns to it.
 */
export function FilterSelect({ id, label, value, onChange, options, defaultValue = EMPTY }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const triggerRef = useRef(null);
  const optionRefs = useRef([]);
  const listId = `${id}-list`;

  const selected = new Set(value);
  const active = !sameValues(value, defaultValue);
  const chosen = options.filter((o) => selected.has(o.value));
  const summary = chosen.length === 0 ? 'All' : chosen.length <= 2 ? chosen.map((o) => o.label).join(', ') : `${chosen.length} selected`;

  const close = useCallback((restoreFocus) => {
    setOpen(false);
    if (restoreFocus) triggerRef.current?.focus();
  }, []);

  // Close on outside click.
  useEffect(() => {
    if (!open) return undefined;
    function onPointerDown(e) {
      if (!rootRef.current?.contains(e.target)) close(false);
    }
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [open, close]);

  // On open, focus the first ticked option (or the first option). Only runs when the panel opens.
  const valueRef = useRef(value);
  valueRef.current = value;
  useEffect(() => {
    if (!open) return;
    const first = Math.max(0, options.findIndex((o) => valueRef.current.includes(o.value)));
    optionRefs.current[first]?.focus();
  }, [open, options]);

  function toggle(optValue) {
    const next = selected.has(optValue) ? value.filter((v) => v !== optValue) : [...value, optValue];
    // Keep the options' own order so the summary reads consistently.
    onChange(options.map((o) => o.value).filter((v) => next.includes(v)));
  }

  function onTriggerKeyDown(e) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setOpen(true);
    } else if (e.key === 'Escape' && open) {
      e.preventDefault();
      close(true);
    }
  }

  function onListKeyDown(e) {
    const idx = optionRefs.current.indexOf(document.activeElement);
    const last = options.length - 1;
    const focusAt = (i) => optionRefs.current[i]?.focus();
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        focusAt(idx >= last ? 0 : idx + 1);
        break;
      case 'ArrowUp':
        e.preventDefault();
        focusAt(idx <= 0 ? last : idx - 1);
        break;
      case 'Home':
        e.preventDefault();
        focusAt(0);
        break;
      case 'End':
        e.preventDefault();
        focusAt(last);
        break;
      case ' ':
      case 'Enter':
        if (idx >= 0) {
          e.preventDefault();
          toggle(options[idx].value);
        }
        break;
      case 'Escape':
        e.preventDefault();
        e.stopPropagation();
        close(true);
        break;
      case 'Tab':
        close(false);
        break;
      default:
    }
  }

  return (
    <div ref={rootRef} className={`filter-select${active ? ' filter-select--active' : ''}${open ? ' filter-select--open' : ''}`}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        className="filter-select__trigger"
        aria-label={`${label}: ${summary}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => (open ? close(false) : setOpen(true))}
        onKeyDown={onTriggerKeyDown}
      >
        <span className="filter-select__label">{label}</span>
        <span className="filter-select__value">{summary}</span>
        <svg {...SVG} className="filter-select__chevron" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="m4 6 4 4 4-4" />
        </svg>
      </button>

      {open && (
        <div className="filter-select__panel">
          <div
            id={listId}
            role="listbox"
            aria-multiselectable="true"
            aria-label={label}
            className="filter-select__list"
            onKeyDown={onListKeyDown}
          >
            {options.map((opt, i) => {
              const isOn = selected.has(opt.value);
              return (
                <div
                  key={opt.value}
                  ref={(el) => {
                    optionRefs.current[i] = el;
                  }}
                  role="option"
                  aria-label={typeof opt.count === 'number' ? `${opt.label} (${opt.count.toLocaleString()})` : undefined}
                  aria-selected={isOn}
                  tabIndex={-1}
                  className={`filter-select__option${isOn ? ' filter-select__option--on' : ''}`}
                  onClick={() => toggle(opt.value)}
                >
                  <span className="filter-check" aria-hidden="true">
                    <svg {...SVG} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="m4 8.5 2.5 2.5L12 5.5" />
                    </svg>
                  </span>
                  <span className="filter-select__option-label">{opt.label}</span>
                  {typeof opt.count === 'number' && (
                    <span className="filter-select__count">{opt.count.toLocaleString()}</span>
                  )}
                </div>
              );
            })}
          </div>
          {active && (
            <div className="filter-select__footer">
              <button
                type="button"
                className="filter-select__reset"
                onClick={() => {
                  onChange(defaultValue);
                  close(true);
                }}
              >
                Clear
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** Quiet text button at the end of the row; only render it when a filter is set. */
export function ClearFiltersButton({ onClick }) {
  return (
    <button type="button" className="filter-clear" onClick={onClick}>
      Clear filters
    </button>
  );
}
