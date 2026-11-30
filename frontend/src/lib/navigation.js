// URL hash <-> app location, so the browser Back/Forward buttons move between screens.
//   #/dashboard
//   #/repo/<repoId>/<tab>
//   #/audit
//   #/users

export const VIEWS = ['dashboard', 'repo', 'audit', 'users', 'policy'];
const REPO_TABS = ['findings', 'secrets', 'ignored', 'sbom', 'history'];

/** Parse a location hash into { view, repoId, tab }; unknown input falls back to the dashboard. */
export function parseHash(hash) {
  const parts = String(hash || '')
    .replace(/^#\/?/, '')
    .split('/')
    .filter(Boolean)
    .map((p) => {
      try {
        return decodeURIComponent(p);
      } catch {
        return p;
      }
    });
  const view = VIEWS.includes(parts[0]) ? parts[0] : 'dashboard';
  if (view !== 'repo') return { view, repoId: null, tab: 'findings' };
  return {
    view,
    repoId: parts[1] || null,
    tab: REPO_TABS.includes(parts[2]) ? parts[2] : 'findings',
  };
}

/** Build the hash for a location. */
export function buildHash({ view, repoId, tab }) {
  if (view !== 'repo') return `#/${VIEWS.includes(view) ? view : 'dashboard'}`;
  if (!repoId) return '#/dashboard';
  return `#/repo/${encodeURIComponent(repoId)}/${REPO_TABS.includes(tab) ? tab : 'findings'}`;
}
