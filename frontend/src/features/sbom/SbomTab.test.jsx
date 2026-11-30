import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('../../api/components.js', () => ({
  listComponents: vi.fn(),
  exportSbom: vi.fn(),
}));

import { listComponents, exportSbom } from '../../api/components.js';
import { ApiError } from '../../api/client.js';
import SbomTab from './SbomTab.jsx';
import { makeComponent, makeComponentsResponse } from '../../test/fixtures.js';

const items = [
  makeComponent(1, { name: 'qs', version: '6.5.2', purl: 'pkg:npm/qs@6.5.2', direct: false, licenses: ['BSD-3-Clause'], vulnerabilityCount: 1, maxSeverity: 'high' }),
  makeComponent(2, { name: 'express', version: '4.17.1', purl: 'pkg:npm/express@4.17.1', direct: true, licenses: [] }),
];

beforeEach(() => {
  vi.resetAllMocks();
  listComponents.mockResolvedValue(makeComponentsResponse(items, { total: 2 }));
});

afterEach(() => vi.restoreAllMocks());

describe('SbomTab', () => {
  it('renders summary cards and rows', async () => {
    render(<SbomTab repoId="r1" />);
    expect(screen.getByRole('status')).toHaveTextContent(/loading/i);

    const summary = await screen.findByRole('region', { name: 'SBOM summary' });
    const cards = within(summary).getAllByRole('button');
    expect(cards.map((c) => c.textContent)).toEqual(['All components312', 'Direct18', 'Transitive294', 'Vulnerable7']);
    // "All" is selected by default; ecosystems are no longer separate cards.
    expect(cards[0]).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByText(/npm packages/)).not.toBeInTheDocument();
    // No commit hash in the scan line.
    expect(screen.getByText(/Latest scan finished/)).not.toHaveTextContent('a1b2c3d');

    const rows = screen.getAllByRole('row');
    expect(rows).toHaveLength(3); // header + 2
    const qsRow = within(screen.getByRole('rowheader', { name: 'qs' }).closest('tr'));
    expect(qsRow.getByText('6.5.2')).toBeInTheDocument();
    expect(qsRow.getByText('BSD-3-Clause')).toBeInTheDocument();
    expect(qsRow.getByText('High')).toBeInTheDocument(); // text label, not colour only
    expect(qsRow.getByText('pkg:npm/qs@6.5.2')).toHaveClass('mono');
    expect(screen.getByText('Unknown', { selector: 'span.muted' })).toBeInTheDocument(); // no license info
    // No sort until a header is clicked.
    expect(listComponents.mock.lastCall[1]).not.toHaveProperty('sort');
    expect(listComponents).toHaveBeenCalledWith('r1', expect.objectContaining({ page: 1 }));
  });

  it('calls the API with the right params when filters change', async () => {
    const user = userEvent.setup();
    render(<SbomTab repoId="r1" />);
    await screen.findByRole('table');

    await user.click(screen.getByRole('button', { name: /^Ecosystem:/ }));
    // Each ecosystem option shows its component count.
    expect(screen.getByRole('option', { name: 'npm (300)' })).toBeInTheDocument();
    await user.click(screen.getByRole('option', { name: /^npm/ }));
    await waitFor(() => expect(listComponents).toHaveBeenLastCalledWith('r1', expect.objectContaining({ ecosystem: 'npm' })));
    // Several ecosystems at once go as a comma list.
    await user.click(screen.getByRole('option', { name: /^PyPI/ }));
    await waitFor(() => expect(listComponents).toHaveBeenLastCalledWith('r1', expect.objectContaining({ ecosystem: 'npm,PyPI' })));
    await user.keyboard('{Escape}');

    // The cards are the dependency / vulnerable filter (no separate dropdown or toggle).
    expect(screen.queryByRole('button', { name: /^Dependency:/ })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Vulnerable only')).not.toBeInTheDocument();
    const summary = within(screen.getByRole('region', { name: 'SBOM summary' }));

    await user.click(summary.getByRole('button', { name: /^Transitive/ }));
    await waitFor(() =>
      expect(listComponents).toHaveBeenLastCalledWith('r1', expect.objectContaining({ ecosystem: 'npm,PyPI', direct: 'false' })),
    );

    await user.click(summary.getByRole('button', { name: /^Vulnerable/ }));
    await waitFor(() => {
      expect(listComponents).toHaveBeenLastCalledWith('r1', expect.objectContaining({ vulnerable: 'true' }));
      expect(listComponents.mock.lastCall[1]).not.toHaveProperty('direct');
    });
    expect(summary.getByRole('button', { name: /^Vulnerable/ })).toHaveAttribute('aria-pressed', 'true');

    // Clicking the selected card again goes back to All.
    await user.click(summary.getByRole('button', { name: /^Vulnerable/ }));
    await waitFor(() => expect(listComponents.mock.lastCall[1]).not.toHaveProperty('vulnerable'));
    expect(summary.getByRole('button', { name: /^All components/ })).toHaveAttribute('aria-pressed', 'true');

    await user.click(screen.getByRole('button', { name: /vulnerabilities/i }));
    await waitFor(() => expect(listComponents).toHaveBeenLastCalledWith('r1', expect.objectContaining({ sort: 'vulns', order: 'desc', page: 1 })));
  });

  it('debounces the search box', async () => {
    const user = userEvent.setup();
    render(<SbomTab repoId="r1" />);
    await screen.findByRole('table');
    listComponents.mockClear();

    await user.type(screen.getByLabelText('Search'), 'lodash');
    expect(listComponents).not.toHaveBeenCalled(); // not on every keystroke
    await waitFor(() => expect(listComponents).toHaveBeenCalledTimes(1), { timeout: 2000 });
    expect(listComponents).toHaveBeenCalledWith('r1', expect.objectContaining({ q: 'lodash' }));
  });

  it('paginates', async () => {
    listComponents.mockResolvedValue(makeComponentsResponse(items, { total: 45, limit: 20 }));
    const user = userEvent.setup();
    render(<SbomTab repoId="r1" />);
    await screen.findByText('Page 1 of 3');
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(listComponents).toHaveBeenLastCalledWith('r1', expect.objectContaining({ page: 2 })));
  });

  it('shows an empty state with a way to clear filters', async () => {
    listComponents.mockResolvedValue(makeComponentsResponse([], { total: 0 }));
    const user = userEvent.setup();
    render(<SbomTab repoId="r1" />);
    await user.click(await screen.findByRole('button', { name: /^Vulnerable/ }));
    expect(await screen.findByText('No components match these filters')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /^All components/ })).toHaveAttribute('aria-pressed', 'true'),
    );
  });

  it('shows the no-scan state', async () => {
    listComponents.mockRejectedValue(new ApiError('No completed scan', { code: 'NO_SCAN', status: 404 }));
    render(<SbomTab repoId="r1" />);
    expect(await screen.findByText('No completed scan yet')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export CycloneDX' })).toBeDisabled();
  });

  it('shows an error state with retry', async () => {
    listComponents.mockRejectedValueOnce(new ApiError('Server exploded', { code: 'INTERNAL_ERROR', status: 500 }));
    const user = userEvent.setup();
    render(<SbomTab repoId="r1" />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Server exploded');
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('table')).toBeInTheDocument();
  });

  it('exports CycloneDX: fetches the blob and triggers a download, then revokes the URL', async () => {
    const blob = new Blob(['{}'], { type: 'application/json' });
    exportSbom.mockResolvedValue({ blob, filename: 'acme-demo-sbom.cdx.json' });
    URL.createObjectURL = vi.fn(() => 'blob:fake');
    URL.revokeObjectURL = vi.fn();
    let downloaded = null;
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click() {
      downloaded = { href: this.href, download: this.download };
    });

    const user = userEvent.setup();
    render(<SbomTab repoId="r1" />);
    await screen.findByRole('table');
    await user.click(screen.getByRole('button', { name: 'Export CycloneDX' }));

    await waitFor(() => expect(clickSpy).toHaveBeenCalled());
    expect(exportSbom).toHaveBeenCalledWith('r1', undefined);
    expect(URL.createObjectURL).toHaveBeenCalledWith(blob);
    expect(downloaded).toEqual({ href: 'blob:fake', download: 'acme-demo-sbom.cdx.json' });
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:fake');
  });

  it('shows an error when export fails', async () => {
    exportSbom.mockRejectedValue(new ApiError('Too many requests', { code: 'RATE_LIMITED', status: 429 }));
    const user = userEvent.setup();
    render(<SbomTab repoId="r1" />);
    await screen.findByRole('table');
    await user.click(screen.getByRole('button', { name: 'Export CycloneDX' }));
    expect(await screen.findByText('Too many requests')).toBeInTheDocument();
  });
});
