import { describe, it, expect, vi } from 'vitest';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import SeverityChart from './SeverityChart.jsx';

const COUNTS = { critical: 2, high: 3, medium: 4, low: 1, none: 0, unknown: 0 };

describe('SeverityChart', () => {
  it('draws one block per non-empty severity, in severity order, with names and shares', () => {
    render(<SeverityChart title="Open findings by severity" counts={COUNTS} onSelect={vi.fn()} />);

    const chart = screen.getByRole('region', { name: 'Open findings by severity' });
    expect(within(chart).getByText('10 findings')).toBeInTheDocument();
    const blocks = within(chart)
      .getAllByRole('button')
      .map((b) => b.getAttribute('aria-label'));
    expect(blocks).toEqual([
      'Critical: 2 findings, 20%',
      'High: 3 findings, 30%',
      'Medium: 4 findings, 40%',
      'Low: 1 finding, 10%',
    ]);

    // Table view keeps every value reachable without hovering.
    const table = within(chart).getByRole('table');
    expect(within(table).getByRole('row', { name: 'Medium 4 40%' })).toBeInTheDocument();
  });

  it('folds none/unknown into Other, and skips empty severities', () => {
    render(
      <SeverityChart
        title="t"
        counts={{ critical: 0, high: 1, medium: 0, low: 0, none: 1, unknown: 2 }}
        onSelect={vi.fn()}
      />,
    );
    const labels = screen.getAllByRole('button').map((b) => b.getAttribute('aria-label'));
    expect(labels).toEqual(['High: 1 finding, 25%', 'Other: 3 findings, 75%']);
    // "Other" has no single severity to filter on.
    expect(screen.getByRole('button', { name: /^Other/ })).toBeDisabled();
  });

  it('filters on click, marks the selected block, and shows details on hover and focus', async () => {
    const onSelect = vi.fn();
    const { rerender } = render(<SeverityChart title="t" counts={COUNTS} onSelect={onSelect} />);

    const high = screen.getByRole('button', { name: /^High/ });
    await userEvent.hover(high);
    expect(screen.getByText('3 · 30%')).toBeInTheDocument();

    await userEvent.click(high);
    expect(onSelect).toHaveBeenCalledWith('high');

    rerender(<SeverityChart title="t" counts={COUNTS} selected="high" onSelect={onSelect} />);
    expect(screen.getByRole('button', { name: /^High/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /^Critical/ })).toHaveClass('sev-chart__block--dim');

    await userEvent.unhover(screen.getByRole('button', { name: /^High/ }));
    act(() => screen.getByRole('button', { name: /^Low/ }).focus());
    expect(screen.getByText('1 · 10%')).toBeInTheDocument();
  });

  it('renders nothing when there are no findings', () => {
    const { container } = render(<SeverityChart title="t" counts={{}} />);
    expect(container).toBeEmptyDOMElement();
  });
});
