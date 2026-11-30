import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('./api/auth.js', () => ({
  getMe: vi.fn(),
  logout: vi.fn(),
}));
vi.mock('./api/repos.js', () => ({
  listRepos: vi.fn(),
  deleteRepo: vi.fn(),
  triggerScan: vi.fn(),
}));
vi.mock('./api/findings.js', () => ({
  listFindings: vi.fn(),
  exportVulnerabilityReport: vi.fn(),
}));
vi.mock('./lib/download.js', () => ({
  downloadBlob: vi.fn(),
}));
vi.mock('./api/secrets.js', () => ({
  listSecrets: vi.fn(),
  updateSecret: vi.fn(),
}));

import App, { UNDO_WINDOW_MS } from './App.jsx';
import { getMe } from './api/auth.js';
import { deleteRepo, listRepos } from './api/repos.js';
import { exportVulnerabilityReport, listFindings } from './api/findings.js';
import { downloadBlob } from './lib/download.js';
import { listSecrets } from './api/secrets.js';

const REPOS = [
  {
    id: 'r1',
    name: 'acme/demo-repo',
    url: 'https://github.com/acme/demo-repo',
    status: 'idle',
    lastScan: { id: 's1', status: 'completed', findingsCount: 12, componentsCount: 40 },
  },
  {
    id: 'r2',
    name: 'acme/payment-service',
    url: 'https://github.com/acme/payment-service',
    status: 'idle',
    lastScan: { id: 's2', status: 'completed', findingsCount: 3, componentsCount: 10 },
  },
];

async function renderApp() {
  render(<App />);
  await screen.findByRole('button', { name: 'acme/demo-repo' });
}

async function removeDemoRepo() {
  await userEvent.click(screen.getByRole('button', { name: 'Actions for acme/demo-repo' }));
  await userEvent.click(screen.getByRole('menuitem', { name: 'Remove repository' }));
  await userEvent.click(screen.getByRole('button', { name: 'Remove repository' }));
}

beforeEach(() => {
  vi.clearAllMocks();
  window.history.replaceState(null, '', '/');
  getMe.mockResolvedValue({ id: 'u1', name: 'Ana', email: 'ana@example.com', role: 'admin' });
  listRepos.mockResolvedValue({ items: REPOS });
  deleteRepo.mockResolvedValue({ deleted: true, id: 'r1' });
  listFindings.mockResolvedValue({ items: [], total: 0, page: 1, limit: 10, counts: {} });
  listSecrets.mockResolvedValue({ items: [], total: 2, counts: {} });
});

describe('App: undoable remove', () => {
  it('hides the repo immediately and restores it on Undo without calling the server', async () => {
    await renderApp();
    await removeDemoRepo();

    expect(screen.queryByRole('button', { name: 'acme/demo-repo' })).not.toBeInTheDocument();
    const toast = screen.getByRole('status');
    expect(toast).toHaveTextContent('Removed acme/demo-repo.');

    await userEvent.click(within(toast).getByRole('button', { name: 'Undo' }));
    expect(screen.getByRole('button', { name: 'acme/demo-repo' })).toBeInTheDocument();
    expect(screen.queryByText('Removed acme/demo-repo.')).not.toBeInTheDocument();
    expect(deleteRepo).not.toHaveBeenCalled();
  });

  it('sends the delete once the undo window passes', async () => {
    await renderApp();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await removeDemoRepo();
      expect(deleteRepo).not.toHaveBeenCalled();
      await act(async () => {
        vi.advanceTimersByTime(UNDO_WINDOW_MS);
      });
      expect(deleteRepo).toHaveBeenCalledWith('r1');
      expect(screen.queryByText('Removed acme/demo-repo.')).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('sends the delete right away when the toast is dismissed, and restores the repo if it fails', async () => {
    deleteRepo.mockRejectedValueOnce(new Error('Forbidden'));
    await renderApp();
    await removeDemoRepo();

    await userEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(deleteRepo).toHaveBeenCalledWith('r1');
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not remove acme/demo-repo: Forbidden');
    expect(screen.getByRole('button', { name: 'acme/demo-repo' })).toBeInTheDocument();
  });
});

describe('App: getting back to the Dashboard', () => {
  it('links back from Findings via the breadcrumb and records each screen in history', async () => {
    await renderApp();
    expect(window.location.hash).toBe('#/dashboard');

    listFindings.mockImplementation((_repo, params) =>
      Promise.resolve({ items: [], total: params.status === 'ignored' ? 1 : 4, page: 1, limit: 10, counts: {} }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'acme/payment-service' }));
    expect(window.location.hash).toBe('#/repo/r2/findings');
    // The repo page has no repo switcher; the way to another repo is the Dashboard.
    expect(screen.queryByRole('combobox', { name: 'Switch repository' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Rescan' })).toBeEnabled();
    // Tabs carry counts: open/ignored from the API, components from the last scan.
    expect(await screen.findByRole('tab', { name: 'Findings (4)' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Ignored (1)' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'SBOM (10)' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Secrets (2)' })).toBeInTheDocument();
    expect(listFindings).toHaveBeenCalledWith('r2', expect.objectContaining({ status: 'ignored', limit: 1 }));
    const crumbs = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(within(crumbs).getByRole('link', { name: /Dashboard/ })).toHaveAttribute('href', '#/dashboard');

    // Simulate the browser Back button.
    await act(async () => {
      window.history.replaceState(null, '', '#/dashboard');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Dashboard' })).toBeInTheDocument());

    // Forward again returns to the same repo's findings.
    await act(async () => {
      window.history.replaceState(null, '', '#/repo/r2/findings');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(await screen.findByRole('navigation', { name: 'Breadcrumb' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'acme/payment-service' })).toBeInTheDocument();
  });
});

describe('App: signed vulnerability report', () => {
  it('exports the report from the repo header as PDF, and shows errors', async () => {
    const blob = new Blob(['%PDF']);
    exportVulnerabilityReport.mockResolvedValueOnce({ blob, filename: 'acme-vulnerabilities.pdf' });
    await renderApp();
    await userEvent.click(screen.getByRole('button', { name: 'acme/payment-service' }));

    const exportBtn = screen.getByRole('button', { name: /Export report/ });
    await userEvent.click(exportBtn);
    expect(screen.getAllByRole('menuitem').map((m) => m.textContent)).toEqual(['Signed JSON', 'Signed PDF']);
    await userEvent.click(screen.getByRole('menuitem', { name: 'Signed PDF' }));

    await waitFor(() => expect(downloadBlob).toHaveBeenCalledWith(blob, 'acme-vulnerabilities.pdf'));
    expect(exportVulnerabilityReport).toHaveBeenCalledWith('r2', 'pdf');

    exportVulnerabilityReport.mockRejectedValueOnce(new Error('Report signing is not configured'));
    await userEvent.click(screen.getByRole('button', { name: /Export report/ }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Signed JSON' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not export the report: Report signing is not configured');
  });
});

