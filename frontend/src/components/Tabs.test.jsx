import { describe, it, expect } from 'vitest';
import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Tabs from './Tabs.jsx';

const TABS = [
  { id: 'findings', label: 'Findings', count: 12 },
  { id: 'ignored', label: 'Ignored', count: 0 },
  { id: 'sbom', label: 'SBOM' },
  { id: 'history', label: 'History' },
];

function Harness() {
  const [value, setValue] = useState('findings');
  return <Tabs label="Repository views" tabs={TABS} value={value} onChange={setValue} />;
}

describe('Tabs', () => {
  it('shows counts in the tab names and only the selected tab is in the Tab order', () => {
    render(<Harness />);
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((t) => t.textContent)).toEqual(['Findings12', 'Ignored0', 'SBOM', 'History']);
    expect(screen.getByRole('tab', { name: 'Findings (12)' })).toHaveAttribute('aria-selected', 'true');
    expect(tabs.map((t) => t.tabIndex)).toEqual([0, -1, -1, -1]);
  });

  it('moves and selects with the arrow keys, Home and End', async () => {
    render(<Harness />);
    screen.getByRole('tab', { name: /Findings/ }).focus();

    await userEvent.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: /Ignored/ })).toHaveFocus();
    expect(screen.getByRole('tab', { name: /Ignored/ })).toHaveAttribute('aria-selected', 'true');

    await userEvent.keyboard('{End}');
    expect(screen.getByRole('tab', { name: 'History' })).toHaveFocus();
    await userEvent.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: /Findings/ })).toHaveFocus();
    await userEvent.keyboard('{ArrowLeft}');
    expect(screen.getByRole('tab', { name: 'History' })).toHaveAttribute('aria-selected', 'true');
    await userEvent.keyboard('{Home}');
    expect(screen.getByRole('tab', { name: /Findings/ })).toHaveAttribute('aria-selected', 'true');
  });

  it('selects on click', async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole('tab', { name: 'SBOM' }));
    expect(screen.getByRole('tab', { name: 'SBOM' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: /Findings/ })).toHaveAttribute('aria-selected', 'false');
  });
});
