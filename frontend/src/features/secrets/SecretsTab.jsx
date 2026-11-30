import { useCallback, useEffect, useState } from 'react';
import { listSecrets, updateSecret } from '../../api/secrets.js';
import SeverityBadge from '../../components/SeverityBadge.jsx';
import { EmptyState, ErrorState, Loading } from '../../components/StateMessage.jsx';
import useDebouncedValue from '../../lib/useDebouncedValue.js';
import './SecretsTab.css';

const SEVERITY_CARDS = [
  { key: 'critical', label: 'Critical' },
  { key: 'high', label: 'High' },
  { key: 'medium', label: 'Medium' },
  { key: 'low', label: 'Low' },
];

/**
 * Displays redacted secret-pattern findings for the selected repository.
 * Props: repoId, role ('admin' | 'analyst' | 'viewer'), refreshKey
 */
export default function SecretsTab({ repoId, role, refreshKey = 0 }) {
  const [searchText, setSearchText] = useState('');
  const q = useDebouncedValue(searchText.trim(), 300);

  const [statusFilter, setStatusFilter] = useState('open');
  const [severity, setSeverity] = useState('');
  const [state, setState] = useState({ status: 'loading', data: null, error: null });
  const [reloadKey, setReloadKey] = useState(0);

  // Inline ignore-reason state for the currently selected secret row.
  const [ignoringId, setIgnoringId] = useState(null);
  const [ignoreReason, setIgnoreReason] = useState('');
  const [mutatingId, setMutatingId] = useState(null);
  const [actionError, setActionError] = useState(null);

  const canEdit = role === 'admin' || role === 'analyst';

  useEffect(() => {
    let cancelled = false;
    const params = { status: statusFilter };
    if (q) params.q = q;
    if (severity) params.severity = severity;

    setState((prev) => ({
      ...prev,
      status: prev.data ? 'refreshing' : 'loading',
      error: null,
    }));

    listSecrets(repoId, params).then(
      (data) => !cancelled && setState({ status: 'ready', data, error: null }),
      (error) => !cancelled && setState({ status: 'error', data: null, error }),
    );

    return () => {
      cancelled = true;
    };
  }, [repoId, statusFilter, q, severity, refreshKey, reloadKey]);

  const retry = useCallback(() => setReloadKey((k) => k + 1), []);

  function clearFilters() {
    setSearchText('');
    setSeverity('');
    setStatusFilter('open');
  }

  async function handleIgnoreSubmit(e, secretId) {
    e.preventDefault();
    const reason = ignoreReason.trim();
    if (reason.length < 5 || reason.length > 500) {
      setActionError('Please enter an ignore reason between 5 and 500 characters.');
      return;
    }

    setMutatingId(secretId);
    setActionError(null);
    try {
      await updateSecret(secretId, { status: 'ignored', reason });
      setIgnoringId(null);
      setIgnoreReason('');
      setReloadKey((k) => k + 1);
    } catch (err) {
      setActionError(err?.message || 'Could not ignore secret finding.');
    } finally {
      setMutatingId(null);
    }
  }

  async function handleReopen(secretId) {
    setMutatingId(secretId);
    setActionError(null);
    try {
      await updateSecret(secretId, { status: 'open' });
      setReloadKey((k) => k + 1);
    } catch (err) {
      setActionError(err?.message || 'Could not re-open secret finding.');
    } finally {
      setMutatingId(null);
    }
  }

  if (state.status === 'loading') {
    return (
      <div className="card">
        <Loading label="Loading secret findings..." />
      </div>
    );
  }

  if (state.status === 'error') {
    return (
      <div className="card">
        <ErrorState
          title="Could not load secret findings"
          message={state.error?.message}
          onRetry={retry}
        />
      </div>
    );
  }

  const data = state.data;
  const counts = data?.counts || { critical: 0, high: 0, medium: 0, low: 0 };
  const totalCount = counts.critical + counts.high + counts.medium + counts.low;
  const filtersActive = Boolean(q || severity || statusFilter !== 'open');

  return (
    <div className="secrets">
      <div className="secrets__cards" role="list" aria-label="Secrets severity summary">
        <div className="card secrets__card" role="listitem">
          <div className="secrets__card-value">{totalCount}</div>
          <div className="muted">
            {statusFilter === 'ignored' ? 'Total ignored' : statusFilter === 'all' ? 'Total secrets' : 'Total open'}
          </div>
        </div>

        {SEVERITY_CARDS.map((card) => {
          const active = severity === card.key;
          return (
            <button
              key={card.key}
              type="button"
              role="listitem"
              aria-pressed={active}
              className={`card secrets__card secrets__card--btn secrets__card--${card.key}${
                active ? ' secrets__card--selected' : ''
              }`}
              onClick={() => setSeverity((prev) => (prev === card.key ? '' : card.key))}
            >
              <div className="secrets__card-value">{counts[card.key] ?? 0}</div>
              <div className="muted">{card.label}</div>
            </button>
          );
        })}
      </div>

      <div className="secrets__filters" role="search">
        <div className="field">
          <label htmlFor="secrets-search">Search</label>
          <input
            id="secrets-search"
            type="search"
            placeholder="File path or rule"
            maxLength={100}
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
          />
        </div>

        <div className="field">
          <label htmlFor="secrets-status">Status</label>
          <select id="secrets-status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="open">Open</option>
            <option value="ignored">Ignored</option>
            <option value="all">All</option>
          </select>
        </div>

        <div className="field">
          <label htmlFor="secrets-severity">Severity</label>
          <select id="secrets-severity" value={severity} onChange={(e) => setSeverity(e.target.value)}>
            <option value="">All severities</option>
            <option value="critical">Critical</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
        </div>

        {filtersActive && (
          <button type="button" className="btn" onClick={clearFilters}>
            Reset filters
          </button>
        )}
      </div>

      {actionError && (
        <div className="secrets__error" role="alert">
          {actionError}
        </div>
      )}

      <div className="card secrets__tablecard" aria-busy={state.status === 'refreshing'}>
        {data.items.length === 0 ? (
          <div className="secrets__empty">
            <EmptyState
              title={filtersActive ? 'No secrets match these filters' : 'No exposed secrets detected'}
              message={
                filtersActive
                  ? 'Try clearing filters or switching the status dropdown.'
                  : 'Secret-pattern scanning found no hardcoded keys or credentials in this repository.'
              }
            />
            {filtersActive && (
              <button type="button" className="btn" onClick={clearFilters}>
                Clear filters
              </button>
            )}
          </div>
        ) : (
          <div className="secrets__scroll">
            <table className="secrets__table">
              <caption className="sr-only">Detected secret patterns (redacted)</caption>
              <thead>
                <tr>
                  <th scope="col">Rule & Guidance</th>
                  <th scope="col">Location</th>
                  <th scope="col">Redacted Match</th>
                  <th scope="col">Severity</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((item) => {
                  const isIgnoring = ignoringId === item.id;
                  const isBusy = mutatingId === item.id;
                  return (
                    <tr key={item.id}>
                      <td>
                        <div className="secrets__rule">{item.ruleName}</div>
                        <div className="muted secrets__reason">{item.reason}</div>
                        <div className="secrets__action-note">{item.recommendedAction}</div>
                      </td>
                      <td className="mono">
                        {item.file}:{item.line}
                      </td>
                      <td>
                        <code className="secrets__masked">{item.redactedMatch}</code>
                      </td>
                      <td>
                        <SeverityBadge severity={item.severity} />
                      </td>
                      <td>
                        <div className="secrets__status-cell">
                          <span>{item.status === 'ignored' ? 'Ignored' : 'Open'}</span>
                          {item.status === 'ignored' && item.ignore?.reason && (
                            <span className="muted secrets__ignore-note">Reason: {item.ignore.reason}</span>
                          )}

                          {canEdit && item.status === 'open' && !isIgnoring && (
                            <button
                              type="button"
                              className="btn btn--small"
                              disabled={isBusy}
                              onClick={() => {
                                setIgnoringId(item.id);
                                setIgnoreReason('');
                                setActionError(null);
                              }}
                            >
                              Ignore
                            </button>
                          )}

                          {canEdit && item.status === 'ignored' && (
                            <button
                              type="button"
                              className="btn btn--small"
                              disabled={isBusy}
                              onClick={() => handleReopen(item.id)}
                            >
                              {isBusy ? 'Updating...' : 'Re-open'}
                            </button>
                          )}

                          {canEdit && isIgnoring && (
                            <form className="secrets__ignore-form" onSubmit={(e) => handleIgnoreSubmit(e, item.id)}>
                              <input
                                type="text"
                                aria-label={`Ignore reason for ${item.file}:${item.line}`}
                                placeholder="Reason (5-500 chars)"
                                value={ignoreReason}
                                onChange={(e) => setIgnoreReason(e.target.value)}
                                disabled={isBusy}
                              />
                              <div className="secrets__ignore-btns">
                                <button type="submit" className="btn btn--small btn--primary" disabled={isBusy}>
                                  {isBusy ? 'Saving...' : 'Confirm'}
                                </button>
                                <button
                                  type="button"
                                  className="btn btn--small"
                                  disabled={isBusy}
                                  onClick={() => setIgnoringId(null)}
                                >
                                  Cancel
                                </button>
                              </div>
                            </form>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
