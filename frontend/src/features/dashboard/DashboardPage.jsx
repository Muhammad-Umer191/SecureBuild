import { useEffect, useMemo, useRef, useState } from 'react';
import Pager from '../../components/Pager.jsx';
import ConfirmDialog from '../../components/ConfirmDialog.jsx';
import { SearchField } from '../../components/FilterControls.jsx';
import StatCard, { StatCardRow } from '../../components/StatCard.jsx';
import { EmptyState, ErrorState, Loading } from '../../components/StateMessage.jsx';
import { formatDateTime } from '../../lib/format.js';
import { isRepoScanning, scanLabel } from '../../lib/repoStatus.js';
import RowActionsMenu from '../../components/RowActionsMenu.jsx';
import './DashboardPage.css';

const SCAN_LABELS = {
  scanning: 'Scanning',
  failed: 'Failed',
  completed: 'Scanned',
  none: 'Not scanned',
};

const PAGE_SIZE = 10;

// Status sort rank: problems first when ascending.
const STATUS_RANK = { failed: 0, scanning: 1, none: 2, completed: 3 };

const COLUMNS = [
  { key: 'name', label: 'Repository', defaultOrder: 'asc', value: (r) => r.name?.toLowerCase() ?? null },
  { key: 'status', label: 'Status', defaultOrder: 'asc', value: (r) => STATUS_RANK[scanLabel(r)] },
  {
    key: 'policy',
    label: 'Policy',
    defaultOrder: 'asc',
    value: (r) => r.lastScan?.policyResult?.decision ?? null,
  },
  {
    key: 'lastScan',
    label: 'Last scan',
    defaultOrder: 'desc',
    value: (r) => (r.lastScan?.finishedAt ? new Date(r.lastScan.finishedAt).getTime() : null),
  },
  { key: 'findings', label: 'Findings', defaultOrder: 'desc', value: (r) => r.lastScan?.findingsCount ?? null },
  { key: 'components', label: 'Components', defaultOrder: 'desc', value: (r) => r.lastScan?.componentsCount ?? null },
];

/** Sort a copy of `repos`; missing values always go last, ties fall back to name. */
function sortRepos(repos, sortKey, order) {
  const col = COLUMNS.find((c) => c.key === sortKey);
  if (!col) return repos; // No sort chosen: keep the server's order.
  const dir = order === 'asc' ? 1 : -1;
  return [...repos].sort((a, b) => {
    const va = col.value(a);
    const vb = col.value(b);
    if (va == null && vb == null) return (a.name || '').localeCompare(b.name || '');
    if (va == null) return 1;
    if (vb == null) return -1;
    const cmp = typeof va === 'string' ? va.localeCompare(vb) : va - vb;
    return cmp !== 0 ? cmp * dir : (a.name || '').localeCompare(b.name || '');
  });
}

function summarize(repos) {
  const summary = { repos: repos.length, findings: 0, components: 0, scanning: 0, failed: 0, none: 0 };
  for (const repo of repos) {
    summary.findings += repo.lastScan?.findingsCount || 0;
    summary.components += repo.lastScan?.componentsCount || 0;
    const label = scanLabel(repo);
    if (label !== 'completed') summary[label] += 1;
  }
  return summary;
}

// Card filters for the repository table. Clicking the selected card again clears it.
const FILTERS = {
  all: { label: 'All repositories', test: () => true },
  findings: { label: 'With open findings', test: (r) => (r.lastScan?.findingsCount || 0) > 0 },
  attention: { label: 'Needs attention', test: (r) => scanLabel(r) !== 'completed' },
};


/**
 * Dashboard: tracked repositories overview with summary stats, search, add and remove.
 * Props: repoState, canEdit, busy, onOpen(id), onAdd(), onRescan(id), onRemove(id), onRetry()
 */
export default function DashboardPage({ repoState, canEdit, busy, onOpen, onAdd, onRescan, onRemove, onRetry }) {
  const [query, setQuery] = useState('');
  // No sort until the user picks a column header.
  const [sortKey, setSortKey] = useState(null);
  const [order, setOrder] = useState('asc');
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState('all');
  const [removeTarget, setRemoveTarget] = useState(null);
  const removeTriggerRef = useRef(null);

  const needle = query.trim().toLowerCase();
  const filteredByCard = useMemo(() => repoState.items.filter(FILTERS[filter].test), [repoState.items, filter]);
  const sorted = useMemo(() => {
    const filtered = needle
      ? filteredByCard.filter((r) => (r.name || '').toLowerCase().includes(needle))
      : filteredByCard;
    return sortRepos(filtered, sortKey, order);
  }, [filteredByCard, needle, sortKey, order]);

  function selectFilter(key) {
    const next = filter === key ? 'all' : key;
    setFilter(next);
    setPage(1);
  }

  const totalPages = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageStart = (currentPage - 1) * PAGE_SIZE;
  const items = sorted.slice(pageStart, pageStart + PAGE_SIZE);

  // Back to the first page whenever the search changes.
  useEffect(() => {
    setPage(1);
  }, [needle]);

  function toggleSort(key) {
    if (sortKey === key) {
      setOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setOrder(COLUMNS.find((c) => c.key === key).defaultOrder);
    }
    setPage(1);
  }

  const summary = summarize(repoState.items);
  const attention = summary.scanning + summary.failed + summary.none;
  const attentionDetail = attention
    ? [
        summary.scanning && `${summary.scanning} scanning`,
        summary.failed && `${summary.failed} failed`,
        summary.none && `${summary.none} not scanned`,
      ]
        .filter(Boolean)
        .join(' · ')
    : 'All repositories scanned';

  function confirmRemove() {
    const repo = removeTarget;
    setRemoveTarget(null);
    onRemove(repo.id);
  }

  function cancelRemove() {
    setRemoveTarget(null);
    removeTriggerRef.current?.focus();
  }

  function rowActions(repo) {
    const actions = [{ label: 'View findings', onSelect: () => onOpen(repo.id) }];
    if (canEdit) {
      actions.push(
        { label: 'Rescan', onSelect: () => onRescan(repo.id), disabled: busy || isRepoScanning(repo) },
        {
          label: 'Remove repository',
          onSelect: (trigger) => {
            removeTriggerRef.current = trigger;
            setRemoveTarget(repo);
          },
          danger: true,
          dividerBefore: true,
        },
      );
    }
    return actions;
  }

  let body;
  if (repoState.status === 'error') {
    body = <ErrorState title="Could not load repositories" message={repoState.error?.message} onRetry={onRetry} />;
  } else if (repoState.status === 'loading' && repoState.items.length === 0) {
    body = <Loading label="Loading repositories..." />;
  } else if (repoState.items.length === 0) {
    body = (
      <EmptyState
        title="No repositories yet"
        message={
          canEdit
            ? 'Add a GitHub repository to scan dependencies and generate an SBOM.'
            : 'Ask an analyst or administrator to add a repository.'
        }
      />
    );
  } else if (sorted.length === 0) {
    body = needle ? (
      <EmptyState
        title="No matches"
        message={`No repository matches "${query.trim()}"${filter !== 'all' ? ` in "${FILTERS[filter].label}"` : ''}.`}
      />
    ) : (
      <EmptyState title="Nothing here" message={`No repositories in "${FILTERS[filter].label}".`} />
    );
  } else {
    body = (
      <div className="repos__scroll">
        <table className="repos__table">
          <caption className="sr-only">Repositories</caption>
          {/* Fixed column widths so the header doesn't jump as the visible rows change. */}
          <colgroup>
            <col />
            <col className="repos__col--status" />
            <col className="repos__col--policy" />
            <col className="repos__col--date" />
            <col className="repos__col--num" />
            <col className="repos__col--num-wide" />
            <col className="repos__col--actions" />
          </colgroup>
          <thead>
            <tr>
              {COLUMNS.map((col) => (
                <th
                  key={col.key}
                  scope="col"
                  aria-sort={sortKey === col.key ? (order === 'asc' ? 'ascending' : 'descending') : undefined}
                >
                  <button type="button" className="sort-btn" onClick={() => toggleSort(col.key)}>
                    {col.label}
                    <span aria-hidden="true">{sortKey === col.key ? (order === 'asc' ? ' ▲' : ' ▼') : ''}</span>
                  </button>
                </th>
              ))}
              <th scope="col">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {items.map((repo) => {
              const label = scanLabel(repo);
              return (
                <tr
                  key={repo.id}
                  className="repos__row"
                  onClick={(e) => {
                    // Clicks on links/buttons inside the row keep their own behaviour.
                    if (e.target.closest('a, button')) return;
                    onOpen(repo.id);
                  }}
                >
                  <td>
                    <button
                      type="button"
                      className="link-btn truncate"
                      title={repo.name}
                      onClick={() => onOpen(repo.id)}
                    >
                      {repo.name}
                    </button>
                  </td>
                  <td>
                    <span className={`repos__badge repos__badge--${label}`}>{SCAN_LABELS[label]}</span>
                  </td>
                  <td>
                    {repo.lastScan?.policyResult ? (
                      <span
                        className={`repos__policy repos__policy--${
                          repo.lastScan.policyResult.decision === 'PASS' ? 'pass' : 'fail'
                        }`}
                      >
                        {repo.lastScan.policyResult.decision}
                      </span>
                    ) : (
                      <span className="muted">-</span>
                    )}
                  </td>
                  <td className="muted">
                    {formatDateTime(repo.lastScan?.finishedAt)}
                  </td>
                  <td>{repo.lastScan?.findingsCount ?? '-'}</td>
                  <td>{repo.lastScan?.componentsCount ?? '-'}</td>
                  <td className="repos__actions">
                    <RowActionsMenu label={`Actions for ${repo.name}`} items={rowActions(repo)} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <Pager label="Repositories pagination" page={currentPage} pageSize={PAGE_SIZE} total={sorted.length} onChange={setPage} />
      </div>
    );
  }

  return (
    <div className="repos">
      <div className="repos__header">
        <div>
          <h1 className="repos__title">Dashboard</h1>
          <p className="muted repos__subtitle">
            {repoState.items.length} {repoState.items.length === 1 ? 'repository' : 'repositories'} tracked
            {summary.components > 0 && ` · ${summary.components.toLocaleString()} components in latest scans`}
          </p>
        </div>
      </div>

      {repoState.items.length > 0 && (
        <StatCardRow label="Summary">
          <StatCard
            label="Repositories"
            value={summary.repos}
            pressed={filter === 'all'}
            onClick={() => selectFilter('all')}
          />
          <StatCard
            label="Open findings"
            value={summary.findings}
            pressed={filter === 'findings'}
            onClick={() => selectFilter('findings')}
          />
          <StatCard
            label="Needs attention"
            value={attention}
            detail={attentionDetail}
            tone={summary.failed ? 'danger' : undefined}
            pressed={filter === 'attention'}
            onClick={() => selectFilter('attention')}
          />
        </StatCardRow>
      )}

      <div className="repos__header">
        <h2 className="repos__section-title">Repositories</h2>
        <div className="repos__tools">
          <SearchField
            id="repos-search"
            label="Search repositories"
            placeholder="Search repositories"
            value={query}
            onChange={setQuery}
          />
          {canEdit && (
            <button type="button" className="btn btn--primary" onClick={onAdd}>
              + Add repository
            </button>
          )}
        </div>
      </div>

      <div className="card repos__tablecard" aria-busy={repoState.status === 'loading'}>
        {body}
      </div>

      {removeTarget && (
        <ConfirmDialog
          title={`Remove ${removeTarget.name}?`}
          message="SecureBuild will stop tracking this repository and hide its findings, SBOM and scan history. You can undo this for a few seconds afterwards."
          confirmLabel="Remove repository"
          danger
          onConfirm={confirmRemove}
          onCancel={cancelRemove}
        />
      )}
    </div>
  );
}
