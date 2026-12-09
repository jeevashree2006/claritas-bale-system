import { useState } from 'react';
import { CalendarClock, Inbox, Play, ScanSearch } from 'lucide-react';
import { Alert, Badge, Button, Card, EmptyState, Table } from '../../../ui-kit';
import useApi from '../../../hooks/useApi';
import api, { getErrorMessage } from '../../../services/api';
import { formatDateTime, formatDate, humanize } from '../../bale-payments/shared/format';
import './agents.css';

/** Step / job status → Badge tone (OK | SKIPPED | FAILED plus the usual run statuses). */
const TONES = { OK: 'success', SUCCESS: 'success', COMPLETED: 'success', SKIPPED: 'neutral', WARNING: 'warning', FAILED: 'danger', ERROR: 'danger', RUNNING: 'info' };
const StepBadge = ({ status }) => (status ? <Badge tone={TONES[status] || 'neutral'} dot>{humanize(status)}</Badge> : <span className="text-muted">—</span>);

const formatMs = (ms) => (ms == null ? '—' : ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`);

/**
 * Daily cycle (all agents in order) + on-demand anomaly check / report-inbox check, and recent scheduled jobs.
 * Admin runs; MD sees the job history only.
 */
export default function DailyCyclePanel({ canEdit, onChanged }) {
  const jobs = useApi('/agents/jobs');
  const [busy, setBusy] = useState(null); // 'cycle' | 'anomaly' | 'intake'
  const [result, setResult] = useState(null); // { tone, text, steps?, ms? }

  const run = async (kind, url) => {
    setBusy(kind);
    setResult(null);
    try {
      const res = await api.post(url, null, { timeout: 120000 });
      const d = res.data.data || {};
      const failed = d.steps?.some((s) => s.status === 'FAILED');
      setResult({ tone: failed ? 'warning' : 'success', text: res.data.message || d.summary || 'Done.', steps: d.steps, ms: d.ms });
    } catch (err) {
      setResult({ tone: 'danger', text: getErrorMessage(err) });
    } finally {
      setBusy(null);
      jobs.reload();
      onChanged?.();
    }
  };

  return (
    <Card
      title="Daily cycle & scheduled jobs"
      subtitle="The scheduler runs the daily cycle once a day at the confirmed DAILY_RUN_HOUR (Settings › Business Rules)."
      actions={canEdit && (
        <div className="ag-toolbar-actions">
          <Button variant="outline" size="sm" icon={ScanSearch} onClick={() => run('anomaly', '/agents/anomaly/run')} loading={busy === 'anomaly'} disabled={!!busy && busy !== 'anomaly'}>
            Run anomaly check
          </Button>
          <Button variant="outline" size="sm" icon={Inbox} onClick={() => run('intake', '/agents/intake/run')} loading={busy === 'intake'} disabled={!!busy && busy !== 'intake'}>
            Check report inbox
          </Button>
          <Button size="sm" icon={Play} onClick={() => run('cycle', '/agents/daily-cycle')} loading={busy === 'cycle'} disabled={!!busy && busy !== 'cycle'}>
            Run daily cycle
          </Button>
        </div>
      )}
      flush
    >
      {busy === 'cycle' && (
        <div className="ag-panel__pad"><Alert tone="info" title="Running the daily cycle…">Every agent runs in order – this can take about 10 seconds.</Alert></div>
      )}
      {result && (
        <div className="ag-panel__pad">
          <Alert tone={result.tone} onClose={() => setResult(null)} title={result.ms != null ? `Finished in ${formatMs(result.ms)}` : undefined}>
            {result.text}
          </Alert>
        </div>
      )}
      {result?.steps?.length > 0 && (
        <Table
          rowKey="step"
          rows={result.steps}
          columns={[
            { key: 'step', label: 'Step', render: (r) => <strong>{humanize(r.step)}</strong> },
            { key: 'status', label: 'Status', render: (r) => <StepBadge status={r.status} /> },
            { key: 'summary', label: 'Result', render: (r) => <span className="ag-msg" style={{ display: 'block' }}>{r.summary || '—'}</span> },
            { key: 'ms', label: 'Time', align: 'right', render: (r) => <span className="mo-num">{formatMs(r.ms)}</span> },
          ]}
        />
      )}

      <h3 className="ag-panel__title">Recent scheduled jobs</h3>
      {jobs.error ? (
        <div className="ag-panel__pad">
          <Alert tone="danger" title="Could not load scheduled jobs" action={<Button size="sm" variant="outline" onClick={jobs.reload}>Retry</Button>}>{jobs.error}</Alert>
        </div>
      ) : (
        <Table
          loading={jobs.loading}
          rows={jobs.data || []}
          empty={<EmptyState icon={CalendarClock} compact title="No scheduled jobs yet" description="Each daily-cycle run (scheduled or on demand) is listed here." />}
          columns={[
            { key: 'job', label: 'Job', render: (r) => <><strong>{humanize(r.job)}</strong><span className="mo-sub">For {formatDate(r.run_date)}</span></> },
            { key: 'started_at', label: 'Started', render: (r) => <span style={{ whiteSpace: 'nowrap' }}>{formatDateTime(r.started_at)}</span> },
            { key: 'finished_at', label: 'Finished', render: (r) => <span style={{ whiteSpace: 'nowrap' }}>{formatDateTime(r.finished_at)}</span> },
            { key: 'status', label: 'Status', render: (r) => <StepBadge status={r.status} /> },
            { key: 'summary', label: 'Summary', render: (r) => <span className="ag-summary" title={r.summary || ''}>{r.summary || '—'}</span> },
          ]}
        />
      )}
    </Card>
  );
}
