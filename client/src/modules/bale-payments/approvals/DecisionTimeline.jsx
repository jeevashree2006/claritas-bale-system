import StatusBadge from '../shared/StatusBadge';
import { formatDateTime, formatINR } from '../shared/format';

/** Decision history (approver, time, reason, amount) – newest first. */
export default function DecisionTimeline({ history = [] }) {
  if (!history.length) return <p className="text-muted">No decisions yet.</p>;
  return (
    <ol className="apr-timeline">
      {history.map((h) => (
        <li key={h.id}>
          <div className="apr-timeline__head">
            <StatusBadge status={h.decision} />
            <strong>{h.decided_by_name}</strong>
            {Number(h.amount) > 0 && <span>{formatINR(h.amount)}</span>}
            <span className="apr-timeline__meta">{formatDateTime(h.decided_at)} · {h.approval_ref}</span>
          </div>
          {h.reason && <p>{h.reason}</p>}
        </li>
      ))}
    </ol>
  );
}
