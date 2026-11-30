import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import PolicyPage from './PolicyPage.jsx';
import * as policyApi from '../../api/policy.js';

describe('PolicyPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('loads policy thresholds and saves updated rules after confirmation', async () => {
    vi.spyOn(policyApi, 'getPolicy').mockResolvedValue({
      id: 'p1',
      policyVersion: 1,
      maxCritical: 0,
      maxHigh: 5,
      blockOnSecrets: true,
      updatedAt: '2026-11-30T10:00:00.000Z',
    });
    const updateSpy = vi.spyOn(policyApi, 'updatePolicy').mockResolvedValue({
      id: 'p1',
      policyVersion: 2,
      maxCritical: 2,
      maxHigh: 5,
      blockOnSecrets: true,
      updatedAt: '2026-11-30T10:05:00.000Z',
    });

    render(<PolicyPage currentUser={{ id: 'u1', role: 'admin' }} />);

    const critInput = await screen.findByLabelText('Max open critical vulnerabilities');
    await userEvent.clear(critInput);
    await userEvent.type(critInput, '2');
    await userEvent.click(screen.getByRole('button', { name: 'Save policy' }));

    // ConfirmDialog opens before mutating policy
    expect(screen.getByText('Update build policy?')).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole('button', { name: 'Save policy' })[1]);

    await waitFor(() =>
      expect(updateSpy).toHaveBeenCalledWith({
        maxCritical: 2,
        maxHigh: 5,
        blockOnSecrets: true,
      }),
    );
    expect(await screen.findByText(/Saved Policy v2/i)).toBeInTheDocument();
  });

  it('blocks non-admin users from editing policy', () => {
    render(<PolicyPage currentUser={{ id: 'u2', role: 'analyst' }} />);
    expect(screen.getByText('Restricted')).toBeInTheDocument();
  });
});
