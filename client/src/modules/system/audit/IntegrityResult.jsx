import { Alert } from '../../../ui-kit';
import { formatNumber } from '../../bale-payments/shared/format';
import './auditLogs.css';

/**
 * Result of GET /audit-logs/verify (hash chain check).
 * Green when intact, red with the broken entries otherwise. Legacy rows (written before hashing) are not checked.
 * onOpen(id) opens the entry in the detail modal.
 */
export default function IntegrityResult({ result, message, error, onClose, onOpen }) {
  if (error) {
    return <Alert tone="danger" title="Integrity check failed to run" onClose={onClose}>{error}</Alert>;
  }
  const { ok, total, checked, legacy, broken = [], verifiedAt } = result || {};
  const when = verifiedAt ? new Date(verifiedAt).toLocaleString('en-IN') : '';
  const counts = `${formatNumber(checked)} of ${formatNumber(total)} entries checked`
    + (legacy ? ` · ${formatNumber(legacy)} legacy ${legacy === 1 ? 'entry' : 'entries'} written before hashing (not checked)` : '')
    + (when ? ` · ${when}` : '');

  if (ok) {
    return (
      <Alert tone="success" title="Audit log intact" onClose={onClose}>
        {message ? `${message}. ` : ''}No entry has been changed or removed since it was written.
        <span className="al-integrity__meta">{counts}</span>
      </Alert>
    );
  }

  return (
    <Alert tone="danger" title={`Audit log broken – ${formatNumber(broken.length)} ${broken.length === 1 ? 'entry fails' : 'entries fail'} the check`} onClose={onClose}>
      These entries were changed, removed or re-ordered after they were written.
      <span className="al-integrity__meta">{counts}</span>
      {broken.length > 0 && (
        <ul className="al-integrity__list">
          {broken.map((b) => (
            <li key={`${b.id}-${b.problem}`}>
              <button type="button" className="al-integrity__link" onClick={() => onOpen?.(b.id)}>Entry #{b.id}</button>
              <span>{b.problem}</span>
            </li>
          ))}
        </ul>
      )}
    </Alert>
  );
}
