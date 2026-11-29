import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AuditLogPage from './AuditLogPage.jsx';
import * as auditApi from '../../api/audit.js';

const ENTRIES = [
  {
    id: 'a2',
    actor: 'u1',
    actorRole: 'admin',
    action: 'repo.soft_delete',
    resourceType: 'repo',
    resourceId: 'r1',
    details: { name: 'acme/demo-repo' },
    createdAt: '2026-11-20T10:00:00.000Z',
  },
  {
    id: 'a1',
    actor: 'u2aaaaaa',
    actorRole: 'analyst',
    action: 'vulnerability.status_change',
    resourceType: 'finding',
    resourceId: 'f1',
    details: { status: 'ignored' },
    createdAt: '2026-11-19T10:00:00.000Z',
  },
];

describe('AuditLogPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders audit entries with readable labels and filters by action', async () => {
    vi.spyOn(auditApi, 'listAuditLog').mockResolvedValue({ items: ENTRIES, page: 1, limit: 25, total: 2 });

    render(<AuditLogPage currentUser={{ id: 'u1' }} />);

    expect(await screen.findByText('Repository removed')).toBeInTheDocument();
    expect(screen.getByText('acme/demo-repo')).toBeInTheDocument();
    expect(screen.getByText('You')).toBeInTheDocument();
    expect(screen.getByText('Status → ignored')).toBeInTheDocument();

    await userEvent.selectOptions(screen.getByLabelText('Filter by action'), 'repo.soft_delete');
    expect(screen.queryByText('Status → ignored')).not.toBeInTheDocument();
  });

  it('pages through results', async () => {
    const spy = vi
      .spyOn(auditApi, 'listAuditLog')
      .mockResolvedValue({ items: ENTRIES, page: 1, limit: 25, total: 60 });

    render(<AuditLogPage currentUser={{ id: 'u1' }} />);
    expect(await screen.findByText('Page 1 of 3')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(spy).toHaveBeenLastCalledWith({ page: 2, limit: 25 });
  });

  it('shows the error from a forbidden response', async () => {
    vi.spyOn(auditApi, 'listAuditLog').mockRejectedValue(new Error('You do not have permission'));
    render(<AuditLogPage currentUser={{ id: 'u3' }} />);
    expect(await screen.findByText('You do not have permission')).toBeInTheDocument();
  });
});
