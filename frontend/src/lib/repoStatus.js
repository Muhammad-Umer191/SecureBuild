/** True while a repository has a scan queued or running in the background. */
export function isRepoScanning(repo) {
  if (!repo) return false;
  const status = repo.lastScan?.status;
  return repo.status === 'scanning' || status === 'queued' || status === 'running';
}

/** Collapse repo + last scan state into one label: 'scanning' | 'failed' | 'completed' | 'none'. */
export function scanLabel(repo) {
  if (isRepoScanning(repo)) return 'scanning';
  const status = repo.lastScan?.status;
  if (repo.status === 'error' || status === 'failed') return 'failed';
  if (status === 'completed') return 'completed';
  return 'none';
}
