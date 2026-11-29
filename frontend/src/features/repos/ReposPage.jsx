import { useState } from 'react';
import { EmptyState, ErrorState, Loading } from '../../components/StateMessage.jsx';
import { formatDateTime } from '../../lib/format.js';
import { safeHttpUrl } from '../../lib/safeUrl.js';
import './ReposPage.css';

function scanLabel(repo) {
  const status = repo.lastScan?.status;
  if (repo.status === 'scanning' || status === 'queued' || status === 'running') return 'scanning';
  if (repo.status === 'error' || status === 'failed') return 'failed';
  if (status === 'completed') return 'completed';
  return 'none';
}

const SCAN_LABELS = {
  scanning: 'Scanning',
  failed: 'Failed',
  completed: 'Scanned',
  none: 'Not scanned',
};

/**
 * Full-page list of repositories with open / remove actions.
 * Props: repoState, activeRepoId, canEdit, busy, onOpen(id), onAdd(), onRemove(id) -> Promise, onRetry()
 */
export default function ReposPage({ repoState, activeRepoId, canEdit, busy, onOpen, onAdd, onRemove, onRetry }) {
  const [query, setQuery] = useState('');
  const [confirmId, setConfirmId] = useState(null);

  const needle = query.trim().toLowerCase();
  const items = needle
    ? repoState.items.filter((r) => `${r.name} ${r.url}`.toLowerCase().includes(needle))
    : repoState.items;

  async function confirmRemove(repoId) {
    await onRemove(repoId);
    setConfirmId(null);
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
  } else if (items.length === 0) {
    body = <EmptyState title="No matches" message={`No repository matches "${query.trim()}".`} />;
  } else {
    body = (
      <div className="repos__scroll">
        <table className="repos__table">
          <caption className="sr-only">Repositories</caption>
          <thead>
            <tr>
              <th scope="col">Repository</th>
              <th scope="col">Status</th>
              <th scope="col">Last scan</th>
              <th scope="col">Findings</th>
              <th scope="col">Components</th>
              <th scope="col">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {items.map((repo) => {
              const label = scanLabel(repo);
              const url = safeHttpUrl(repo.url);
              const isConfirming = confirmId === repo.id;
              return (
                <tr key={repo.id} className={repo.id === activeRepoId ? 'repos__row--active' : undefined}>
                  <td>
                    <button type="button" className="link-btn" onClick={() => onOpen(repo.id)}>
                      {repo.name}
                    </button>
                    {url && (
                      <div>
                        <a href={url} target="_blank" rel="noopener noreferrer" className="repos__url">
                          {repo.url}
                        </a>
                      </div>
                    )}
                  </td>
                  <td>
                    <span className={`repos__badge repos__badge--${label}`}>{SCAN_LABELS[label]}</span>
                  </td>
                  <td className="muted">
                    {formatDateTime(repo.lastScan?.finishedAt)}
                    {repo.lastScan?.commitSha && <div className="mono">{repo.lastScan.commitSha}</div>}
                  </td>
                  <td>{repo.lastScan?.findingsCount ?? '-'}</td>
                  <td>{repo.lastScan?.componentsCount ?? '-'}</td>
                  <td className="repos__actions">
                    {isConfirming ? (
                      <div className="repos__confirm" role="group" aria-label={`Confirm removing ${repo.name}`}>
                        <span>Remove?</span>
                        <button
                          type="button"
                          className="btn btn--small btn--danger"
                          disabled={busy}
                          onClick={() => confirmRemove(repo.id)}
                        >
                          Yes, remove
                        </button>
                        <button
                          type="button"
                          className="btn btn--small"
                          disabled={busy}
                          onClick={() => setConfirmId(null)}
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <>
                        <button type="button" className="btn btn--small" onClick={() => onOpen(repo.id)}>
                          Open
                        </button>
                        {canEdit && (
                          <button
                            type="button"
                            className="btn btn--small repos__remove"
                            onClick={() => setConfirmId(repo.id)}
                            aria-label={`Remove ${repo.name}`}
                          >
                            Remove
                          </button>
                        )}
                      </>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <div className="repos">
      <div className="repos__header">
        <div>
          <h2 className="repos__title">Repositories</h2>
          <p className="muted repos__subtitle">
            {repoState.items.length} {repoState.items.length === 1 ? 'repository' : 'repositories'} tracked
          </p>
        </div>
        <div className="repos__tools">
          <input
            type="search"
            className="repos__search"
            placeholder="Search repositories"
            aria-label="Search repositories"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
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
    </div>
  );
}
