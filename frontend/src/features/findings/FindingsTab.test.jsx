import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import FindingsTab from './FindingsTab.jsx';
import * as findingsApi from '../../api/findings.js';

const MOCK_RESPONSE = {
  scan: { id: 's1', finishedAt: '2026-11-10T09:12:00.000Z', commitSha: 'a1b2c3d' },
  items: [
    {
      id: 'f1',
      vulnId: 'GHSA-jf85-cpcp-j695',
      cveIds: ['CVE-2019-10744'],
      summary: 'Prototype Pollution in lodash',
      package: { name: 'lodash', version: '4.17.11', ecosystem: 'npm', purl: 'pkg:npm/lodash@4.17.11' },
      direct: true,
      severity: 'critical',
      score: 9.1,
      hasFix: true,
      recommendedFix: '4.17.12',
      status: 'open',
      published: '2019-07-26T00:00:00.000Z',
    },
  ],
  page: 1,
  limit: 10,
  total: 1,
  counts: { critical: 1, high: 2, medium: 1, low: 0, none: 0, unknown: 0 },
};

describe('FindingsTab', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders severity summary cards and findings table, and opens drawer on click', async () => {
    vi.spyOn(findingsApi, 'listFindings').mockResolvedValue(MOCK_RESPONSE);
    const onOpenFinding = vi.fn();

    render(<FindingsTab repoId="r1" statusFilter="open" onOpenFinding={onOpenFinding} />);

    expect(await screen.findByText('GHSA-jf85-cpcp-j695')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Open findings by severity' })).toBeInTheDocument();
    // The chart replaced the severity cards.
    expect(screen.queryByText('Total open')).not.toBeInTheDocument();
    expect(screen.getByText('4.17.12')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'GHSA-jf85-cpcp-j695' }));
    expect(onOpenFinding).toHaveBeenCalledWith('f1');
  });

  it('filters by severity from the chart; clicking the block again clears it', async () => {
    const spy = vi.spyOn(findingsApi, 'listFindings').mockResolvedValue(MOCK_RESPONSE);

    render(<FindingsTab repoId="r1" statusFilter="open" onOpenFinding={vi.fn()} />);
    await screen.findByText('GHSA-jf85-cpcp-j695');

    const chart = within(screen.getByRole('region', { name: 'Open findings by severity' }));
    await userEvent.click(chart.getByRole('button', { name: /^Critical/ }));
    await waitFor(() =>
      expect(spy).toHaveBeenLastCalledWith('r1', expect.objectContaining({ severity: 'critical', page: 1 })),
    );
    expect(chart.getByRole('button', { name: /^Critical/ })).toHaveAttribute('aria-pressed', 'true');

    await userEvent.click(chart.getByRole('button', { name: /^Critical/ }));
    await waitFor(() => expect(spy.mock.lastCall[1]).not.toHaveProperty('severity'));

    await userEvent.click(chart.getByRole('button', { name: /^High/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    await waitFor(() => expect(spy.mock.lastCall[1]).not.toHaveProperty('severity'));
  });

  it('labels each filter, marks set filters, and clears them all', async () => {
    const spy = vi.spyOn(findingsApi, 'listFindings').mockResolvedValue(MOCK_RESPONSE);

    render(<FindingsTab repoId="r1" statusFilter="open" onOpenFinding={vi.fn()} />);
    await screen.findByText('GHSA-jf85-cpcp-j695');

    expect(screen.getByRole('search', { name: 'Filter findings' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Clear filters' })).not.toBeInTheDocument();

    const fix = screen.getByRole('button', { name: 'Fix: All' });
    await userEvent.click(fix);
    await userEvent.click(screen.getByRole('option', { name: 'Fix available' }));
    await waitFor(() => expect(spy).toHaveBeenLastCalledWith('r1', expect.objectContaining({ hasFix: 'true' })));
    expect(fix).toHaveAccessibleName('Fix: Fix available');
    expect(fix.closest('.filter-select')).toHaveClass('filter-select--active');

    // Ticking both choices of a yes/no filter is the same as no filter.
    await userEvent.click(screen.getByRole('option', { name: 'No fix' }));
    await waitFor(() => expect(spy.mock.lastCall[1]).not.toHaveProperty('hasFix'));
    await userEvent.click(screen.getByRole('option', { name: 'No fix' }));
    await userEvent.keyboard('{Escape}');

    await userEvent.click(screen.getByRole('button', { name: /^Dependency:/ }));
    await userEvent.click(screen.getByRole('option', { name: 'Transitive' }));
    await waitFor(() => expect(spy).toHaveBeenLastCalledWith('r1', expect.objectContaining({ direct: 'false' })));
    await userEvent.keyboard('{Escape}');

    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    await waitFor(() => {
      expect(spy.mock.lastCall[1]).not.toHaveProperty('hasFix');
      expect(spy.mock.lastCall[1]).not.toHaveProperty('direct');
    });
    expect(screen.getByRole('button', { name: 'Fix: All' }).closest('.filter-select')).not.toHaveClass('filter-select--active');
  });

  it('does not sort until a column header is clicked', async () => {
    const spy = vi.spyOn(findingsApi, 'listFindings').mockResolvedValue(MOCK_RESPONSE);

    render(<FindingsTab repoId="r1" statusFilter="open" onOpenFinding={vi.fn()} />);
    await screen.findByText('GHSA-jf85-cpcp-j695');

    expect(spy.mock.lastCall[1]).not.toHaveProperty('sort');
    for (const header of screen.getAllByRole('columnheader')) {
      expect(header).not.toHaveAttribute('aria-sort');
    }

    await userEvent.click(screen.getByRole('button', { name: 'Severity' }));
    await waitFor(() =>
      expect(spy).toHaveBeenLastCalledWith('r1', expect.objectContaining({ sort: 'severity', order: 'desc' })),
    );
  });

  it('keeps rows to one line per field and hides paging for a single page', async () => {
    vi.spyOn(findingsApi, 'listFindings').mockResolvedValue(MOCK_RESPONSE);

    render(<FindingsTab repoId="r1" statusFilter="open" onOpenFinding={vi.fn()} />);
    await screen.findByText('GHSA-jf85-cpcp-j695');

    expect(screen.getByText('Prototype Pollution in lodash')).toHaveAttribute('title', 'Prototype Pollution in lodash');
    expect(screen.getByText('lodash@4.17.11')).toHaveAttribute('title', 'lodash@4.17.11');
    const table = screen.getByRole('table', { name: 'Repository vulnerability findings' });
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual([
      'Vulnerability',
      'Package',
      'Severity',
      'Recommended fix',
    ]);
    // CVE ids live in the details drawer, not the table.
    expect(screen.queryByText('CVE-2019-10744')).not.toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Findings pagination' })).not.toBeInTheDocument();
  });
});
