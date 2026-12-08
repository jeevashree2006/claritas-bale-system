import { useEffect, useState } from 'react';
import { Alert, Button, Input, Modal } from '../../../ui-kit';
import './shared.css';

/**
 * Confirmation dialog for financial actions, with optional reason / amount / reference fields.
 *   <ConfirmDialog open title="Hold payment" confirmLabel="Hold" tone="danger"
 *     requireReason showAmount={false} maxAmount={1200}
 *     onConfirm={async ({ reason, amount, reference }) => {...}} onClose={...} />
 * onConfirm may throw; its message is shown inside the dialog and the dialog stays open.
 */
export default function ConfirmDialog({
  open, title, message, confirmLabel = 'Confirm', tone = 'primary', onConfirm, onClose,
  requireReason = false, showReason = requireReason, reasonLabel = 'Reason',
  showAmount = false, amountLabel = 'Amount (₹)', maxAmount, defaultAmount,
  showReference = false, referenceLabel = 'Reference', requireReference = false,
}) {
  const [reason, setReason] = useState('');
  const [amount, setAmount] = useState('');
  const [reference, setReference] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) { setReason(''); setReference(''); setAmount(defaultAmount ?? ''); setError(null); setBusy(false); }
  }, [open, defaultAmount]);

  const submit = async (e) => {
    e?.preventDefault();
    if (requireReason && !reason.trim()) return setError(`${reasonLabel} is required.`);
    if (requireReference && !reference.trim()) return setError(`${referenceLabel} is required.`);
    let amt;
    if (showAmount) {
      amt = Number(amount);
      if (!Number.isFinite(amt) || amt <= 0) return setError('Enter an amount greater than 0.');
      if (maxAmount != null && amt > Number(maxAmount)) return setError(`Amount cannot exceed ₹${maxAmount}.`);
    }
    setBusy(true);
    setError(null);
    try {
      await onConfirm({ reason: reason.trim(), amount: amt, reference: reference.trim() });
      onClose();
    } catch (err) {
      setError(err?.response?.data?.message || err?.message || 'Action failed');
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      title={title}
      onClose={busy ? undefined : onClose}
      footer={(
        <>
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button variant={tone === 'danger' ? 'danger' : 'primary'} onClick={submit} loading={busy}>{confirmLabel}</Button>
        </>
      )}
    >
      <form className="mo-dialog" onSubmit={submit}>
        {message && <p className="mo-dialog__message">{message}</p>}
        {error && <Alert tone="danger">{error}</Alert>}
        {showAmount && (
          <Input label={amountLabel} type="number" min="0" step="0.01" value={amount}
            onChange={(e) => setAmount(e.target.value)} hint={maxAmount != null ? `Maximum ₹${maxAmount}` : undefined} />
        )}
        {showReference && (
          <Input label={referenceLabel} value={reference} onChange={(e) => setReference(e.target.value)} />
        )}
        {showReason && (
          <div className="field">
            <label className="field__label" htmlFor="mo-reason">{reasonLabel}{requireReason ? ' *' : ''}</label>
            <textarea id="mo-reason" className="field__input mo-dialog__textarea" rows={3} value={reason}
              onChange={(e) => setReason(e.target.value)} maxLength={1000} />
          </div>
        )}
      </form>
    </Modal>
  );
}
