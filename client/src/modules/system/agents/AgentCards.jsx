import { useState } from 'react';
import { Alert, Card, Spinner } from '../../../ui-kit';
import api, { getErrorMessage } from '../../../services/api';
import StatusBadge from '../../bale-payments/shared/StatusBadge';
import { formatDateTime } from '../../bale-payments/shared/format';
import ConfirmDialog from '../../bale-payments/shared/ConfirmDialog';
import './agents.css';

/** The six agents as cards: last run, run counts, open alerts and (Admin) an enable switch. */
export default function AgentCards({ agents, loading, error, canEdit, onChanged }) {
  const [pending, setPending] = useState(null); // agent being disabled (needs confirmation)
  const [busyId, setBusyId] = useState(null);
  const [actionError, setActionError] = useState(null);

  const save = async (agent, isEnabled) => {
    setBusyId(agent.id);
    setActionError(null);
    try {
      await api.patch(`/agents/${agent.id}`, { is_enabled: isEnabled });
      await onChanged?.(`${agent.name} ${isEnabled ? 'enabled' : 'disabled'}.`);
    } catch (err) {
      setActionError(getErrorMessage(err));
      throw err;
    } finally {
      setBusyId(null);
    }
  };

  const toggle = (agent) => {
    if (agent.is_enabled) setPending(agent); // disabling stops automated work – confirm first
    else save(agent, true).catch(() => {});
  };

  if (loading && !agents.length) {
    return <Card><div style={{ display: 'flex', justifyContent: 'center', padding: 24 }}><Spinner /></div></Card>;
  }
  if (error) return <Alert tone="danger" title="Could not load agents">{error}</Alert>;

  return (
    <>
      {actionError && <Alert tone="danger" onClose={() => setActionError(null)}>{actionError}</Alert>}
      <div className="ag-grid">
        {agents.map((a) => (
          <article key={a.id} className={`ag-card ${a.is_enabled ? '' : 'ag-card--disabled'}`}>
            <div className="ag-card__top">
              <div style={{ minWidth: 0 }}>
                <h3 className="ag-card__name">{a.name}</h3>
                <p className="ag-card__desc">{a.description}</p>
              </div>
              {canEdit ? (
                <label className="ag-switch" title={a.is_enabled ? 'Disable agent' : 'Enable agent'}>
                  <input type="checkbox" checked={a.is_enabled} disabled={busyId === a.id}
                    onChange={() => toggle(a)} aria-label={`${a.is_enabled ? 'Disable' : 'Enable'} ${a.name}`} />
                  <span className="ag-switch__track" />
                </label>
              ) : (
                <StatusBadge status={a.is_enabled ? 'SUCCESS' : 'REVERSED'} label={a.is_enabled ? 'Enabled' : 'Disabled'} />
              )}
            </div>
            <div className="ag-card__last">
              <span>Last run:</span>
              {a.last_run_at ? (
                <>
                  <StatusBadge status={a.last_run_status} />
                  <span>{formatDateTime(a.last_run_at)}</span>
                </>
              ) : <span>never</span>}
            </div>
            <dl className="ag-card__stats">
              <div><dt>Runs</dt><dd>{a.runs_count}</dd></div>
              <div><dt>Success</dt><dd>{a.success_count}</dd></div>
              <div><dt>Failed</dt><dd className={a.failed_count ? 'ag-bad' : ''}>{a.failed_count}</dd></div>
              <div><dt>Open alerts</dt><dd className={a.open_alerts ? 'ag-warn' : ''}>{a.open_alerts}</dd></div>
            </dl>
          </article>
        ))}
      </div>
      <ConfirmDialog
        open={!!pending}
        title="Disable agent"
        tone="danger"
        confirmLabel="Disable"
        message={pending ? `${pending.name} will stop recording new runs until it is enabled again. Existing history is kept.` : ''}
        onConfirm={() => save(pending, false)}
        onClose={() => setPending(null)}
      />
    </>
  );
}
