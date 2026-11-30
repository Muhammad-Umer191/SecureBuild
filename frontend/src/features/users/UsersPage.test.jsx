import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('../../api/auth.js', () => ({
  listUsers: vi.fn(),
  createUser: vi.fn(),
  updateUserRole: vi.fn(),
}));

import { createUser, listUsers, updateUserRole } from '../../api/auth.js';
import UsersPage from './UsersPage.jsx';

const ME = { id: 'u1', name: 'Ana Admin', email: 'ana@example.com', role: 'admin' };
const USERS = [
  ME,
  { id: 'u2', name: 'Bo Analyst', email: 'bo@example.com', role: 'analyst' },
  { id: 'u3', name: 'Cy Viewer', email: 'cy@example.com', role: 'viewer' },
];

beforeEach(() => {
  vi.resetAllMocks();
  listUsers.mockResolvedValue({ items: USERS });
});

describe('UsersPage', () => {
  it('lists users with role cards that filter, and search', async () => {
    render(<UsersPage currentUser={ME} />);
    expect(await screen.findByText('Bo Analyst')).toBeInTheDocument();
    expect(screen.getByText('3 people in your organization')).toBeInTheDocument();

    const cards = within(screen.getByRole('region', { name: 'Users by role' }));
    expect(cards.getAllByRole('button').map((b) => b.textContent)).toEqual([
      'All users3',
      'Admins1',
      'Analysts1',
      'Viewers1',
    ]);
    expect(cards.getByRole('button', { name: /All users/ })).toHaveAttribute('aria-pressed', 'true');

    await userEvent.click(cards.getByRole('button', { name: /Viewers/ }));
    expect(screen.getByText('Cy Viewer')).toBeInTheDocument();
    expect(screen.queryByText('Bo Analyst')).not.toBeInTheDocument();
    await userEvent.click(cards.getByRole('button', { name: /Viewers/ }));
    expect(screen.getByText('Bo Analyst')).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText('Search'), 'bo@');
    expect(screen.getByText('Bo Analyst')).toBeInTheDocument();
    expect(screen.queryByText('Cy Viewer')).not.toBeInTheDocument();
  });

  it("changes a role through the row menu and a confirmation; you can't change your own", async () => {
    updateUserRole.mockResolvedValue({});
    render(<UsersPage currentUser={ME} />);
    await screen.findByText('Bo Analyst');

    expect(screen.queryByRole('button', { name: 'Actions for Ana Admin' })).not.toBeInTheDocument();
    expect(within(screen.getByText('Ana Admin').closest('tr')).getByText('You')).toBeInTheDocument();

    const trigger = screen.getByRole('button', { name: 'Actions for Bo Analyst' });
    await userEvent.click(trigger);
    expect(screen.getAllByRole('menuitem').map((m) => m.textContent)).toEqual(['Make admin', 'Make viewer']);
    await userEvent.click(screen.getByRole('menuitem', { name: 'Make viewer' }));

    const dialog = screen.getByRole('alertdialog', { name: 'Make Bo Analyst viewer?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(updateUserRole).not.toHaveBeenCalled();
    expect(trigger).toHaveFocus();

    await userEvent.click(trigger);
    await userEvent.click(screen.getByRole('menuitem', { name: 'Make viewer' }));
    await userEvent.click(screen.getByRole('button', { name: 'Make viewer' }));
    await waitFor(() => expect(updateUserRole).toHaveBeenCalledWith('u2', 'viewer'));
    expect(within(screen.getByText('Bo Analyst').closest('tr')).getByText('Viewer')).toBeInTheDocument();
  });

  it('adds a user in a modal and shows the one-time password there', async () => {
    createUser.mockResolvedValue({
      user: { id: 'u4', name: 'Di New', email: 'di@example.com', role: 'viewer' },
      password: 'Temp-Pass-123',
    });
    render(<UsersPage currentUser={ME} />);
    await screen.findByText('Bo Analyst');

    await userEvent.click(screen.getByRole('button', { name: '+ Add user' }));
    const dialog = screen.getByRole('dialog', { name: 'Add user' });
    expect(within(dialog).getByLabelText('Full name')).toHaveFocus();

    // Missing fields are caught before calling the API.
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add user' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent(/name and an email/);
    expect(createUser).not.toHaveBeenCalled();

    await userEvent.type(within(dialog).getByLabelText('Full name'), 'Di New');
    await userEvent.type(within(dialog).getByLabelText('Email'), 'di@example.com');
    await userEvent.click(within(dialog).getByRole('radio', { name: /Viewer/ }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add user' }));

    await waitFor(() =>
      expect(createUser).toHaveBeenCalledWith({ name: 'Di New', email: 'di@example.com', role: 'viewer' }),
    );
    const done = await screen.findByRole('dialog', { name: 'Di New is ready' });
    expect(within(done).getByText('Temp-Pass-123')).toBeInTheDocument();
    expect(within(done).getByRole('button', { name: /Copy password/ })).toBeInTheDocument();

    await userEvent.click(within(done).getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByText('Di New')).toBeInTheDocument();
    expect(screen.getByText('4 people in your organization')).toBeInTheDocument();
  });

  it('shows an error with retry when users cannot be loaded', async () => {
    listUsers.mockRejectedValueOnce(new Error('Admin access required.'));
    render(<UsersPage currentUser={ME} />);
    expect(await screen.findByText('Could not load users')).toBeInTheDocument();
    listUsers.mockResolvedValue({ items: USERS });
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Bo Analyst')).toBeInTheDocument();
  });
});
