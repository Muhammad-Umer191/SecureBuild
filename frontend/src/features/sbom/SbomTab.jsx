import { useCallback, useEffect, useState } from 'react';
import { listComponents, exportSbom } from '../../api/components.js';
import Pager from '../../components/Pager.jsx';
import { ClearFiltersButton, FilterBar, FilterSelect, SearchField, toCsv } from '../../components/FilterControls.jsx';
import StatCard, { StatCardRow } from '../../components/StatCard.jsx';
import SeverityBadge from '../../components/SeverityBadge.jsx';
import { Loading, ErrorState, EmptyState } from '../../components/StateMessage.jsx';
import useDebouncedValue from '../../lib/useDebouncedValue.js';
import { downloadBlob } from '../../lib/download.js';
import { formatDateTime } from '../../lib/format.js';
import './SbomTab.css';

const PAGE_SIZE = 20;

const ECOSYSTEM_OPTIONS = [
  { value: 'npm', label: 'npm' },
  { value: 'PyPI', label: 'PyPI' },
];
// Summary cards double as the view filter; exactly one is selected.
const VIEWS = [
  { key: 'all', label: 'All components', count: (s) => s.total },
  { key: 'direct', label: 'Direct', count: (s) => s.direct, params: { direct: 'true' } },
  { key: 'transitive', label: 'Transitive', count: (s) => s.transitive, params: { direct: 'false' } },
  { key: 'vulnerable', label: 'Vulnerable', count: (s) => s.vulnerable, params: { vulnerable: 'true' } },
];

const COLUMNS = [
  { key: 'name', label: 'Name', sort: 'name' },
  { key: 'version', label: 'Version' },
  { key: 'ecosystem', label: 'Ecosystem', sort: 'ecosystem' },
  { key: 'direct', label: 'Type' },
  { key: 'licenses', label: 'Licenses' },
  { key: 'vulns', label: 'Vulnerabilities', sort: 'vulns' },
  { key: 'purl', label: 'purl' },
];

/**
 * SBOM tab: every component in the latest scan of a repo.
 * Props: repoId (string), scanId? (optional, defaults to the latest scan)
 */
export default function SbomTab({ repoId, scanId }) {
  const [searchText, setSearchText] = useState('');
  const q = useDebouncedValue(searchText.trim(), 300);
  const [ecosystem, setEcosystem] = useState([]);
  const [view, setView] = useState('all');
  // No sort until the user picks a column header (the server's default order applies).
  const [sort, setSort] = useState(null);
  const [order, setOrder] = useState('asc');
  const [page, setPage] = useState(1);

  const [state, setState] = useState({ status: 'loading', data: null, error: null });
  const [reloadKey, setReloadKey] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState(null);

  // Reset to page 1 whenever the debounced search text changes.
  useEffect(() => setPage(1), [q]);

  useEffect(() => {
    let cancelled = false;
    const params = { page, limit: PAGE_SIZE, ...VIEWS.find((v) => v.key === view).params };
    if (sort) {
      params.sort = sort;
      params.order = order;
    }
    if (scanId) params.scanId = scanId;
    if (q) params.q = q;
    if (ecosystem.length) params.ecosystem = toCsv(ecosystem);

    setState((s) => ({ ...s, status: s.data ? 'refreshing' : 'loading', error: null }));
    listComponents(repoId, params).then(
      (data) => !cancelled && setState({ status: 'ready', data, error: null }),
      (error) =>
        !cancelled &&
        setState({ status: error?.code === 'NO_SCAN' ? 'noscan' : 'error', data: null, error }),
    );
    return () => {
      cancelled = true;
    };
  }, [repoId, scanId, q, ecosystem, view, sort, order, page, reloadKey]);

  const retry = useCallback(() => setReloadKey((k) => k + 1), []);

  function setFilter(setter) {
    return (value) => {
      setter(value);
      setPage(1);
    };
  }

  // Clicking the selected card again (or All) goes back to All.
  function selectView(key) {
    setView((prev) => (key === 'all' || prev === key ? 'all' : key));
    setPage(1);
  }

  function toggleSort(key) {
    if (sort === key) setOrder((o) => (o === 'asc' ? 'desc' : 'asc'));
    else {
      setSort(key);
      setOrder(key === 'vulns' ? 'desc' : 'asc');
    }
    setPage(1);
  }

  function clearFilters() {
    setSearchText('');
    setEcosystem([]);
    setView('all');
    setPage(1);
  }

  async function onExport() {
    setExporting(true);
    setExportError(null);
    try {
      const { blob, filename } = await exportSbom(repoId, scanId ? { scanId } : undefined);
      downloadBlob(blob, filename || 'sbom.cdx.json');
    } catch (e) {
      setExportError(e?.message || 'Export failed.');
    } finally {
      setExporting(false);
    }
  }

  const { status, data } = state;
  const filtersActive = Boolean(q || ecosystem.length || view !== 'all');
  // Ecosystem options carry their component counts (these used to be separate cards).
  const byEcosystem = data?.summary.byEcosystem || {};
  const ecosystemOptions = ECOSYSTEM_OPTIONS.map((o) => ({ ...o, count: byEcosystem[o.value] ?? 0 }));

  return (
    <div className="sbom">
      <div className="sbom__toolbar">
        <div>
          <h2 className="sbom__title">Software bill of materials</h2>
          {data?.scan && (
            <p className="muted sbom__scan">
              {data.scan.finishedAt ? `Latest scan finished ${formatDateTime(data.scan.finishedAt)}` : 'Latest scan'}
            </p>
          )}
        </div>
        <button type="button" className="btn btn--primary" onClick={onExport} disabled={exporting || status === 'noscan'}>
          {exporting ? 'Exporting...' : 'Export CycloneDX'}
        </button>
      </div>
      {exportError && <p role="alert" className="field-error">{exportError}</p>}

      {status === 'noscan' && (
        <div className="card">
          <EmptyState title="No completed scan yet" message="Run a scan on this repository to generate its SBOM." />
        </div>
      )}
      {status === 'error' && (
        <div className="card">
          <ErrorState title="Could not load the SBOM" message={state.error?.message} onRetry={retry} />
        </div>
      )}
      {status === 'loading' && (
        <div className="card">
          <Loading label="Loading components..." />
        </div>
      )}

      {data && (status === 'ready' || status === 'refreshing') && (
        <>
          <StatCardRow label="SBOM summary">
            {VIEWS.map((v) => {
              const count = v.count(data.summary);
              return (
                <StatCard
                  key={v.key}
                  label={v.label}
                  value={count}
                  tone={v.key === 'vulnerable' && count > 0 ? 'danger' : undefined}
                  pressed={view === v.key}
                  onClick={() => selectView(v.key)}
                />
              );
            })}
          </StatCardRow>

          <FilterBar label="Filter components">
            <SearchField id="sbom-search" placeholder="Search name or purl" value={searchText} onChange={setSearchText} />
            <FilterSelect
              id="sbom-eco"
              label="Ecosystem"
              value={ecosystem}
              onChange={setFilter(setEcosystem)}
              options={ecosystemOptions}
            />
            {filtersActive && <ClearFiltersButton onClick={clearFilters} />}
          </FilterBar>

          <div className="card sbom__tablecard" aria-busy={status === 'refreshing'}>
            {data.total === 0 ? (
              <EmptyState
                title={filtersActive ? 'No components match these filters' : 'No components in this scan'}
                message={filtersActive ? 'Try changing or clearing the filters above.' : 'The lockfiles in this scan did not list any packages.'}
              />
            ) : (
              <div className="sbom__scroll">
                <table className="sbom__table">
                  <caption className="sr-only">Components found in the latest scan</caption>
                  <thead>
                    <tr>
                      {COLUMNS.map((c) => (
                        <th
                          key={c.key}
                          scope="col"
                          aria-sort={c.sort && sort === c.sort ? (order === 'asc' ? 'ascending' : 'descending') : undefined}
                        >
                          {c.sort ? (
                            <button type="button" className="sort-btn" onClick={() => toggleSort(c.sort)}>
                              {c.label}
                              <span aria-hidden="true" className="sort-btn__arrow">
                                {sort === c.sort ? (order === 'asc' ? ' ▲' : ' ▼') : ''}
                              </span>
                            </button>
                          ) : (
                            c.label
                          )}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {data.items.map((c) => (
                      <tr key={c.id}>
                        <th scope="row" className="sbom__name">{c.name}</th>
                        <td className="mono">{c.version}</td>
                        <td>{c.ecosystem}</td>
                        <td>{c.direct ? 'Direct' : 'Transitive'}</td>
                        <td>{c.licenses?.length ? c.licenses.join(', ') : <span className="muted">Unknown</span>}</td>
                        <td>
                          {c.vulnerabilityCount > 0 ? (
                            <span className="sbom__vulns">
                              {c.vulnerabilityCount}
                              <SeverityBadge severity={c.maxSeverity || 'unknown'} />
                            </span>
                          ) : (
                            <span className="muted">0</span>
                          )}
                        </td>
                        <td className="mono sbom__purl">{c.purl}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <Pager label="Components pagination" page={data.page} pageSize={data.limit} total={data.total} onChange={setPage} />
          </div>
        </>
      )}
    </div>
  );
}
