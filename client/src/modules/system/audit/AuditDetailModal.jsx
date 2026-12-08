import { useEffect, useState } from 'react';
import { Alert, Button, Modal, Spinner } from '../../../ui-kit';
import api, { getErrorMessage } from '../../../services/api';
import { formatDateTime, humanize } from '../../bale-payments/shared/format';
import ActorBadge from './ActorBadge';
import './auditLogs.css';

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const pretty = (v) => (typeof v === 'string' ? v : JSON.stringify(v, null, 2));
const cell = (v) => (v === undefined ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v));

function ValuePane({ title, value }) {
  return (
    <div className="al-diff__pane">
      <h3 className="al-diff__title">{title}</h3>
      {value === null || value === undefined
        ? <pre className="al-json al-json--empty">No value recorded</pre>
        : <pre className="al-json">{pretty(value)}</pre>}
    </div>
  );
}

/** Read-only view of one audit entry: who, what, when, and before/after side by side. */
export default function AuditDetailModal({ id, onClose }) {
  const [state, setState] = useState({ loading: true, error: null, entry: null });

  useEffect(() => {
    if (!id) return undefined;
    let alive = true;
    setState({ loading: true, error: null, entry: null });
    api.get(`/audit-logs/${id}`)
      .then((res) => alive && setState({ loading: false, error: null, entry: res.data.data }))
      .catch((err) => alive && setState({ loading: false, error: getErrorMessage(err), entry: null }));
    return () => { alive = false; };
  }, [id]);

  const e = state.entry;
  const prev = e?.previous_parsed ?? null;
  const next = e?.new_parsed ?? null;
  const changedKeys = isObject(prev) && isObject(next)
    ? [...new Set([...Object.keys(prev), ...Object.keys(next)])].filter((k) => JSON.stringify(prev[k]) !== JSON.stringify(next[k]))
    : null;

  return (
    <Modal
      open={!!id}
      size="lg"
      title={e ? `Audit entry #${e.id}` : 'Audit entry'}
      onClose={onClose}
      footer={<Button variant="outline" onClick={onClose}>Close</Button>}
    >
      {state.loading && <div className="table__state"><Spinner /></div>}
      {state.error && <Alert tone="danger" title="Could not load this entry">{state.error}</Alert>}
      {e && (
        <div className="al-detail">
          <dl className="al-detail__facts">
            <div><dt>Time</dt><dd>{formatDateTime(e.created_at)}</dd></div>
            <div><dt>Actor</dt><dd>{e.actor_name} <ActorBadge type={e.actor_type} /></dd></div>
            <div><dt>Action</dt><dd><span className="al-action">{e.action}</span></dd></div>
            <div><dt>Module</dt><dd>{e.module_label}</dd></div>
            <div><dt>Record</dt><dd>{e.entity_type ? humanize(e.entity_type) : '—'}{e.entity_id ? ` #${e.entity_id}` : ''}</dd></div>
            {e.actor_id != null && <div><dt>Actor id</dt><dd>{e.actor_id}</dd></div>}
          </dl>

          {changedKeys && changedKeys.length > 0 && (
            <table className="al-changes">
              <thead><tr><th>Field</th><th>Before</th><th>After</th></tr></thead>
              <tbody>
                {changedKeys.map((k) => (
                  <tr key={k}>
                    <td><code>{k}</code></td>
                    <td className="al-changes__old">{cell(prev[k])}</td>
                    <td className="al-changes__new">{cell(next[k])}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          <div className="al-diff">
            <ValuePane title="Before" value={prev} />
            <ValuePane title="After" value={next} />
          </div>
          <p className="text-muted" style={{ margin: 0, fontSize: 'var(--text-xs)' }}>
            Audit entries are append-only and cannot be edited or deleted.
          </p>
        </div>
      )}
    </Modal>
  );
}
