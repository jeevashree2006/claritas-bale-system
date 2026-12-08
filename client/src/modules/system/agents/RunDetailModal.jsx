import { useEffect, useState } from 'react';
import { CircleCheck } from 'lucide-react';
import { Alert, Button, Modal, Spinner } from '../../../ui-kit';
import api, { getErrorMessage } from '../../../services/api';
import StatusBadge from '../../bale-payments/shared/StatusBadge';
import { formatDateTime, formatNumber } from '../../bale-payments/shared/format';
import { formatDuration } from './agentFormat';
import './agents.css';

const MAX_NOTE = 255;

/**
 * Run details + MD review. canReview: MD sees the review form; Admin sees the review status only.
 * A run can be re-reviewed – the newest note replaces the old one (the audit log keeps the history).
 */
export default function RunDetailModal({ runId, canReview, onClose, onReviewed }) {
  const [run, setRun] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState('');
  const [formError, setFormError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!runId) return undefined;
    let cancelled = false;
    setRun(null); setError(null); setEditing(false); setNote(''); setFormError(null); setSaved(false);
    setLoading(true);
    api.get(`/agents/runs/${runId}`)
      .then((res) => { if (!cancelled) setRun(res.data.data); })
      .catch((err) => { if (!cancelled) setError(getErrorMessage(err)); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [runId]);

  const submit = async (e) => {
    e?.preventDefault();
    const text = note.trim();
    if (!text) return setFormError('A review note is required.');
    if (text.length > MAX_NOTE) return setFormError(`Keep the note to ${MAX_NOTE} characters or fewer.`);
    setSaving(true);
    setFormError(null);
    try {
      const res = await api.post(`/agents/runs/${runId}/review`, { review_note: text });
      setRun(res.data.data);
      setEditing(false);
      setSaved(true);
      onReviewed?.();
    } catch (err) {
      setFormError(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const running = run?.status === 'RUNNING';
  const showForm = canReview && run && !running && (editing || !run.reviewed_at);

  return (
    <Modal
      open={!!runId}
      size="lg"
      title={run ? `${run.agent_name} · run #${run.id}` : 'Agent run'}
      onClose={saving ? undefined : onClose}
      footer={showForm ? (
        <>
          <Button variant="outline" onClick={editing ? () => { setEditing(false); setFormError(null); } : onClose} disabled={saving}>Cancel</Button>
          <Button onClick={submit} loading={saving}>{run?.reviewed_at ? 'Update review' : 'Record review'}</Button>
        </>
      ) : <Button variant="outline" onClick={onClose}>Close</Button>}
    >
      {loading && <div style={{ display: 'flex', justifyContent: 'center', padding: 24 }}><Spinner /></div>}
      {error && <Alert tone="danger" title="Could not load this run">{error}</Alert>}
      {run && (
        <div className="ag-detail">
          <dl className="ag-detail__meta">
            <div><dt>Status</dt><dd><StatusBadge status={run.status} /></dd></div>
            <div><dt>Started</dt><dd>{formatDateTime(run.started_at)}</dd></div>
            <div><dt>Finished</dt><dd>{formatDateTime(run.finished_at)}</dd></div>
            <div><dt>Duration</dt><dd>{formatDuration(run.duration_sec, running)}</dd></div>
            <div><dt>Tasks completed</dt><dd>{formatNumber(run.tasks_completed)}</dd></div>
            <div><dt>Alerts generated</dt><dd>{formatNumber(run.alerts_generated)}</dd></div>
          </dl>

          <section className="ag-detail__block">
            <h3>Summary</h3>
            <p className="ag-detail__text">{run.summary || 'No summary recorded.'}</p>
          </section>

          {run.error_message && (
            <section className="ag-detail__block">
              <h3>Error</h3>
              <p className="ag-detail__text ag-detail__text--error">{run.error_message}</p>
            </section>
          )}

          <section className="ag-detail__block">
            <h3>Alerts raised in this run ({run.alerts.length})</h3>
            {run.alerts.length ? (
              <ul className="ag-detail__alerts">
                {run.alerts.map((al) => (
                  <li key={al.id}>
                    <StatusBadge status={al.level} />
                    <span style={{ flex: 1 }}>
                      {al.message}
                      <span className="mo-sub">
                        {al.warehouse_code ? `${al.warehouse_code} · ` : ''}{formatDateTime(al.created_at)}
                        {al.acknowledged_at ? ` · acknowledged by ${al.acknowledged_by_name || '—'}` : ' · not acknowledged'}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            ) : <p className="text-muted" style={{ margin: 0, fontSize: 'var(--text-sm)' }}>No alerts were raised.</p>}
          </section>

          <section className="ag-detail__block">
            <h3>MD review</h3>
            {saved && <Alert tone="success">Review recorded.</Alert>}
            {running && <Alert tone="info">This run is still in progress. It can be reviewed once it has finished.</Alert>}
            {run.reviewed_at && !editing && (
              <div className="ag-review">
                <span className="ag-reviewed"><CircleCheck size={16} /> Reviewed by {run.reviewer_name || '—'} on {formatDateTime(run.reviewed_at)}</span>
                <p className="ag-detail__text">{run.review_note}</p>
                {canReview && (
                  <div><Button size="sm" variant="outline" onClick={() => { setNote(run.review_note || ''); setEditing(true); setSaved(false); }}>Edit review</Button></div>
                )}
              </div>
            )}
            {!run.reviewed_at && !running && !canReview && <p className="text-muted" style={{ margin: 0, fontSize: 'var(--text-sm)' }}>Not reviewed by the MD yet.</p>}
            {showForm && (
              <form className="ag-review" onSubmit={submit}>
                {formError && <Alert tone="danger">{formError}</Alert>}
                <label className="field__label" htmlFor="ag-review-note">Review note *</label>
                <textarea id="ag-review-note" className="field__input mo-dialog__textarea" rows={3} maxLength={MAX_NOTE}
                  value={note} onChange={(e) => setNote(e.target.value)} placeholder="What you checked and any follow-up needed" />
                <span className="ag-review__count">{note.length}/{MAX_NOTE}</span>
              </form>
            )}
          </section>
        </div>
      )}
    </Modal>
  );
}
