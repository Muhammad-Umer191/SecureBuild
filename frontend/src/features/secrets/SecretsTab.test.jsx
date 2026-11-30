import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import SecretsTab from './SecretsTab.jsx';
import * as secretsApi from '../../api/secrets.js';

const MOCK_SECRETS = {
  items: [
    {
      id: 'sec1',
      ruleId: 'AWS_ACCESS_KEY',
      ruleName: 'AWS Access Key ID',
      severity: 'critical',
      file: '.env',
      line: 1,
      redactedMatch: 'AKIA****MPLE',
      reason: 'Detected an AWS IAM access key ID committed in source code.',
      recommendedAction: 'Rotate the AWS key.',
      status: 'open',
      ignore: null,
    },
  ],
  total: 1,
  counts: { critical: 1, high: 0, medium: 0, low: 0 },
};

describe('SecretsTab', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders redacted secret findings and lets analyst ignore one with a reason', async () => {
    vi.spyOn(secretsApi, 'listSecrets').mockResolvedValue(MOCK_SECRETS);
    const updateSpy = vi.spyOn(secretsApi, 'updateSecret').mockResolvedValue({
      ...MOCK_SECRETS.items[0],
      status: 'ignored',
      ignore: { reason: 'Fake test fixture' },
    });

    render(<SecretsTab repoId="r1" role="analyst" />);

    expect(await screen.findByText('AWS Access Key ID')).toBeInTheDocument();
    expect(screen.getByText('AKIA****MPLE')).toBeInTheDocument();
    expect(screen.getByText('.env:1')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Ignore' }));
    await userEvent.type(screen.getByLabelText('Ignore reason for .env:1'), 'Fake test fixture');
    await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));

    await waitFor(() =>
      expect(updateSpy).toHaveBeenCalledWith('sec1', { status: 'ignored', reason: 'Fake test fixture' }),
    );
  });

  it('hides ignore controls for viewer role', async () => {
    vi.spyOn(secretsApi, 'listSecrets').mockResolvedValue(MOCK_SECRETS);
    render(<SecretsTab repoId="r1" role="viewer" />);

    expect(await screen.findByText('AWS Access Key ID')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ignore' })).not.toBeInTheDocument();
  });
});
