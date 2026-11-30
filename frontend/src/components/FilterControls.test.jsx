import { describe, it, expect, vi } from 'vitest';
import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FilterSelect, toBinary, toCsv } from './FilterControls.jsx';

const OPTIONS = [
  { value: 'npm', label: 'npm' },
  { value: 'PyPI', label: 'PyPI' },
  { value: 'Go', label: 'Go' },
];

function Harness({ onChange = () => {} }) {
  const [value, setValue] = useState([]);
  return (
    <FilterSelect
      id="eco"
      label="Ecosystem"
      options={OPTIONS}
      value={value}
      onChange={(v) => {
        setValue(v);
        onChange(v);
      }}
    />
  );
}

describe('FilterSelect', () => {
  it('opens a checkbox panel, ticks several options and summarises them on the button', async () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    const trigger = screen.getByRole('button', { name: 'Ecosystem: All' });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');

    await userEvent.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('listbox', { name: 'Ecosystem' })).toHaveAttribute('aria-multiselectable', 'true');

    await userEvent.click(screen.getByRole('option', { name: 'PyPI' }));
    await userEvent.click(screen.getByRole('option', { name: 'npm' }));
    // Stays open for more ticks, and keeps the options' order.
    expect(onChange).toHaveBeenLastCalledWith(['npm', 'PyPI']);
    expect(screen.getByRole('option', { name: 'npm' })).toHaveAttribute('aria-selected', 'true');
    expect(trigger).toHaveAccessibleName('Ecosystem: npm, PyPI');

    await userEvent.click(screen.getByRole('option', { name: 'Go' }));
    expect(trigger).toHaveAccessibleName('Ecosystem: 3 selected');
  });

  it('supports the keyboard: arrows move, Space ticks, Escape closes back to the button', async () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    const trigger = screen.getByRole('button', { name: /Ecosystem/ });

    trigger.focus();
    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getByRole('option', { name: 'npm' })).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}{ }');
    expect(onChange).toHaveBeenLastCalledWith(['PyPI']);
    await userEvent.keyboard('{End}');
    expect(screen.getByRole('option', { name: 'Go' })).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getByRole('option', { name: 'npm' })).toHaveFocus();

    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('clears from inside the panel and closes on an outside click', async () => {
    render(
      <div>
        <Harness />
        <p>outside</p>
      </div>,
    );
    await userEvent.click(screen.getByRole('button', { name: /Ecosystem/ }));
    expect(screen.queryByRole('button', { name: 'Clear' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('option', { name: 'npm' }));
    await userEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(screen.getByRole('button', { name: 'Ecosystem: All' })).toHaveFocus();
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /Ecosystem/ }));
    await userEvent.click(screen.getByText('outside'));
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });
});

describe('filter value helpers', () => {
  it('turns ticked values into request params', () => {
    expect(toCsv([])).toBe('');
    expect(toCsv(['npm', 'PyPI'])).toBe('npm,PyPI');
    expect(toBinary([])).toBe('');
    expect(toBinary(['true'])).toBe('true');
    expect(toBinary(['true', 'false'])).toBe('');
  });
});
