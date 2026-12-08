import ConfirmDialog from '../shared/ConfirmDialog';
import { formatINR } from '../shared/format';

/**
 * One dialog for the four decisions. Rules mirror the server:
 *  APPROVE_FULL – reason optional; APPROVE_PARTIAL – 0 < amount < full amount + reason;
 *  HOLD / REJECT – reason required. REJECT is final.
 * target: { ref, amount, label } ; onSubmit({ decision, reason, amount })
 */
const CONFIG = {
  APPROVE_FULL: { title: 'Approve full amount', confirm: 'Approve full', tone: 'primary', requireReason: false },
  APPROVE_PARTIAL: { title: 'Approve partial amount', confirm: 'Approve partial', tone: 'primary', requireReason: true },
  HOLD: { title: 'Put on hold', confirm: 'Hold', tone: 'primary', requireReason: true },
  REJECT: { title: 'Reject', confirm: 'Reject', tone: 'danger', requireReason: true },
};

export default function DecisionDialog({ decision, target, onSubmit, onClose }) {
  const cfg = CONFIG[decision] || CONFIG.APPROVE_FULL;
  const full = Number(target?.amount) || 0;
  const what = target ? `${target.label || ''} ${target.ref}`.trim() : '';
  const messages = {
    APPROVE_FULL: `Approve ${formatINR(full)} for ${what}.`,
    APPROVE_PARTIAL: `Approve less than the full ${formatINR(full)} for ${what}. A reason is required.`,
    HOLD: `${what} stays on hold until someone decides it again. A reason is required.`,
    REJECT: `Rejecting ${what} is final and cannot be undone. A reason is required.`,
  };

  return (
    <ConfirmDialog
      open={!!decision && !!target}
      title={cfg.title}
      message={messages[decision]}
      confirmLabel={cfg.confirm}
      tone={cfg.tone}
      requireReason={cfg.requireReason}
      showReason
      reasonLabel={cfg.requireReason ? 'Reason' : 'Note (optional)'}
      showAmount={decision === 'APPROVE_PARTIAL'}
      amountLabel="Approved amount (₹)"
      maxAmount={full > 0 ? full : undefined}
      onClose={onClose}
      onConfirm={async ({ reason, amount }) => {
        if (decision === 'APPROVE_PARTIAL' && full > 0 && amount >= full) {
          throw new Error(`A partial amount must be less than ${formatINR(full)}. Use “Approve full” instead.`);
        }
        await onSubmit({ decision, reason, amount: decision === 'APPROVE_PARTIAL' ? amount : undefined });
      }}
    />
  );
}
