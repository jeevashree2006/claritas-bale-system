import { useMemo, useState } from 'react';
import { Play, BellRing, RefreshCw } from 'lucide-react';
import { Alert, Badge, Button, Card, Input, PageHeader, Select, Table, useToast } from '../../ui-kit';
import useApi from '../../hooks/useApi';
import useLookups from '../../hooks/useLookups';
import { useAuth } from '../../context/AuthContext';
import api, { getErrorMessage } from '../../services/api';
import { formatDateTime, formatKg, formatNumber, todayIST } from '../../utils/format';

/* Cell colours per check status (theme tokens only). */
const CELL = {
  POSTED: { bg: 'var(--color-success-bg)', fg: 'var(--color-success)' },
  OK: { bg: 'var(--color-success-bg)', fg: 'var(--color-success)' },
  MISSING: { bg: 'var(--color-danger-bg)', fg: 'var(--color-danger)' },
  LOW: { bg: 'var(--color-warning-bg)', fg: 'var(--color-warning)' },
  RESOLVED: { bg: 'var(--color-info-bg)', fg: 'var(--color-info)' },
  NOT_WORKING_DAY: { bg: 'var(--color-neutral-bg)', fg: 'var(--color-text-muted)' },
  EMPTY: { bg: 'transparent', fg: 'var(--color-text-subtle)' },
};

const LEGEND = [
  ['POSTED', 'Conversion posted (kg baled)'],
  ['MISSING', 'Missing – nothing posted by the cutoff'],
  ['LOW', 'Low – posted below the expected level'],
  ['RESOLVED', 'Posted late (resolved)'],
  ['NOT_WORKING_DAY', 'Off day – not checked'],
];

/** YYYY-MM-DD list from..to inclusive (UTC arithmetic, no timezone drift). */
function dayList(from, to) {
  if (!from || !to) return [];
  const out = [];
  const end = Date.parse(`${to}T00:00:00Z`);
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= end && out.length < 62; t += 86400_000) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
}

const dayLabel = (d) => {
  const dt = new Date(`${d}T00:00:00Z`);
  return { day: dt.getUTCDate(), wd: dt.toLocaleDateString('en-IN', { weekday: 'short', timeZone: 'UTC' }) };
};

function ruleValue(r) {
  if (r.value === null || r.value === undefined || r.value === '') return <span className="text-warning">Not confirmed</span>;
  if (r.unit === 'hour') return `${String(r.value).padStart(2, '0')}:00`;
  if (r.unit === '%') return `${formatNumber(r.value)}%`;
  if (r.unit === 'weekday') return String(r.value);
  return `${formatNumber(r.value)} ${r.unit || ''}`.trim();
}

function cellTitle(wh, d, check, post) {
  const lines = [`${wh.code} · ${d}`];
  if (post) lines.push(`Posted: ${formatKg(post.baled)} in ${post.entries} entr${post.entries === 1 ? 'y' : 'ies'}`);
  if (check) {
    lines.push(`Check: ${check.status}`);
    if (check.expected_qty !== null && check.expected_qty !== undefined) lines.push(`Expected: ${formatKg(check.expected_qty)}`);
    if (check.open_bills) lines.push(`Open bills waiting: ${check.open_bills}`);
    if (check.alerted_at) lines.push(`Supervisor alerted: ${formatDateTime(check.alerted_at)}`);
    if (check.escalated_at) lines.push(`Escalated to plant manager: ${formatDateTime(check.escalated_at)}`);
    if (check.resolved_at) lines.push(`Posted late: ${formatDateTime(check.resolved_at)}`);
    if (check.note) lines.push(check.note);
  }
  return lines.join('\n');
}

function StatusCell({ wh, d, check, post }) {
  let kind = 'EMPTY';
  let text = '';
  if (check?.status === 'MISSING') { kind = 'MISSING'; text = 'Missing'; } else if (check?.status === 'LOW') { kind = 'LOW'; text = post ? formatNumber(post.baled) : 'Low'; } else if (check?.status === 'RESOLVED') { kind = 'RESOLVED'; text = post ? formatNumber(post.baled) : 'Late'; } else if (check?.status === 'NOT_WORKING_DAY') { kind = post ? 'POSTED' : 'NOT_WORKING_DAY'; text = post ? formatNumber(post.baled) : 'Off'; } else if (post) { kind = 'POSTED'; text = formatNumber(post.baled); } else if (check?.status === 'OK') { kind = 'EMPTY'; text = '·'; }
  const c = CELL[kind];
  return (
    <td title={cellTitle(wh, d, check, post)}
      style={{ background: c.bg, color: c.fg, textAlign: 'center', padding: '6px 4px', fontSize: 'var(--text-xs)', fontWeight: kind === 'MISSING' ? 600 : 500, border: '1px solid var(--color-border)', whiteSpace: 'nowrap', minWidth: 56 }}>
      {text}
      {check?.status === 'RESOLVED' && <div style={{ fontSize: 10 }}>posted late</div>}
      {check?.escalated_at && <div style={{ fontSize: 10, color: 'var(--color-danger)' }}>▲ escalated</div>}
    </td>
  );
}

function MonitorGrid({ data }) {
  const days = useMemo(() => dayList(data.from, data.to), [data.from, data.to]);
  const checkMap = useMemo(() => new Map((data.checks || []).map((c) => [`${c.warehouse_id}|${String(c.check_date).slice(0, 10)}`, c])), [data.checks]);
  const postMap = useMemo(() => new Map((data.posted || []).map((p) => [`${p.warehouse_id}|${String(p.d).slice(0, 10)}`, p])), [data.posted]);
  const today = todayIST();
  const th = { padding: '6px 4px', fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', fontWeight: 600, borderBottom: '1px solid var(--color-border)', whiteSpace: 'nowrap' };

  if (!data.warehouses?.length) return <p className="text-muted" style={{ padding: 'var(--space-8)', textAlign: 'center' }}>No active warehouses.</p>;
  return (
    <div style={{ overflowX: 'auto' }}>
      <table style={{ borderCollapse: 'collapse', width: '100%' }}>
        <thead>
          <tr>
            <th style={{ ...th, textAlign: 'left', padding: '6px var(--space-4)', position: 'sticky', left: 0, background: 'var(--color-surface)', minWidth: 220 }}>Warehouse</th>
            {days.map((d) => {
              const { day, wd } = dayLabel(d);
              return (
                <th key={d} style={{ ...th, textAlign: 'center', color: d === today ? 'var(--color-primary)' : th.color }}>
                  <div>{wd}</div><div>{day}</div>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {data.warehouses.map((w) => (
            <tr key={w.id}>
              <td style={{ padding: '6px var(--space-4)', borderBottom: '1px solid var(--color-border)', position: 'sticky', left: 0, background: 'var(--color-surface)', verticalAlign: 'top' }}>
                <div className="row" style={{ gap: 'var(--space-2)' }}>
                  <strong className="mono">{w.code}</strong>
                  {w.payment_mode === 'MANUAL' && <Badge tone="warning">Manual mode</Badge>}
                </div>
                <div className="text-xs text-muted">{w.name}</div>
                <div className="text-xs text-muted">
                  Supervisor: {w.supervisor_name || <span className="text-warning">not set</span>}
                  {' · '}Plant mgr: {w.plant_manager_name || <span className="text-warning">not set</span>}
                </div>
              </td>
              {days.map((d) => (
                <StatusCell key={d} wh={w} d={d} check={checkMap.get(`${w.id}|${d}`)} post={postMap.get(`${w.id}|${d}`)} />
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Legend() {
  return (
    <div className="row" style={{ padding: 'var(--space-3) var(--space-4)', borderTop: '1px solid var(--color-border)', gap: 'var(--space-4)' }}>
      {LEGEND.map(([k, label]) => (
        <span key={k} className="row text-xs" style={{ gap: 'var(--space-2)' }}>
          <span style={{ width: 14, height: 14, borderRadius: 'var(--radius-sm)', background: CELL[k].bg, border: `1px solid ${CELL[k].fg}`, display: 'inline-block' }} />
          {label}
        </span>
      ))}
      <span className="text-xs" style={{ color: 'var(--color-danger)' }}>▲ escalated to plant manager</span>
      <span className="text-xs text-muted">Numbers are kg baled that day. Hover a cell for details.</span>
    </div>
  );
}

export default function ConversionMonitorPage() {
  const toast = useToast();
  const { readOnly } = useAuth();
  const lookups = useLookups();
  const [filters, setFilters] = useState({ from: '', to: '', warehouseId: '' });
  const [runDate, setRunDate] = useState(todayIST());
  const [busy, setBusy] = useState('');

  const qs = new URLSearchParams(Object.entries(filters).filter(([, v]) => v)).toString();
  const { data, loading, error, reload } = useApi(`/conversion-checks${qs ? `?${qs}` : ''}`);
  const setFilter = (k, v) => setFilters((f) => ({ ...f, [k]: v }));

  const missingCount = (data?.checks || []).filter((c) => c.status === 'MISSING').length;
  const lowCount = (data?.checks || []).filter((c) => c.status === 'LOW').length;

  const act = (kind, call) => async () => {
    setBusy(kind);
    try {
      const res = await call();
      const d = res.data.data || {};
      toast.success(res.data.message || d.summary || 'Done');
      if (d.note) toast.info(d.note);
      reload();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="page">
      <PageHeader module="Inventory" title="Conversion Monitor"
        description="Each warehouse must post its baling conversion every day by the cutoff. Missing days are flagged, alerted and escalated."
        actions={!readOnly && (
          <>
            <Input aria-label="Check date" type="date" max={todayIST()} value={runDate} onChange={(e) => setRunDate(e.target.value)} />
            <Button variant="outline" icon={BellRing} loading={busy === 'escalate'} disabled={!!busy}
              onClick={act('escalate', () => api.post('/conversion-checks/escalate'))}>Escalate overdue</Button>
            <Button icon={Play} loading={busy === 'run'} disabled={!!busy}
              onClick={act('run', () => api.post('/conversion-checks/run', runDate ? { date: runDate } : {}))}>Run check</Button>
          </>
        )} />

      <Alert tone="info">
        If a warehouse posts no conversion by the cutoff, its open bills show <b>Conversion pending</b> and their waiting clock
        <b> pauses for that day</b> – the delay is not counted against the vendor. The warehouse supervisor is alerted at once; if still
        nothing is posted after the escalation time, the plant manager is alerted. A conversion posted later marks the day as resolved.
      </Alert>

      <Card>
        <h3 className="section-heading" style={{ marginTop: 0 }}>Rules in use</h3>
        <p className="text-xs text-muted">Set in Settings › Business Rules.</p>
        <Table rows={data?.rules || []} rowKey="key" loading={loading && !data} columns={[
          { key: 'label', label: 'Rule' },
          { key: 'value', label: 'Value', render: (r) => <strong>{ruleValue(r)}</strong> },
          { key: 'key', label: 'Key', render: (r) => <span className="mono text-xs text-muted">{r.key}</span> },
        ]} />
      </Card>

      <Card flush>
        <div className="list-toolbar">
          <label className="list-toolbar__date">
            <span>From</span>
            <input type="date" className="field__input" value={filters.from} max={filters.to || todayIST()} onChange={(e) => setFilter('from', e.target.value)} />
          </label>
          <label className="list-toolbar__date">
            <span>To</span>
            <input type="date" className="field__input" value={filters.to} min={filters.from || undefined} max={todayIST()} onChange={(e) => setFilter('to', e.target.value)} />
          </label>
          <Select aria-label="Warehouse" placeholder="All warehouses" options={lookups.warehouseOptions} value={filters.warehouseId}
            onChange={(e) => setFilter('warehouseId', e.target.value)} className="list-toolbar__filter" />
          <div className="row" style={{ marginLeft: 'auto' }}>
            {data && <span className="text-sm text-muted">{data.from} → {data.to}</span>}
            {missingCount > 0 && <Badge tone="danger" dot>{missingCount} missing</Badge>}
            {lowCount > 0 && <Badge tone="warning" dot>{lowCount} low</Badge>}
            <Button variant="ghost" size="sm" icon={RefreshCw} onClick={reload}>Refresh</Button>
          </div>
        </div>
        {error && <div style={{ padding: 'var(--space-4)' }}><Alert tone="danger">{error}</Alert></div>}
        {loading && !data ? <p className="text-muted" style={{ padding: 'var(--space-8)', textAlign: 'center' }}>Loading…</p> : data && <MonitorGrid data={data} />}
        <Legend />
      </Card>
    </div>
  );
}
