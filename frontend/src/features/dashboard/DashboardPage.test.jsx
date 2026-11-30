import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import DashboardPage from './DashboardPage.jsx';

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
  const handlers = {
    onOpen: vi.fn(),
    onAdd: vi.fn(),
    onRescan: vi.fn(),
    onRemove: vi.fn().mockResolvedValue(),
    onRetry: vi.fn(),
  };
  render(
    <DashboardPage
      repoState={{ status: 'ready', items: REPOS, error: null }}
      canEdit
      busy={false}
      {...handlers}
      {...props}
    />,
  );
  return handlers;
}

describe('DashboardPage', () => {
  it('lists repositories with scan status and filters by search', async () => {
    renderPage();
    expect(screen.getByText('2 repositories tracked · 40 components in latest scans')).toBeInTheDocument();
    expect(screen.getByText('Scanned')).toBeInTheDocument();
    expect(screen.getByText('Scanning')).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText('Search repositories'), 'payment');
    expect(screen.queryByRole('button', { name: 'acme/demo-repo' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'acme/payment-service' })).toBeInTheDocument();
  });

  it('offers view, rescan and remove in the row menu', async () => {
    const { onOpen, onRescan, onRemove } = renderPage();

    await userEvent.click(screen.getByRole('button', { name: 'Actions for acme/demo-repo' }));
    expect(screen.getAllByRole('menuitem').map((el) => el.textContent)).toEqual([
      'View findings',
      'Rescan',
      'Remove repository',
    ]);
    await userEvent.click(screen.getByRole('menuitem', { name: 'Rescan' }));
    expect(onRescan).toHaveBeenCalledWith('r1');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();

    // Remove asks for confirmation first; Cancel returns focus to the row's menu button.
    const demoTrigger = screen.getByRole('button', { name: 'Actions for acme/demo-repo' });
    await userEvent.click(demoTrigger);
    await userEvent.click(screen.getByRole('menuitem', { name: 'Remove repository' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Remove acme/demo-repo?' });
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(demoTrigger).toHaveFocus();
    expect(onRemove).not.toHaveBeenCalled();

    await userEvent.click(demoTrigger);
    await userEvent.click(screen.getByRole('menuitem', { name: 'Remove repository' }));
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(onRemove).not.toHaveBeenCalled();

    await userEvent.click(demoTrigger);
    await userEvent.click(screen.getByRole('menuitem', { name: 'Remove repository' }));
    await userEvent.click(screen.getByRole('button', { name: 'Remove repository' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(onRemove).toHaveBeenCalledWith('r1');

    // Rescan is disabled while a scan is already running; Escape closes the menu.
    await userEvent.click(screen.getByRole('button', { name: 'Actions for acme/payment-service' }));
    expect(screen.getByRole('menuitem', { name: 'Rescan' })).toBeDisabled();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Actions for acme/payment-service' })).toHaveFocus();

    await userEvent.click(screen.getByRole('button', { name: 'Actions for acme/payment-service' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'View findings' }));
    expect(onOpen).toHaveBeenCalledWith('r2');
  });

  it('summarizes findings, components and repos needing attention', () => {
    renderPage();
    const summary = within(screen.getByRole('region', { name: 'Summary' }));
    expect(summary.getByText('Open findings').nextSibling).toHaveTextContent('12');
    // Components isn't actionable, so it's in the subtitle rather than a card.
    expect(summary.queryByText('Components')).not.toBeInTheDocument();
    expect(summary.getByText('Needs attention').nextSibling).toHaveTextContent('1');
    expect(summary.getByText('1 scanning')).toBeInTheDocument();
  });

  it('filters the table from the summary cards and clears the filter', async () => {
    renderPage();
    const summary = within(screen.getByRole('region', { name: 'Summary' }));
    const allCard = summary.getByRole('button', { name: /Repositories/ });
    const attentionCard = summary.getByRole('button', { name: /Needs attention/ });
    expect(allCard).toHaveAttribute('aria-pressed', 'true');
    expect(summary.getAllByRole('button')).toHaveLength(3);

    await userEvent.click(attentionCard);
    expect(attentionCard).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('button', { name: 'acme/demo-repo' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'acme/payment-service' })).toBeInTheDocument();

    await userEvent.click(summary.getByRole('button', { name: /Open findings/ }));
    expect(screen.getByRole('button', { name: 'acme/demo-repo' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'acme/payment-service' })).not.toBeInTheDocument();
    // Filtering never changes the sort.
    for (const header of screen.getAllByRole('columnheader')) {
      expect(header).not.toHaveAttribute('aria-sort');
    }

    expect(screen.queryByRole('status')).not.toBeInTheDocument();

    await userEvent.click(allCard);
    expect(allCard).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getAllByRole('row')).toHaveLength(3);

    // Clicking the selected card again also clears it.
    await userEvent.click(attentionCard);
    await userEvent.click(attentionCard);
    expect(allCard).toHaveAttribute('aria-pressed', 'true');
  });

  it('opens a repository when its row is clicked', async () => {
    const { onOpen } = renderPage();
    await userEvent.click(screen.getByText('acme/demo-repo').closest('tr').querySelector('td:nth-child(4)'));
    expect(onOpen).toHaveBeenCalledWith('r1');
  });

  it('shows long repository names on one line with the full name on hover', () => {
    const longName = 'acme/an-extremely-long-repository-name-that-would-otherwise-wrap-the-row';
    renderPage({
      repoState: { status: 'ready', items: [{ ...REPOS[0], name: longName }], error: null },
    });
    const nameBtn = screen.getByRole('button', { name: longName });
    expect(nameBtn).toHaveAttribute('title', longName);
    expect(nameBtn).toHaveClass('truncate');
  });

  it('keeps the original order until a header is clicked, then toggles sort', async () => {
    renderPage();
    const names = () => screen.getAllByRole('row').slice(1).map((row) => within(row).getAllByRole('button')[0].textContent);

    // Default: no sort, server order, and no header marked as sorted.
    expect(names()).toEqual(['acme/demo-repo', 'acme/payment-service']);
    for (const header of screen.getAllByRole('columnheader')) {
      expect(header).not.toHaveAttribute('aria-sort');
    }

    await userEvent.click(screen.getByRole('button', { name: 'Repository' }));
    expect(screen.getByRole('columnheader', { name: /Repository/ })).toHaveAttribute('aria-sort', 'ascending');
    expect(names()).toEqual(['acme/demo-repo', 'acme/payment-service']);

    await userEvent.click(screen.getByRole('button', { name: /Repository/ }));
    expect(names()).toEqual(['acme/payment-service', 'acme/demo-repo']);

    await userEvent.click(screen.getByRole('button', { name: 'Status' }));
    // Ascending status puts scanning before completed.
    expect(names()).toEqual(['acme/payment-service', 'acme/demo-repo']);
  });

  it('paginates repositories 10 per page', async () => {
    const many = Array.from({ length: 23 }, (_, i) => ({
      id: `m${i}`,
      name: `acme/repo-${String(i).padStart(2, '0')}`,
      url: `https://github.com/acme/repo-${i}`,
      status: 'idle',
      lastScan: { id: `s${i}`, status: 'completed', findingsCount: i, componentsCount: 1 },
    }));
    renderPage({ repoState: { status: 'ready', items: many, error: null } });

    expect(screen.getAllByRole('row')).toHaveLength(11);
    expect(screen.getByText('1-10 of 23')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'acme/repo-00' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();

    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('21-23 of 23')).toBeInTheDocument();
    expect(screen.getByText('Page 3 of 3')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();

    // Changing the sort returns to page 1 (Findings sorts highest first).
    await userEvent.click(screen.getByRole('button', { name: 'Findings' }));
    expect(screen.getByText('Page 1 of 3')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'acme/repo-22' })).toBeInTheDocument();

    // Searching narrows results and hides the pager when it fits on one page.
    await userEvent.type(screen.getByLabelText('Search repositories'), 'repo-2');
    expect(screen.queryByRole('navigation', { name: 'Repositories pagination' })).not.toBeInTheDocument();
  });

  it('hides add, rescan and remove actions for viewers', async () => {
    renderPage({ canEdit: false });
    expect(screen.queryByRole('button', { name: /Add repository/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Actions for acme/demo-repo' }));
    expect(screen.getAllByRole('menuitem').map((el) => el.textContent)).toEqual(['View findings']);
  });
});
