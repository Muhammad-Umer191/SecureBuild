import { useCallback, useEffect, useState } from 'react';
import { listFindings } from '../../api/findings.js';
import Pager from '../../components/Pager.jsx';
import SeverityBadge from '../../components/SeverityBadge.jsx';
import { ClearFiltersButton, FilterBar, FilterSelect, SearchField, toBinary, toCsv } from '../../components/FilterControls.jsx';
import SeverityChart from '../../components/SeverityChart.jsx';
import { EmptyState, ErrorState, Loading } from '../../components/StateMessage.jsx';
import useDebouncedValue from '../../lib/useDebouncedValue.js';
import './FindingsTab.css';

const PAGE_SIZE = 10;

const ECOSYSTEM_OPTIONS = [
  { value: 'npm', label: 'npm' },
  { value: 'PyPI', label: 'PyPI' },
];
const FIX_OPTIONS = [
  { value: 'true', label: 'Fix available' },
  { value: 'false', label: 'No fix' },
];
const DEPENDENCY_OPTIONS = [
  { value: 'true', label: 'Direct' },
  { value: 'false', label: 'Transitive' },
];

// `col` sets a fixed width so the header doesn't jump between pages.
const COLUMNS = [
  { key: 'vuln', label: 'Vulnerability' },
  { key: 'package', label: 'Package', sort: 'package', col: 'findings__col--package' },
  { key: 'severity', label: 'Severity', sort: 'severity', col: 'findings__col--severity' },
  { key: 'fix', label: 'Recommended fix', col: 'findings__col--fix' },
];

/**
 * Filterable vulnerability findings table + severity summary cards.
 * Reused for both the "Findings" (open) and "Ignored" (ignored) tabs.
 * Props: repoId, statusFilter ('open' | 'ignored'), refreshKey, onOpenFinding(findingId)
 */
export default function FindingsTab({ repoId, statusFilter = 'open', refreshKey = 0, onOpenFinding }) {
  const [searchText, setSearchText] = useState('');
  const q = useDebouncedValue(searchText.trim(), 300);

  const [severity, setSeverity] = useState('');
  const [ecosystem, setEcosystem] = useState([]);
  const [hasFix, setHasFix] = useState([]);
  const [direct, setDirect] = useState([]);
  // No sort until the user picks a column header (the server's default order applies).
  const [sort, setSort] = useState(null);
  const [order, setOrder] = useState('desc');
  const [page, setPage] = useState(1);

  const [state, setState] = useState({ status: 'loading', data: null, error: null });
  const [reloadKey, setReloadKey] = useState(0);

  // Reset to page 1 whenever the debounced search query changes.
  useEffect(() => {
    setPage(1);
  }, [q]);

  useEffect(() => {
    let cancelled = false;
    const params = {
      status: statusFilter,
      page,
      limit: PAGE_SIZE,
    };
    if (sort) {
      params.sort = sort;
      params.order = order;
    }
    if (q) params.q = q;
    if (severity) params.severity = severity;
    if (ecosystem.length) params.ecosystem = toCsv(ecosystem);
    if (toBinary(hasFix)) params.hasFix = toBinary(hasFix);
    if (toBinary(direct)) params.direct = toBinary(direct);

    setState((prev) => ({
      ...prev,
      status: prev.data ? 'refreshing' : 'loading',
      error: null,
    }));

    listFindings(repoId, params).then(
      (data) => !cancelled && setState({ status: 'ready', data, error: null }),
      (error) => !cancelled && setState({ status: 'error', data: null, error }),
    );

    return () => {
      cancelled = true;
    };
  }, [repoId, statusFilter, q, severity, ecosystem, hasFix, direct, sort, order, page, refreshKey, reloadKey]);

  const retry = useCallback(() => setReloadKey((k) => k + 1), []);

  function setFilter(setter) {
    return (value) => {
      setter(value);
      setPage(1);
    };
  }

  // Clicking a chart block filters by that severity; clicking it again clears the filter.
  function toggleSeverity(key) {
    setSeverity((prev) => (prev === key ? '' : key));
    setPage(1);
  }

  function toggleSort(key) {
    if (sort === key) {
      setOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSort(key);
      setOrder(key === 'package' ? 'asc' : 'desc');
    }
    setPage(1);
  }

  function clearFilters() {
    setSearchText('');
    setSeverity('');
    setEcosystem([]);
    setHasFix([]);
    setDirect([]);
    setPage(1);
  }

  const { status, data } = state;
  const filtersActive = Boolean(q || severity || ecosystem.length || hasFix.length || direct.length);
  const counts = data?.counts || { critical: 0, high: 0, medium: 0, low: 0, none: 0, unknown: 0 };

  if (status === 'loading') {
    return (
      <div className="card">
        <Loading label="Loading findings..." />
      </div>
    );
  }

  if (status === 'error') {
    return (
      <div className="card">
        <ErrorState title="Could not load findings" message={state.error?.message} onRetry={retry} />
      </div>
    );
  }

  return (
    <div className="findings">
      <SeverityChart
        title={statusFilter === 'ignored' ? 'Ignored findings by severity' : 'Open findings by severity'}
        counts={counts}
        selected={severity}
        onSelect={toggleSeverity}
      />

      <FilterBar label="Filter findings">
        <SearchField
          id="findings-search"
          placeholder="Search package, GHSA or CVE"
          value={searchText}
          onChange={setSearchText}
        />
        <FilterSelect
          id="findings-ecosystem"
          label="Ecosystem"
          value={ecosystem}
          onChange={setFilter(setEcosystem)}
          options={ECOSYSTEM_OPTIONS}
        />
        <FilterSelect id="findings-fix" label="Fix" value={hasFix} onChange={setFilter(setHasFix)} options={FIX_OPTIONS} />
        <FilterSelect
          id="findings-direct"
          label="Dependency"
          value={direct}
          onChange={setFilter(setDirect)}
          options={DEPENDENCY_OPTIONS}
        />
        {filtersActive && <ClearFiltersButton onClick={clearFilters} />}
      </FilterBar>

      {/* Findings table */}
      <div className="card findings__tablecard" aria-busy={status === 'refreshing'}>
        {data.total === 0 ? (
          <div className="findings__empty">
            <EmptyState
              title={
                filtersActive
                  ? 'No findings match these filters'
                  : statusFilter === 'ignored'
                    ? 'No ignored findings'
                    : 'No open vulnerabilities found'
              }
              message={
                filtersActive
                  ? 'Try changing or clearing the filters above.'
                  : statusFilter === 'ignored'
                    ? 'Findings you ignore from the details drawer will appear here.'
                    : 'This repository currently has zero open findings.'
              }
            />
          </div>
        ) : (
          <div className="findings__scroll">
            <table className="findings__table">
              <caption className="sr-only">Repository vulnerability findings</caption>
              <colgroup>
                {COLUMNS.map((col) => (
                  <col key={col.key} className={col.col} />
                ))}
              </colgroup>
              <thead>
                <tr>
                  {COLUMNS.map((col) => (
                    <th
                      key={col.key}
                      scope="col"
                      aria-sort={
                        col.sort && sort === col.sort
                          ? order === 'asc'
                            ? 'ascending'
                            : 'descending'
                          : undefined
                      }
                    >
                      {col.sort ? (
                        <button type="button" className="sort-btn" onClick={() => toggleSort(col.sort)}>
                          {col.label}
                          <span aria-hidden="true">
                            {sort === col.sort ? (order === 'asc' ? ' ▲' : ' ▼') : ''}
                          </span>
                        </button>
                      ) : (
                        col.label
                      )}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.items.map((f) => (
                  <tr key={f.id} className="findings__row" onClick={() => onOpenFinding(f.id)}>
                    <td>
                      <button
                        type="button"
                        className="link-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenFinding(f.id);
                        }}
                      >
                        {f.vulnId}
                      </button>
                      {f.summary && (
                        <div className="muted findings__summary truncate" title={f.summary}>
                          {f.summary}
                        </div>
                      )}
                    </td>
                    <td>
                      <div
                        className="mono truncate"
                        title={`${f.package.name}@${f.package.version}`}
                      >
                        {f.package.name}@{f.package.version}
                      </div>
                      <div className="muted findings__pkg-meta">
                        {f.package.ecosystem} · {f.direct ? 'Direct' : 'Transitive'}
                      </div>
                    </td>
                    <td>
                      <SeverityBadge severity={f.severity} score={f.score} />
                    </td>
                    <td>
                      {f.hasFix && f.recommendedFix ? (
                        <span className="findings__fix mono">{f.recommendedFix}</span>
                      ) : (
                        <span className="muted">No fix</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <Pager label="Findings pagination" page={data.page} pageSize={data.limit} total={data.total} onChange={setPage} />
      </div>
    </div>
  );
}
