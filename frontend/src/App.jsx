import { useCallback, useEffect, useState } from 'react';
import { getMe, logout } from './api/auth.js';
import { deleteRepo, listRepos, triggerScan } from './api/repos.js';
import { EmptyState, ErrorState, Loading } from './components/StateMessage.jsx';
import AuditLogPage from './features/audit/AuditLogPage.jsx';
import LoginPage from './features/auth/LoginPage.jsx';
import AddRepoModal from './features/repos/AddRepoModal.jsx';
import ReposPage from './features/repos/ReposPage.jsx';
import FindingsTab from './features/findings/FindingsTab.jsx';
import FindingDetailDrawer from './features/findings/FindingDetailDrawer.jsx';
import SbomTab from './features/sbom/SbomTab.jsx';
import ScanHistoryTab from './features/scans/ScanHistoryTab.jsx';
import { formatDateTime } from './lib/format.js';
import { safeHttpUrl } from './lib/safeUrl.js';
import './App.css';
import OrganizationsPage from './features/organizations/OrganizationsPage.jsx';
import { listOrganizations, setActiveOrganization } from './api/organizations.js';

const TABS = [
  { id: 'findings', label: 'Findings' },
  { id: 'ignored', label: 'Ignored' },
  { id: 'sbom', label: 'SBOM' },
  { id: 'history', label: 'History' },
];

const NAV_ITEMS = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'repos', label: 'Repositories' },
  { id: 'organizations', label: 'Organizations' },
  { id: 'audit', label: 'Audit log', adminOnly: true },
];

export default function App() {
  // Authentication state: "checking" -> "ready" (with user or null)
  const [authState, setAuthState] = useState({ status: 'checking', user: null });

  // Repository list and currently selected repository ID
  const [repoState, setRepoState] = useState({ status: 'idle', items: [], error: null });
  const [activeRepoId, setActiveRepoId] = useState(null);

  // Current page, active tab, drawer state, add-repo modal, and refresh trigger
  const [view, setView] = useState('dashboard');
  const [tab, setTab] = useState('findings');
  const [openFindingId, setOpenFindingId] = useState(null);
  const [showAddRepo, setShowAddRepo] = useState(false);
  const [busyAction, setBusyAction] = useState(false);
  const [actionError, setActionError] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [organizations, setOrganizations] = useState([]);
  const [activeOrganizationId, setActiveOrganizationId] = useState(null);

  // Restore existing session if an sb_token is saved in localStorage.
  useEffect(() => {
    let cancelled = false;
    getMe().then(
      (user) => !cancelled && setAuthState({ status: 'ready', user }),
      () => {
        logout();
        if (!cancelled) setAuthState({ status: 'ready', user: null });
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  const loadRepos = useCallback(() => {
    setRepoState((prev) => ({ status: 'loading', items: prev.items, error: null }));
    listRepos().then(
      (data) => {
        const items = data?.items || [];
        setRepoState({ status: 'ready', items, error: null });
        setActiveRepoId((prevId) => {
          if (prevId && items.some((r) => r.id === prevId)) return prevId;
          return items[0]?.id || null;
        });
      },
      (error) => setRepoState({ status: 'error', items: [], error }),
    );
  }, []);

  // Fetch the user's repositories as soon as they sign in.
  useEffect(() => {
    if (!authState.user) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const orgs = await listOrganizations();
        if (cancelled) return;
        setOrganizations(orgs);
        let active = orgs.find((org) => org.id === authState.user.activeOrganizationId);
        if (!active && orgs.length) active = await setActiveOrganization(orgs[0].id);
        if (cancelled) return;
        if (active) {
          setActiveOrganizationId(active.id);
          setAuthState((state) => {
            if (!state.user || (state.user.role === active.role && state.user.activeOrganizationId === active.id)) return state;
            return { ...state, user: { ...state.user, role: active.role, activeOrganizationId: active.id } };
          });
        }
        loadRepos();
      } catch {
        if (!cancelled) loadRepos();
      }
    })();
    return () => { cancelled = true; };
  }, [authState.user, loadRepos]);

  function handleActiveOrganizationChanged(org) {
    setActiveOrganizationId(org.id);
    setAuthState((state) => {
      if (!state.user || (state.user.role === org.role && state.user.activeOrganizationId === org.id)) return state;
      return { ...state, user: { ...state.user, role: org.role, activeOrganizationId: org.id } };
    });
    loadRepos();
    setRefreshKey((key) => key + 1);
  }

  function handleSignOut() {
    logout();
    setAuthState({ status: 'ready', user: null });
    setRepoState({ status: 'idle', items: [], error: null });
    setActiveRepoId(null);
    setActiveOrganizationId(null);
    setOrganizations([]);
    setOpenFindingId(null);
    setView('dashboard');
    setActionError(null);
  }

  function openRepo(repoId) {
    setActiveRepoId(repoId);
    setOpenFindingId(null);
    setView('dashboard');
  }

  function handleRepoAdded(newRepo) {
    setShowAddRepo(false);
    setRepoState((prev) => ({ status: 'ready', items: [newRepo, ...prev.items], error: null }));
    setActiveRepoId(newRepo.id);
    setTab('findings');
    setView('dashboard');
    setActionError(null);
  }

  async function handleDeleteRepo(repoId) {
    setBusyAction(true);
    setActionError(null);
    try {
      await deleteRepo(repoId);
      setRepoState((prev) => {
        const remaining = prev.items.filter((r) => r.id !== repoId);
        setActiveRepoId((curr) => (curr === repoId ? remaining[0]?.id || null : curr));
        return { status: 'ready', items: remaining, error: null };
      });
    } catch (err) {
      setActionError(err?.message || 'Could not remove repository.');
    } finally {
      setBusyAction(false);
    }
  }

  async function handleRefresh() {
    if (!activeRepoId) return;
    setActionError(null);

    // Viewers only reload displayed data; analysts/admins trigger a new scan.
    if (canEdit) {
      setBusyAction(true);
      try {
        const scan = await triggerScan(activeRepoId);
        const stillRunning = scan?.status === 'queued' || scan?.status === 'running';
        setRepoState((prev) => ({
          ...prev,
          items: prev.items.map((r) =>
            r.id === activeRepoId
              ? { ...r, status: stillRunning ? 'scanning' : 'idle', lastScan: scan }
              : r,
          ),
        }));
      } catch (err) {
        setActionError(err?.message || 'Scan trigger failed.');
      } finally {
        setBusyAction(false);
      }
    }
    setRefreshKey((k) => k + 1);
  }

  const user = authState.user;
  const activeRepo = repoState.items.find((r) => r.id === activeRepoId) || null;
  const activeOrganization = organizations.find((org) => org.id === String(activeRepo?.organization || ''));
  const selectedOrganization = organizations.find((org) => org.id === activeOrganizationId) || null;
  const effectiveRole = activeOrganization?.role || selectedOrganization?.role || user?.role;
  const canEdit = user ? effectiveRole === 'admin' || effectiveRole === 'analyst' : false;
  const isScanning = Boolean(
    activeRepo &&
      (activeRepo.status === 'scanning' ||
        activeRepo.lastScan?.status === 'queued' ||
        activeRepo.lastScan?.status === 'running'),
  );

  // Poll the backend while a background scan is running, then refresh Findings & SBOM on completion.
  useEffect(() => {
    if (!authState.user || !activeRepoId || !isScanning) return undefined;

    const timer = window.setInterval(() => {
      listRepos().then(
        (data) => {
          const items = data?.items || [];
          setRepoState({ status: 'ready', items, error: null });
          const updated = items.find((r) => r.id === activeRepoId);
          const done =
            updated &&
            updated.status !== 'scanning' &&
            updated.lastScan?.status !== 'queued' &&
            updated.lastScan?.status !== 'running';
          if (done) {
            setRefreshKey((k) => k + 1);
          }
        },
        () => {
          /* ignore transient polling errors */
        },
      );
    }, 3000);

    return () => window.clearInterval(timer);
  }, [authState.user, activeRepoId, isScanning]);

  if (authState.status === 'checking') {
    return (
      <div className="boot-screen">
        <Loading label="Restoring session..." />
      </div>
    );
  }

  if (!user) {
    return <LoginPage onAuthSuccess={(u) => setAuthState({ status: 'ready', user: u })} />;
  }

  const safeRepoUrl = activeRepo ? safeHttpUrl(activeRepo.url) : null;
  const activeRole = effectiveRole || user.role;
  const canViewAudit = activeRole === 'admin' || activeRole === 'analyst';
  const navItems = NAV_ITEMS.filter((item) => !item.adminOnly || canViewAudit);
  const currentView = navItems.some((item) => item.id === view) ? view : 'dashboard';

  return (
    <div className="shell">
      <aside className="shell__sidebar">
        <div className="shell__brand">
          <span>SecureBuild</span>
          <span className="shell__role-pill">{activeRole}</span>
        </div>

        <nav className="shell__nav" aria-label="Main">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`shell__nav-item${currentView === item.id ? ' shell__nav-item--active' : ''}`}
              aria-current={currentView === item.id ? 'page' : undefined}
              onClick={() => {
                setView(item.id);
                setOpenFindingId(null);
              }}
            >
              <span>{item.label}</span>
              {item.id === 'repos' && repoState.items.length > 0 && (
                <span className="shell__nav-count">{repoState.items.length}</span>
              )}
            </button>
          ))}
        </nav>

        <div className="shell__sidebar-foot">
          <div className="shell__user-name">{user.name}</div>
          <div className="shell__user-email">{user.email}</div>
          <button type="button" className="btn btn--small shell__signout" onClick={handleSignOut}>
            Sign out
          </button>
        </div>
      </aside>

      <div className="shell__main">
        {currentView === 'dashboard' && (
          <header className="shell__topbar">
            <div className="shell__topbar-info">
              <span className="muted">Repository</span>
              <h1 className="shell__repo">
                {activeRepo ? (
                  safeRepoUrl ? (
                    <a href={safeRepoUrl} target="_blank" rel="noopener noreferrer" className="shell__repo-link">
                      {activeRepo.name}
                    </a>
                  ) : (
                    activeRepo.name
                  )
                ) : (
                  'No repository selected'
                )}
              </h1>
              {activeRepo && isScanning ? (
                <div className="shell__scan-meta shell__scan-meta--running" role="status">
                  <span className="spinner" aria-hidden="true" />
                  Scanning repository in background...
                </div>
              ) : activeRepo?.lastScan?.finishedAt ? (
                <div className="muted shell__scan-meta">
                  Last scan {formatDateTime(activeRepo.lastScan.finishedAt)}
                  {activeRepo.lastScan.commitSha ? ` · ${activeRepo.lastScan.commitSha}` : ''}
                </div>
              ) : null}
            </div>

            <div className="shell__actions">
              {repoState.items.length > 1 && (
                <select
                  className="shell__repo-select"
                  aria-label="Switch repository"
                  value={activeRepoId || ''}
                  onChange={(e) => {
                    setActiveRepoId(e.target.value);
                    setOpenFindingId(null);
                  }}
                >
                  {repoState.items.map((repo) => (
                    <option key={repo.id} value={repo.id}>
                      {repo.name}
                    </option>
                  ))}
                </select>
              )}
              {activeRepo && (
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={handleRefresh}
                  disabled={busyAction || isScanning}
                >
                  {busyAction || isScanning ? 'Scanning...' : 'Refresh'}
                </button>
              )}
            </div>
          </header>
        )}

        {actionError && (
          <div className="shell__banner" role="alert">
            {actionError}
          </div>
        )}

        {currentView === 'organizations' ? (
          <OrganizationsPage
            activeOrganizationId={activeOrganizationId}
            onActiveOrganizationChanged={handleActiveOrganizationChanged}
            onOrganizationsChanged={() => listOrganizations().then(setOrganizations)}
          />
        ) : currentView === 'repos' ? (
          <main className="shell__content">
            <ReposPage
              repoState={repoState}
              activeRepoId={activeRepoId}
              canEdit={canEdit}
              busy={busyAction}
              onOpen={openRepo}
              onAdd={() => setShowAddRepo(true)}
              onRemove={handleDeleteRepo}
              onRetry={loadRepos}
            />
          </main>
        ) : currentView === 'audit' ? (
          <main className="shell__content">
            <AuditLogPage currentUser={user} repos={repoState.items} />
          </main>
        ) : repoState.status === 'error' ? (
          <main className="shell__content">
            <div className="card">
              <ErrorState
                title="Could not load repositories"
                message={repoState.error?.message}
                onRetry={loadRepos}
              />
            </div>
          </main>
        ) : !activeRepo ? (
          <main className="shell__content">
            <div className="card">
              <EmptyState
                title="No repositories yet"
                message={
                  canEdit
                    ? 'Add a GitHub repository from the Repositories page to scan dependencies and generate an SBOM.'
                    : 'Ask an analyst or administrator to add a repository.'
                }
              />
              {canEdit && (
                <div className="shell__empty-action">
                  <button type="button" className="btn btn--primary" onClick={() => setShowAddRepo(true)}>
                    + Add repository
                  </button>
                </div>
              )}
            </div>
          </main>
        ) : (
          <>
            <div className="shell__tabs" role="tablist" aria-label="Repository views">
              {TABS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  id={`tab-${t.id}`}
                  aria-selected={tab === t.id}
                  aria-controls={`panel-${t.id}`}
                  className={`shell__tab${tab === t.id ? ' shell__tab--active' : ''}`}
                  onClick={() => setTab(t.id)}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <main className="shell__content">
              <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
                {(tab === 'findings' || tab === 'ignored') && (
                  <FindingsTab
                    key={`${activeRepo.id}-${tab}`}
                    repoId={activeRepo.id}
                    statusFilter={tab === 'ignored' ? 'ignored' : 'open'}
                    refreshKey={refreshKey}
                    onOpenFinding={setOpenFindingId}
                  />
                )}
                {tab === 'sbom' && <SbomTab key={`${activeRepo.id}-${refreshKey}`} repoId={activeRepo.id} />}
                {tab === 'history' && (
                  <ScanHistoryTab
                    key={activeRepo.id}
                    repoId={activeRepo.id}
                    latestScan={activeRepo.lastScan}
                    refreshKey={refreshKey}
                  />
                )}
              </div>
            </main>
          </>
        )}
      </div>

      {showAddRepo && (
        <AddRepoModal onClose={() => setShowAddRepo(false)} onAdded={handleRepoAdded} organizations={selectedOrganization ? [selectedOrganization] : []} />
      )}

      {openFindingId && (
        <FindingDetailDrawer
          findingId={openFindingId}
          role={user.role}
          onClose={() => setOpenFindingId(null)}
          onChanged={() => setRefreshKey((k) => k + 1)}
        />
      )}
    </div>
  );
}
