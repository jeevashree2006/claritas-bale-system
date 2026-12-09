import { Alert, Badge, Button, Card } from '../../../ui-kit';
import StatusBadge from '../shared/StatusBadge';
import { exceptionTypeLabel } from '../shared/labels';

/** Summary of the last "Detect exceptions" run, incl. rules that are not configured. */
export default function DetectResult({ result, onClose }) {
  if (!result) return null;
  return (
    <Card title="Exception check finished"
      subtitle={`${result.created} new · ${result.alreadyRaised} already raised earlier (not duplicated)`}
      actions={<Button variant="ghost" size="sm" onClick={onClose}>Dismiss</Button>}>
      <div className="apr-detect">
        <div className="apr-detect__grid">
          {result.byType.map((t) => (
            <div key={t.type} className={`apr-detect__item ${t.skipped ? 'apr-detect__item--skipped' : ''}`}>
              <span className="text-muted">{exceptionTypeLabel(t.type)}</span>
              {t.skipped ? <Badge tone="neutral">Not configured</Badge> : <strong>{t.created} new</strong>}
              {!t.skipped && <span className="mo-sub">{t.found} found · <StatusBadge status={t.severity} /></span>}
            </div>
          ))}
        </div>
        {result.skippedRules.length > 0 && (
          <Alert tone="warning" title="Some checks were skipped">
            {result.skippedRules.map((s) => s.message).join('. ')}. Set the value in Settings › Business rules to enable the check.
          </Alert>
        )}
      </div>
    </Card>
  );
}
