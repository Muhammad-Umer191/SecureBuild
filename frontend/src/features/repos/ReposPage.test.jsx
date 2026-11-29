import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ReposPage from './ReposPage.jsx';

const REPOS = [
  {
    id: 'r1',
    name: 'acme/demo-repo',
    url: 'https://github.com/acme/demo-repo',
    status: 'idle',
    lastScan: { id: 's1', status: 'completed', findingsCount: 12, componentsCount: 40 },
  },
  { id: 'r2', name: 'acme/payment-service', url: 'https://github.com/acme/payment-service', status: 'scanning' },
];

function renderPage(props = {}) {
  const handlers = { onOpen: vi.fn(), onAdd: vi.fn(), onRemove: vi.fn().mockResolvedValue(), onRetry: vi.fn() };
  render(
    <ReposPage
      repoState={{ status: 'ready', items: REPOS, error: null }}
      activeRepoId="r1"
      canEdit
      busy={false}
      {...handlers}
      {...props}
    />,
  );
  return handlers;
}

describe('ReposPage', () => {
  it('lists repositories with scan status and filters by search', async () => {
    renderPage();
    expect(screen.getByText('2 repositories tracked')).toBeInTheDocument();
    expect(screen.getByText('Scanned')).toBeInTheDocument();
    expect(screen.getByText('Scanning')).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText('Search repositories'), 'payment');
    expect(screen.queryByRole('button', { name: 'acme/demo-repo' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'acme/payment-service' })).toBeInTheDocument();
  });

  it('asks for confirmation before removing a repository', async () => {
    const { onRemove, onOpen } = renderPage();

    await userEvent.click(screen.getByRole('button', { name: 'Remove acme/demo-repo' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onRemove).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: 'Remove acme/demo-repo' }));
    await userEvent.click(screen.getByRole('button', { name: 'Yes, remove' }));
    expect(onRemove).toHaveBeenCalledWith('r1');

    await userEvent.click(screen.getByRole('button', { name: 'acme/payment-service' }));
    expect(onOpen).toHaveBeenCalledWith('r2');
  });

  it('hides add and remove actions for viewers', () => {
    renderPage({ canEdit: false });
    expect(screen.queryByRole('button', { name: /Add repository/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Remove/ })).not.toBeInTheDocument();
  });
});
