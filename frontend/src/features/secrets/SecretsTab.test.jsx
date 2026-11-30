import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import SecretsTab from './SecretsTab.jsx';
import * as secretsApi from '../../api/secrets.js';

function makeSecret(overrides = {}) {
  return {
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
    ...overrides,
  };
}

const MOCK_SECRETS = {
  items: [makeSecret()],
  total: 1,
  counts: { critical: 1, high: 2, medium: 0, low: 0 },
};

describe('SecretsTab', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('shows the severity chart, one line per field, and no severity cards or dropdowns', async () => {
    vi.spyOn(secretsApi, 'listSecrets').mockResolvedValue(MOCK_SECRETS);
    render(<SecretsTab repoId="r1" role="analyst" />);

    expect(await screen.findByText('AWS Access Key ID')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Open secrets by severity' })).toBeInTheDocument();
    expect(screen.queryByText('Total open')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Severity')).not.toBeInTheDocument();

    expect(screen.getByText('AKIA****MPLE')).toBeInTheDocument();
    // The location is shown in full (it wraps instead of being cut off).
    expect(screen.getByText((_, el) => el?.classList?.contains('secrets__location') && el.textContent === '.env:1')).toBeInTheDocument();
    // Guidance is one line; the full reason + action is on hover.
    expect(screen.getByText('Rotate the AWS key.')).toHaveAttribute(
      'title',
      'Detected an AWS IAM access key ID committed in source code. Rotate the AWS key.',
    );
    expect(screen.queryByRole('navigation', { name: 'Secrets pagination' })).not.toBeInTheDocument();
  });

  it('filters by severity from the chart and by status from the dropdown', async () => {
    const spy = vi.spyOn(secretsApi, 'listSecrets').mockResolvedValue(MOCK_SECRETS);
    render(<SecretsTab repoId="r1" role="analyst" />);
    await screen.findByText('AWS Access Key ID');
    expect(spy).toHaveBeenLastCalledWith('r1', { status: 'open' });

    await userEvent.click(screen.getByRole('button', { name: /^High/ }));
    await waitFor(() => expect(spy).toHaveBeenLastCalledWith('r1', { status: 'open', severity: 'high' }));

    // Status starts on Open (not highlighted); adding Ignored means "all".
    const status = screen.getByRole('button', { name: 'Status: Open' });
    expect(status.closest('.filter-select')).not.toHaveClass('filter-select--active');
    await userEvent.click(status);
    await userEvent.click(screen.getByRole('option', { name: 'Ignored' }));
    await waitFor(() => expect(spy).toHaveBeenLastCalledWith('r1', { status: 'all', severity: 'high' }));
    await userEvent.click(screen.getByRole('option', { name: 'Open' }));
    await waitFor(() => expect(spy).toHaveBeenLastCalledWith('r1', { status: 'ignored', severity: 'high' }));
    await userEvent.keyboard('{Escape}');

    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    await waitFor(() => expect(spy).toHaveBeenLastCalledWith('r1', { status: 'open' }));
    expect(screen.getByRole('button', { name: 'Status: Open' })).toBeInTheDocument();
  });

  it('ignores a secret from the row menu through the reason modal', async () => {
    vi.spyOn(secretsApi, 'listSecrets').mockResolvedValue(MOCK_SECRETS);
    const updateSpy = vi.spyOn(secretsApi, 'updateSecret').mockResolvedValue({});
    const onChanged = vi.fn();
    render(<SecretsTab repoId="r1" role="analyst" onChanged={onChanged} />);
    await screen.findByText('AWS Access Key ID');

    await userEvent.click(screen.getByRole('button', { name: 'Actions for AWS Access Key ID at .env:1' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Ignore secret' }));
    const modal = screen.getByRole('dialog', { name: 'Ignore AWS Access Key ID?' });
    expect(within(modal).getByLabelText('Reason')).toHaveFocus();

    // Too short: blocked inside the modal.
    await userEvent.type(within(modal).getByLabelText('Reason'), 'abc');
    await userEvent.click(within(modal).getByRole('button', { name: 'Ignore secret' }));
    expect(within(modal).getByRole('alert')).toHaveTextContent(/at least 5 characters/);
    expect(updateSpy).not.toHaveBeenCalled();

    await userEvent.clear(within(modal).getByLabelText('Reason'));
    await userEvent.type(within(modal).getByLabelText('Reason'), 'Fake test fixture');
    await userEvent.click(within(modal).getByRole('button', { name: 'Ignore secret' }));
    await waitFor(() =>
      expect(updateSpy).toHaveBeenCalledWith('sec1', { status: 'ignored', reason: 'Fake test fixture' }),
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(onChanged).toHaveBeenCalled();
  });

  it('re-opens an ignored secret in one step', async () => {
    vi.spyOn(secretsApi, 'listSecrets').mockResolvedValue({
      ...MOCK_SECRETS,
      items: [makeSecret({ status: 'ignored', ignore: { reason: 'Fake test fixture' } })],
    });
    const updateSpy = vi.spyOn(secretsApi, 'updateSecret').mockResolvedValue({});
    render(<SecretsTab repoId="r1" role="admin" />);
    await screen.findByText('AWS Access Key ID');
    expect(screen.getByText('Fake test fixture')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /^Actions for/ }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Re-open' }));
    await waitFor(() => expect(updateSpy).toHaveBeenCalledWith('sec1', { status: 'open' }));
  });

  it('shows a long, nested location in full', async () => {
    const file = 'services/payments/config/environments/production/settings.local.env';
    vi.spyOn(secretsApi, 'listSecrets').mockResolvedValue({ ...MOCK_SECRETS, items: [makeSecret({ file, line: 42 })] });
    render(<SecretsTab repoId="r1" role="viewer" />);
    await screen.findByText('AWS Access Key ID');
    const cell = document.querySelector('.secrets__location');
    expect(cell).toHaveTextContent(`${file}:42`);
    expect(cell).not.toHaveClass('truncate');
    // Wrap points sit after each "/" only.
    expect(cell.querySelectorAll('wbr')).toHaveLength(file.split('/').length - 1);
  });

  it('pages through more than ten secrets', async () => {
    const items = Array.from({ length: 12 }, (_, i) => makeSecret({ id: `s${i}`, ruleName: `Rule ${i}`, line: i + 1 }));
    vi.spyOn(secretsApi, 'listSecrets').mockResolvedValue({ ...MOCK_SECRETS, items, total: 12 });
    render(<SecretsTab repoId="r1" role="viewer" />);
    await screen.findByText('Rule 0');

    expect(screen.getByText('1-10 of 12')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('Rule 11')).toBeInTheDocument();
    expect(screen.queryByText('Rule 0')).not.toBeInTheDocument();
  });

  it('hides row actions for viewers', async () => {
    vi.spyOn(secretsApi, 'listSecrets').mockResolvedValue(MOCK_SECRETS);
    render(<SecretsTab repoId="r1" role="viewer" />);

    expect(await screen.findByText('AWS Access Key ID')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Actions for/ })).not.toBeInTheDocument();
  });
});
