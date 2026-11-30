import { useCallback, useEffect, useRef, useState } from 'react';
import { getMe, logout } from './api/auth.js';
import { exportVulnerabilityReport, listFindings } from './api/findings.js';
import { listSecrets } from './api/secrets.js';
import { deleteRepo, listRepos, triggerScan } from './api/repos.js';
import { evaluateRepoPolicy } from './api/policy.js';
import { EmptyState, ErrorState, Loading } from './components/StateMessage.jsx';
import RowActionsMenu from './components/RowActionsMenu.jsx';
import Tabs from './components/Tabs.jsx';
import UndoToast from './components/UndoToast.jsx';
import AuditLogPage from './features/audit/AuditLogPage.jsx';
import LoginPage from './features/auth/LoginPage.jsx';
import AddRepoModal from './features/repos/AddRepoModal.jsx';
import DashboardPage from './features/dashboard/DashboardPage.jsx';
import FindingsTab from './features/findings/FindingsTab.jsx';
import FindingDetailDrawer from './features/findings/FindingDetailDrawer.jsx';
import PolicyBanner from './features/policy/PolicyBanner.jsx';
import PolicyPage from './features/policy/PolicyPage.jsx';
import SbomTab from './features/sbom/SbomTab.jsx';
import ScanHistoryTab from './features/scans/ScanHistoryTab.jsx';
import SecretsTab from './features/secrets/SecretsTab.jsx';
import UsersPage from './features/users/UsersPage.jsx';
import { downloadBlob } from './lib/download.js';
import { formatDateTime } from './lib/format.js';
import { buildHash, parseHash } from './lib/navigation.js';
import { isRepoScanning } from './lib/repoStatus.js';
import './App.css';

const TABS = [
  { id: 'findings', label: 'Findings' },
  { id: 'secrets', label: 'Secrets' },
  { id: 'ignored', label: 'Ignored' },
  { id: 'sbom', label: 'SBOM' },
  { id: 'history', label: 'History' },
];

// How long a removed repository can be restored before the delete is sent to the server.
export const UNDO_WINDOW_MS = 8000;

const NAV_ITEMS = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'policy', label: 'Policy', adminOnly: true },
  { id: 'audit', label: 'Audit log', adminOnly: true },
  { id: 'users', label: 'Users', adminOnly: true },
];

// Where the app opens: taken from the URL hash so reloads and shared links land on the same screen.
const initialLocation = () => parseHash(typeof window !== 'undefined' ? window.location.hash : '');

export default function App() {
  // Authentication state: "checking" -> "ready" (with user or null)
  const [authState, setAuthState] = useState({ status: 'checking', user: null });

  // Repository list and currently selected repository ID
  const [repoState, setRepoState] = useState({ status: 'idle', items: [], error: null });
  const [activeRepoId, setActiveRepoId] = useState(() => initialLocation().repoId);

  // Current page, active tab, drawer state, add-repo modal, and refresh trigger
  const [view, setView] = useState(() => initialLocation().view);
  const [tab, setTab] = useState(() => initialLocation().tab);
  const [openFindingId, setOpenFindingId] = useState(null);
  const [showAddRepo, setShowAddRepo] = useState(false);
  const [busyAction, setBusyAction] = useState(false);
  const [actionError, setActionError] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [exporting, setExporting] = useState(null); // 'json' | 'pdf' while a report downloads

  // A removal waiting out its undo window: { repo, index, prevActiveId, timer }.
  const [pendingRemoval, setPendingRemoval] = useState(null);
  const pendingRemovalRef = useRef(null);

  // Drop a repository that is pending removal from fresh server lists, so it doesn't reappear.
  const withoutPending = useCallback((items) => {
    const pending = pendingRemovalRef.current;
    return pending ? items.filter((r) => r.id !== pending.repo.id) : items;
  }, []);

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
        const items = withoutPending(data?.items || []);
        setRepoState({ status: 'ready', items, error: null });
        setActiveRepoId((prevId) => {
          if (prevId && items.some((r) => r.id === prevId)) return prevId;
          return items[0]?.id || null;
        });
      },
      (error) => setRepoState({ status: 'error', items: [], error }),
    );
  }, [withoutPending]);

  // Fetch the user's repositories as soon as they sign in.
  useEffect(() => {
    if (authState.user) {
      loadRepos();
    }
  }, [authState.user, loadRepos]);

  function handleSignOut() {
    // Send any removal still in its undo window before the session token is cleared.
    if (pendingRemovalRef.current) commitRemoval(pendingRemovalRef.current);
    logout();
    setAuthState({ status: 'ready', user: null });
    setRepoState({ status: 'idle', items: [], error: null });
    setActiveRepoId(null);
    setOpenFindingId(null);
    setView('dashboard');
    setActionError(null);
  }

  function openRepo(repoId) {
    setActiveRepoId(repoId);
    setOpenFindingId(null);
    setView('repo');
  }

  function handleRepoAdded(newRepo) {
    setShowAddRepo(false);
    setRepoState((prev) => ({ status: 'ready', items: [newRepo, ...prev.items], error: null }));
    setActiveRepoId(newRepo.id);
    setTab('findings');
    setView('repo');
    setActionError(null);
  }

  function restoreRepo(entry) {
    setRepoState((prev) => {
      if (prev.items.some((r) => r.id === entry.repo.id)) return prev;
      const items = [...prev.items];
      items.splice(Math.min(entry.index, items.length), 0, entry.repo);
      return { ...prev, items };
    });
    if (entry.prevActiveId === entry.repo.id) setActiveRepoId(entry.repo.id);
  }

  function clearPending(entry) {
    window.clearTimeout(entry.timer);
    if (pendingRemovalRef.current === entry) {
      pendingRemovalRef.current = null;
      setPendingRemoval(null);
    }
  }

  // Send the delete to the server. On failure the repository comes back with an error banner.
  async function commitRemoval(entry) {
    clearPending(entry);
    try {
      await deleteRepo(entry.repo.id);
    } catch (err) {
      restoreRepo(entry);
      setActionError(`Could not remove ${entry.repo.name}: ${err?.message || 'request failed.'}`);
    }
  }

  // Remove immediately in the UI, but wait UNDO_WINDOW_MS before telling the server.
  function handleRemoveRepo(repoId) {
    if (pendingRemovalRef.current) commitRemoval(pendingRemovalRef.current);

    const index = repoState.items.findIndex((r) => r.id === repoId);
    if (index === -1) return;
    const repo = repoState.items[index];
    const remaining = repoState.items.filter((r) => r.id !== repoId);

    setActionError(null);
    setRepoState((prev) => ({ ...prev, items: prev.items.filter((r) => r.id !== repoId) }));
    setActiveRepoId((curr) => (curr === repoId ? remaining[0]?.id || null : curr));

    const entry = { repo, index, prevActiveId: activeRepoId };
    entry.timer = window.setTimeout(() => commitRemoval(entry), UNDO_WINDOW_MS);
    pendingRemovalRef.current = entry;
    setPendingRemoval(entry);
  }

  function undoRemoval() {
    const entry = pendingRemovalRef.current;
    if (!entry) return;
    clearPending(entry);
    restoreRepo(entry);
  }

  // Download the signed vulnerability report (the server also records it in the audit log).
  async function handleExportReport(format) {
    if (!activeRepoId) return;
    setExporting(format);
    setActionError(null);
    try {
      const { blob, filename } = await exportVulnerabilityReport(activeRepoId, format);
      downloadBlob(blob, filename);
    } catch (err) {
      setActionError(`Could not export the report: ${err?.message || 'request failed.'}`);
    } finally {
      setExporting(null);
    }
  }

  async function handleRefresh(repoId = activeRepoId) {
    if (!repoId) return;
    setActionError(null);

    // Viewers only reload displayed data; analysts/admins trigger a new scan.
    if (canEdit) {
      setBusyAction(true);
      try {
        const scan = await triggerScan(repoId);
        const stillRunning = scan?.status === 'queued' || scan?.status === 'running';
        setRepoState((prev) => ({
          ...prev,
          items: prev.items.map((r) =>
            r.id === repoId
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
    if (repoId === activeRepoId) setRefreshKey((k) => k + 1);
  }

  async function handleEvaluatePolicy() {
    if (!activeRepoId) return;
    setBusyAction(true);
    setActionError(null);
    try {
      const { policyResult } = await evaluateRepoPolicy(activeRepoId);
      setRepoState((prev) => ({
        ...prev,
        items: prev.items.map((r) =>
          r.id === activeRepoId && r.lastScan
            ? { ...r, lastScan: { ...r.lastScan, policyResult } }
            : r,
        ),
      }));
    } catch (err) {
      setActionError(err?.message || 'Could not evaluate build policy.');
    } finally {
      setBusyAction(false);
    }
  }

  const user = authState.user;
  const canEdit = user ? user.role === 'admin' || user.role === 'analyst' : false;
  const activeRepo = repoState.items.find((r) => r.id === activeRepoId) || null;
  const isScanning = isRepoScanning(activeRepo);

  // Counts shown on the tabs; hidden until known (and never shown for another repo's numbers).
  function tabCount(id) {
    const fresh = tabCounts.repoId === activeRepoId;
    if (id === 'findings') return fresh ? (tabCounts.open ?? undefined) : undefined;
    if (id === 'ignored') return fresh ? (tabCounts.ignored ?? undefined) : undefined;
    if (id === 'secrets') return fresh ? (tabCounts.secrets ?? undefined) : undefined;
    if (id === 'sbom') return activeRepo?.lastScan?.componentsCount ?? undefined;
    return undefined;
  }
  const anyScanning = repoState.items.some(isRepoScanning);

  // Poll the backend while any background scan is running (keeps Dashboard badges live),
  // and refresh Findings & SBOM once the active repository's scan completes.
  useEffect(() => {
    if (!authState.user || !anyScanning) return undefined;

    const timer = window.setInterval(() => {
      listRepos().then(
        (data) => {
          const items = withoutPending(data?.items || []);
          setRepoState({ status: 'ready', items, error: null });
          const updated = items.find((r) => r.id === activeRepoId);
          if (isScanning && updated && !isRepoScanning(updated)) {
            setRefreshKey((k) => k + 1);
          }
        },
        () => {
          /* ignore transient polling errors */
        },
      );
    }, 3000);

    return () => window.clearInterval(timer);
  }, [authState.user, activeRepoId, isScanning, anyScanning, withoutPending]);

  // Tab badges: open and ignored totals for the repository on screen (limit 1: we only need `total`).
  // Re-fetched after a rescan or when a finding is ignored / re-opened (both bump refreshKey).
  // Each count is independent: one failing request only hides its own badge.
  const [tabCounts, setTabCounts] = useState({ repoId: null, open: null, ignored: null, secrets: null });
  useEffect(() => {
    if (!authState.user || view !== 'repo' || !activeRepoId) return undefined;
    let cancelled = false;
    const totalOf = (r) => (r.status === 'fulfilled' ? (r.value?.total ?? null) : null);
    Promise.allSettled([
      listFindings(activeRepoId, { status: 'open', page: 1, limit: 1 }),
      listFindings(activeRepoId, { status: 'ignored', page: 1, limit: 1 }),
      listSecrets(activeRepoId, { status: 'open' }),
    ]).then(([open, ignored, secrets]) => {
      if (cancelled) return;
      setTabCounts({ repoId: activeRepoId, open: totalOf(open), ignored: totalOf(ignored), secrets: totalOf(secrets) });
    });
    return () => {
      cancelled = true;
    };
  }, [authState.user, view, activeRepoId, refreshKey]);

  // The repository screen needs a repository; fall back to the Dashboard when there is none.
  useEffect(() => {
    if (view === 'repo' && repoState.status === 'ready' && !activeRepo) setView('dashboard');
  }, [view, repoState.status, activeRepo]);

  // Keep the URL hash in sync with the screen so Back/Forward and reloads work.
  const lastLocationRef = useRef(null);
  useEffect(() => {
    if (!authState.user) {
      lastLocationRef.current = null;
      return;
    }
    const loc = { view, repoId: view === 'repo' ? activeRepoId : null, tab };
    const hash = buildHash(loc);
    const prev = lastLocationRef.current;
    lastLocationRef.current = loc;
    if (window.location.hash === hash) return;
    // First sync, or a repo being auto-selected, replaces the entry instead of adding a step.
    const replace = !prev || (prev.view === loc.view && prev.tab === loc.tab && !prev.repoId);
    window.history[replace ? 'replaceState' : 'pushState'](null, '', hash);
  }, [authState.user, view, activeRepoId, tab]);

  // Browser Back/Forward (and links to #/...) move between screens.
  const repoItemsRef = useRef(repoState.items);
  repoItemsRef.current = repoState.items;
  useEffect(() => {
    function onLocationChange() {
      const loc = parseHash(window.location.hash);
      setView(loc.view);
      setTab(loc.tab);
      setOpenFindingId(null);
      if (loc.repoId && repoItemsRef.current.some((r) => r.id === loc.repoId)) {
        setActiveRepoId(loc.repoId);
      }
    }
    window.addEventListener('popstate', onLocationChange);
    window.addEventListener('hashchange', onLocationChange);
    return () => {
      window.removeEventListener('popstate', onLocationChange);
      window.removeEventListener('hashchange', onLocationChange);
    };
  }, []);

  // If the app unmounts mid-window, still send the pending delete.
  useEffect(
    () => () => {
      const entry = pendingRemovalRef.current;
      if (entry) {
        window.clearTimeout(entry.timer);
        deleteRepo(entry.repo.id).catch(() => {});
      }
    },
    [],
  );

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

  const isAdmin = user.role === 'admin';
  const navItems = NAV_ITEMS.filter((item) => !item.adminOnly || isAdmin);
  // The repository detail screen lives under Dashboard; the audit log is admin-only.
  const currentView = view === 'repo' || navItems.some((item) => item.id === view) ? view : 'dashboard';
  const activeNav = currentView === 'repo' ? 'dashboard' : currentView;

  return (
    <div className="shell">
      <aside className="shell__sidebar">
        <div className="shell__brand">
          <span>SecureBuild</span>
          <span className="shell__role-pill">{user.role}</span>
        </div>

        <nav className="shell__nav" aria-label="Main">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`shell__nav-item${activeNav === item.id ? ' shell__nav-item--active' : ''}`}
              aria-current={currentView === item.id ? 'page' : undefined}
              onClick={() => {
                setView(item.id);
                setOpenFindingId(null);
              }}
            >
              <span>{item.label}</span>
              {item.id === 'dashboard' && repoState.items.length > 0 && (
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
        {currentView === 'repo' && (
          <header className="shell__topbar">
            <div className="shell__topbar-info">
              <nav className="shell__crumbs" aria-label="Breadcrumb">
                <a href="#/dashboard" className="shell__crumb-link">
                  <span aria-hidden="true">←</span> Dashboard
                </a>
                <span className="shell__crumb-sep" aria-hidden="true">
                  /
                </span>
                <span aria-current="page">Repository</span>
              </nav>
              <div className="shell__title-row">
                <h1 className="shell__repo" title={activeRepo?.name}>
                  {activeRepo ? activeRepo.name : 'No repository selected'}
                </h1>
                {activeRepo && (
                  <button
                    type="button"
                    className={`btn shell__rescan${busyAction || isScanning ? ' shell__rescan--busy' : ''}`}
                    onClick={() => handleRefresh()}
                    disabled={busyAction || isScanning}
                    title={canEdit ? 'Scan this repository again' : 'Reload the latest results'}
                  >
                    <svg
                      className="shell__rescan-icon"
                      viewBox="0 0 16 16"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.7"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                      focusable="false"
                    >
                      <path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9M13.5 2.5v3h-3" />
                    </svg>
                    {busyAction || isScanning ? 'Scanning…' : canEdit ? 'Rescan' : 'Refresh'}
                  </button>
                )}
                {activeRepo && (
                  <RowActionsMenu
                    label="Export signed vulnerability report"
                    buttonText={exporting ? 'Exporting…' : 'Export report'}
                    buttonClassName="shell__export"
                    disabled={Boolean(exporting)}
                    items={[
                      { label: 'Signed JSON', onSelect: () => handleExportReport('json') },
                      { label: 'Signed PDF', onSelect: () => handleExportReport('pdf') },
                    ]}
                  />
                )}
              </div>
              {/* While scanning, the button says so; this keeps it announced for screen readers. */}
              <span className="sr-only" role="status">
                {activeRepo && isScanning ? 'Scanning repository in the background.' : ''}
              </span>
              {activeRepo?.lastScan?.finishedAt && (
                <div className="muted shell__scan-meta">Last scan {formatDateTime(activeRepo.lastScan.finishedAt)}</div>
              )}
            </div>
          </header>
        )}

        {actionError && (
          <div className="shell__banner" role="alert">
            {actionError}
          </div>
        )}

        {currentView === 'dashboard' ? (
          <main className="shell__content">
            <DashboardPage
              repoState={repoState}
              canEdit={canEdit}
              busy={busyAction}
              onOpen={openRepo}
              onAdd={() => setShowAddRepo(true)}
              onRescan={handleRefresh}
              onRemove={handleRemoveRepo}
              onRetry={loadRepos}
            />
          </main>
        ) : currentView === 'policy' ? (
          <PolicyPage currentUser={user} />
        ) : currentView === 'audit' ? (
          <main className="shell__content">
            <AuditLogPage currentUser={user} repos={repoState.items} />
          </main>
        ) : currentView === 'users' ? (
          <UsersPage currentUser={user} />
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
                    ? 'Add a GitHub repository to scan dependencies and generate an SBOM.'
                    : 'Ask an analyst or administrator to add a repository.'
                }
              />
              <div className="shell__empty-action">
                <button type="button" className="btn" onClick={() => setView('dashboard')}>
                  Go to Dashboard
                </button>
                {canEdit && (
                  <button type="button" className="btn btn--primary" onClick={() => setShowAddRepo(true)}>
                    + Add repository
                  </button>
                )}
              </div>
            </div>
          </main>
        ) : (
          <>
            <PolicyBanner
              policyResult={activeRepo.lastScan?.policyResult}
              canEdit={canEdit}
              busy={busyAction || isScanning}
              onReevaluate={handleEvaluatePolicy}
            />
            <Tabs
              label="Repository views"
              tabs={TABS.map((t) => ({ ...t, count: tabCount(t.id) }))}
              value={tab}
              onChange={setTab}
            />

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
                {tab === 'secrets' && (
                  <SecretsTab
                    key={activeRepo.id}
                    repoId={activeRepo.id}
                    role={user.role}
                    refreshKey={refreshKey}
                    onChanged={() => setRefreshKey((k) => k + 1)}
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

      {pendingRemoval && (
        <UndoToast
          message={`Removed ${pendingRemoval.repo.name}.`}
          durationMs={UNDO_WINDOW_MS}
          onUndo={undoRemoval}
          onDismiss={() => commitRemoval(pendingRemoval)}
        />
      )}

      {showAddRepo && (
        <AddRepoModal onClose={() => setShowAddRepo(false)} onAdded={handleRepoAdded} />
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
