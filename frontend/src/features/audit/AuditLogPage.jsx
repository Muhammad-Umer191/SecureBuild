import { useCallback, useEffect, useState } from 'react';
import { listAuditLog } from '../../api/audit.js';
import { EmptyState, ErrorState, Loading } from '../../components/StateMessage.jsx';
import { formatDateTime } from '../../lib/format.js';
import './AuditLogPage.css';

const PAGE_SIZE = 25;

// Actions written by the backend's appendAuditLog calls.
const ACTION_LABELS = {
  'auth.login': 'Signed in',
  'organization.create': 'Organization created',
  'organization.member_approved': 'Member access approved',
  'organization.join': 'Joined organization',
  'organization.context_changed': 'Active organization changed',
  'repo.create': 'Repository added',
  'repo.refresh': 'Scan triggered',
  'repo.scan_complete': 'Repository scan completed',
  'repo.scan_failed': 'Repository scan failed',
  'repo.soft_delete': 'Repository removed',
  'sbom.export': 'SBOM exported',
  'vulnerability.status_change': 'Finding status changed',
  'vulnerability_report.export': 'Report exported',
  'user.role_change': 'User role changed',
};

const ACTION_TONES = {
  'repo.soft_delete': 'danger',
  'repo.scan_failed': 'danger',
  'user.role_change': 'warn',
};

function describeDetails(entry) {
  const d = entry.details || {};
  switch (entry.action) {
    case 'vulnerability.status_change':
      return d.status ? `Status → ${d.status}` : '';
    case 'vulnerability_report.export':
      return [d.format && d.format.toUpperCase(), d.vulnerabilityCount != null && `${d.vulnerabilityCount} findings`]
        .filter(Boolean)
        .join(' · ');
    case 'user.role_change':
      return d.role ? `New role: ${d.role}` : '';
    case 'organization.member_approved':
      return [d.email, d.role].filter(Boolean).join(' · ');
    case 'organization.join':
      return d.role ? `Role: ${d.role}` : '';
    case 'repo.scan_complete':
      return `${d.findingsCount ?? 0} findings · ${d.componentsCount ?? 0} components`;
    case 'repo.scan_failed':
      return d.error || '';
    case 'sbom.export':
      return `${d.components ?? 0} components · ${d.vulnerabilities ?? 0} vulnerabilities`;
    default:
      return '';
  }
}

function resourceLabel(entry, repoNames) {
  const name = entry.details?.name || (entry.resourceType === 'repo' && repoNames[entry.resourceId]);
  if (name) return name;
  return entry.resourceId ? `${entry.resourceType} ${entry.resourceId.slice(-6)}` : entry.resourceType;
}

/**
 * Admin-only view of GET /api/audit.
 * Props: currentUser, repos (to resolve repo names)
 */
export default function AuditLogPage({ currentUser, repos = [] }) {
  const [page, setPage] = useState(1);
  const [actionFilter, setActionFilter] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [state, setState] = useState({ status: 'loading', items: [], total: 0, error: null });

  useEffect(() => {
    let cancelled = false;
    setState((prev) => ({ ...prev, status: prev.items.length ? 'refreshing' : 'loading', error: null }));
    listAuditLog({ page, limit: PAGE_SIZE }).then(
      (data) => !cancelled && setState({ status: 'ready', items: data.items, total: data.total, error: null }),
      (error) => !cancelled && setState({ status: 'error', items: [], total: 0, error }),
    );
    return () => {
      cancelled = true;
    };
  }, [page, reloadKey]);

  const retry = useCallback(() => setReloadKey((k) => k + 1), []);

  const repoNames = Object.fromEntries(repos.map((r) => [r.id, r.name]));
  const pageCount = Math.max(1, Math.ceil(state.total / PAGE_SIZE));
  const items = actionFilter ? state.items.filter((e) => e.action === actionFilter) : state.items;

  let body;
  if (state.status === 'loading') {
    body = <Loading label="Loading audit log..." />;
  } else if (state.status === 'error') {
    body = <ErrorState title="Could not load audit log" message={state.error?.message} onRetry={retry} />;
  } else if (items.length === 0) {
    body = (
      <EmptyState
        title="No audit entries"
        message={actionFilter ? 'No entries on this page match the selected action.' : 'Actions will appear here as users work.'}
      />
    );
  } else {
    body = (
      <div className="audit__scroll">
        <table className="audit__table">
          <caption className="sr-only">Audit log entries</caption>
          <thead>
            <tr>
              <th scope="col">Time</th>
              <th scope="col">Actor</th>
              <th scope="col">Action</th>
              <th scope="col">Resource</th>
              <th scope="col">Details</th>
            </tr>
          </thead>
          <tbody>
            {items.map((entry) => (
              <tr key={entry.id}>
                <td className="muted audit__time">{formatDateTime(entry.createdAt)}</td>
                <td>
                  <div className="audit__actor">
                    {entry.actor && entry.actor === currentUser?.id ? 'You' : entry.actor ? (
                      <span className="mono" title={entry.actor}>
                        {entry.actor.slice(-6)}
                      </span>
                    ) : (
                      'System'
                    )}
                  </div>
                  {entry.actorRole && <span className="audit__role">{entry.actorRole}</span>}
                </td>
                <td>
                  <span className={`audit__action audit__action--${ACTION_TONES[entry.action] || 'default'}`}>
                    {ACTION_LABELS[entry.action] || entry.action}
                  </span>
                </td>
                <td>
                  <div>{resourceLabel(entry, repoNames)}</div>
                  <div className="muted audit__type">{entry.resourceType}</div>
                </td>
                <td className="muted">{describeDetails(entry) || '-'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <div className="audit">
      <div className="audit__header">
        <div>
          <h2 className="audit__title">Audit log</h2>
          <p className="muted audit__subtitle">
            Append-only record of organization, repository, finding and account events · {state.total} total
          </p>
        </div>
        <div className="audit__tools">
          <select
            aria-label="Filter by action"
            className="audit__filter"
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
          >
            <option value="">All actions</option>
            {Object.entries(ACTION_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          <button type="button" className="btn" onClick={retry} disabled={state.status === 'refreshing'}>
            Reload
          </button>
        </div>
      </div>

      <div className="card audit__tablecard" aria-busy={state.status === 'refreshing'}>
        {body}
      </div>

      {pageCount > 1 && (
        <nav className="audit__pager" aria-label="Audit log pages">
          <button type="button" className="btn btn--small" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
            Previous
          </button>
          <span className="muted">
            Page {page} of {pageCount}
          </span>
          <button
            type="button"
            className="btn btn--small"
            disabled={page >= pageCount}
            onClick={() => setPage((p) => p + 1)}
          >
            Next
          </button>
        </nav>
      )}
    </div>
  );
}
