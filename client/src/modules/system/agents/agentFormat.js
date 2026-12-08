/** Formatting helpers for the Agents screen. */

/** 0 → "<1s", 75 → "1m 15s", 3700 → "1h 1m" */
export function formatDuration(sec, running = false) {
  if (sec === null || sec === undefined) return '—';
  const s = Math.max(0, Number(sec));
  let out;
  if (s < 1) out = '<1s';
  else if (s < 60) out = `${s}s`;
  else if (s < 3600) out = `${Math.floor(s / 60)}m ${s % 60}s`;
  else out = `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
  return running ? `${out} (running)` : out;
}

export const RUN_STATUS_OPTIONS = [
  { value: 'RUNNING', label: 'Running' },
  { value: 'SUCCESS', label: 'Success' },
  { value: 'WARNING', label: 'Warning' },
  { value: 'FAILED', label: 'Failed' },
];

export const YES_NO_OPTIONS = [
  { value: 'yes', label: 'Yes' },
  { value: 'no', label: 'No' },
];

export const LEVEL_OPTIONS = [
  { value: 'CRITICAL', label: 'Critical' },
  { value: 'WARNING', label: 'Warning' },
  { value: 'INFO', label: 'Info' },
];
