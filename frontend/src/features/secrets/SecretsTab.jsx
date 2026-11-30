import { useCallback, useEffect, useRef, useState } from 'react';
import { listSecrets, updateSecret } from '../../api/secrets.js';
import Pager from '../../components/Pager.jsx';
import { ClearFiltersButton, FilterBar, FilterSelect, SearchField } from '../../components/FilterControls.jsx';
import IgnoreReasonDialog from '../../components/IgnoreReasonDialog.jsx';
import RowActionsMenu from '../../components/RowActionsMenu.jsx';
import SeverityBadge from '../../components/SeverityBadge.jsx';
import SeverityChart from '../../components/SeverityChart.jsx';
import { EmptyState, ErrorState, Loading } from '../../components/StateMessage.jsx';
import useDebouncedValue from '../../lib/useDebouncedValue.js';
import './SecretsTab.css';

// The server returns every secret at once; we page in the browser like the other tables.
const PAGE_SIZE = 10;

const STATUS_OPTIONS = [
  { value: 'open', label: 'Open' },
  { value: 'ignored', label: 'Ignored' },
];
const DEFAULT_STATUS = ['open'];

/** A file path that may wrap after each "/" (never mid-name), so long locations stay fully readable. */
function PathWithBreaks({ path }) {
  const parts = String(path).split('/');
  return parts.map((part, i) => (
    <span key={i}>
      {part}
      {i < parts.length - 1 && (
        <>
          /<wbr />
        </>
      )}
    </span>
  ));
}

/** Ticked statuses -> the API's status param: one tick is that status; none or both is 'all'. */
function statusParam(values) {
  return values.length === 1 ? values[0] : 'all';
}

/**
 * Redacted secret-pattern findings for a repository.
 * Props: repoId, role ('admin' | 'analyst' | 'viewer'), refreshKey, onChanged?() after ignore / re-open
 */
export default function SecretsTab({ repoId, role, refreshKey = 0, onChanged }) {
  const [searchText, setSearchText] = useState('');
  const q = useDebouncedValue(searchText.trim(), 300);

  const [status, setStatus] = useState(DEFAULT_STATUS);
  const [severity, setSeverity] = useState('');
  const [page, setPage] = useState(1);
  const [state, setState] = useState({ status: 'loading', data: null, error: null });
  const [reloadKey, setReloadKey] = useState(0);

  const [ignoreTarget, setIgnoreTarget] = useState(null);
  const ignoreTriggerRef = useRef(null);
  const [reopeningId, setReopeningId] = useState(null);
  const [actionError, setActionError] = useState(null);

  const canEdit = role === 'admin' || role === 'analyst';

  useEffect(() => setPage(1), [q]);

  useEffect(() => {
    let cancelled = false;
    const params = { status: statusParam(status) };
    if (q) params.q = q;
    if (severity) params.severity = severity;

    setState((prev) => ({ ...prev, status: prev.data ? 'refreshing' : 'loading', error: null }));
    listSecrets(repoId, params).then(
      (data) => !cancelled && setState({ status: 'ready', data, error: null }),
      (error) => !cancelled && setState({ status: 'error', data: null, error }),
    );
    return () => {
      cancelled = true;
    };
  }, [repoId, status, q, severity, refreshKey, reloadKey]);

  const retry = useCallback(() => setReloadKey((k) => k + 1), []);

  // Reload after ignore / re-open. When the parent listens it bumps refreshKey, which reloads us too.
  function afterChange() {
    if (onChanged) onChanged();
    else setReloadKey((k) => k + 1);
  }

  // Clicking a chart block filters by that severity; clicking it again clears the filter.
  function toggleSeverity(key) {
    setSeverity((prev) => (prev === key ? '' : key));
    setPage(1);
  }

  function clearFilters() {
    setSearchText('');
    setSeverity('');
    setStatus(DEFAULT_STATUS);
    setPage(1);
  }

  async function reopen(item) {
    setReopeningId(item.id);
    setActionError(null);
    try {
      await updateSecret(item.id, { status: 'open' });
      afterChange();
    } catch (err) {
      setActionError(err?.message || 'Could not re-open this secret.');
    } finally {
      setReopeningId(null);
    }
  }

  function closeIgnoreDialog() {
    setIgnoreTarget(null);
    window.requestAnimationFrame?.(() => ignoreTriggerRef.current?.focus());
  }

  function rowActions(item) {
    if (item.status === 'ignored') {
      return [{ label: 'Re-open', onSelect: () => reopen(item), disabled: reopeningId === item.id }];
    }
    return [
      {
        label: 'Ignore secret',
        onSelect: (trigger) => {
          ignoreTriggerRef.current = trigger;
          setActionError(null);
          setIgnoreTarget(item);
        },
      },
    ];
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
        <ErrorState title="Could not load secret findings" message={state.error?.message} onRetry={retry} />
      </div>
    );
  }

  const data = state.data;
  const items = data.items || [];
  const counts = data.counts || {};
  const filtersActive = Boolean(q || severity || statusParam(status) !== 'open');
  const totalPages = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageStart = (currentPage - 1) * PAGE_SIZE;
  const pageItems = items.slice(pageStart, pageStart + PAGE_SIZE);
  const chartTitle = {
    open: 'Open secrets by severity',
    ignored: 'Ignored secrets by severity',
    all: 'Secrets by severity',
  }[statusParam(status)];

  return (
    <div className="secrets">
      <SeverityChart title={chartTitle} counts={counts} selected={severity} onSelect={toggleSeverity} />

      <FilterBar label="Filter secrets">
        <SearchField id="secrets-search" placeholder="Search file path or rule" value={searchText} onChange={setSearchText} />
        <FilterSelect
          id="secrets-status"
          label="Status"
          options={STATUS_OPTIONS}
          value={status}
          defaultValue={DEFAULT_STATUS}
          onChange={(v) => {
            setStatus(v);
            setPage(1);
          }}
        />
        {filtersActive && <ClearFiltersButton onClick={clearFilters} />}
      </FilterBar>

      {actionError && (
        <div className="secrets__error" role="alert">
          {actionError}
        </div>
      )}

      <div className="card secrets__tablecard" aria-busy={state.status === 'refreshing'}>
        {items.length === 0 ? (
          <div className="secrets__empty">
            <EmptyState
              title={filtersActive ? 'No secrets match these filters' : 'No exposed secrets detected'}
              message={
                filtersActive
                  ? 'Try changing or clearing the filters above.'
                  : 'Secret-pattern scanning found no hardcoded keys or credentials in this repository.'
              }
            />
          </div>
        ) : (
          <div className="secrets__scroll">
            <table className="secrets__table">
              <caption className="sr-only">Detected secret patterns (redacted)</caption>
              {/* Fixed column widths so the header doesn't jump between pages. */}
              <colgroup>
                <col />
                <col className="secrets__col--location" />
                <col className="secrets__col--match" />
                <col className="secrets__col--severity" />
                <col className="secrets__col--status" />
                {canEdit && <col className="secrets__col--actions" />}
              </colgroup>
              <thead>
                <tr>
                  <th scope="col">Rule</th>
                  <th scope="col">Location</th>
                  <th scope="col">Match (redacted)</th>
                  <th scope="col">Severity</th>
                  <th scope="col">Status</th>
                  {canEdit && (
                    <th scope="col">
                      <span className="sr-only">Actions</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {pageItems.map((item) => {
                  const location = `${item.file}:${item.line}`;
                  const guidance = [item.reason, item.recommendedAction].filter(Boolean).join(' ');
                  return (
                    <tr key={item.id}>
                      <td>
                        <div className="secrets__rule truncate" title={item.ruleName}>
                          {item.ruleName}
                        </div>
                        {item.recommendedAction && (
                          <div className="muted secrets__guidance truncate" title={guidance}>
                            {item.recommendedAction}
                          </div>
                        )}
                      </td>
                      <td>
                        <div className="mono secrets__location">
                          <PathWithBreaks path={item.file} />
                          <span className="muted">:{item.line}</span>
                        </div>
                      </td>
                      <td>
                        <code className="secrets__masked truncate" title={item.redactedMatch}>
                          {item.redactedMatch}
                        </code>
                      </td>
                      <td>
                        <SeverityBadge severity={item.severity} />
                      </td>
                      <td>
                        <span className={`secrets__status secrets__status--${item.status}`}>
                          {item.status === 'ignored' ? 'Ignored' : 'Open'}
                        </span>
                        {item.status === 'ignored' && item.ignore?.reason && (
                          <div className="muted secrets__guidance truncate" title={item.ignore.reason}>
                            {item.ignore.reason}
                          </div>
                        )}
                      </td>
                      {canEdit && (
                        <td className="secrets__actions">
                          <RowActionsMenu label={`Actions for ${item.ruleName} at ${location}`} items={rowActions(item)} />
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <Pager label="Secrets pagination" page={currentPage} pageSize={PAGE_SIZE} total={items.length} onChange={setPage} />
      </div>

      {ignoreTarget && (
        <IgnoreReasonDialog
          title={`Ignore ${ignoreTarget.ruleName}?`}
          description={
            <>
              The match at <span className="mono">{`${ignoreTarget.file}:${ignoreTarget.line}`}</span> will be hidden
              from open secrets. You can re-open it at any time. If this is a real credential, rotate it first.
            </>
          }
          confirmLabel="Ignore secret"
          placeholder="e.g. Test fixture with a fake key, not a real credential"
          onCancel={closeIgnoreDialog}
          onConfirm={async (reason) => {
            await updateSecret(ignoreTarget.id, { status: 'ignored', reason });
            closeIgnoreDialog();
            afterChange();
          }}
        />
      )}
    </div>
  );
}
