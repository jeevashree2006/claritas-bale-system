import { Badge } from '../../../ui-kit';
import { humanize } from './format';

/** One colour per status across every Money Out screen. */
const TONES = {
  // payments
  PENDING_APPROVAL: 'warning', APPROVED: 'info', ON_HOLD: 'warning', REJECTED: 'danger', RELEASED: 'primary', PAID: 'success',
  // fifo runs / agent runs
  RUNNING: 'info', COMPLETED: 'success', REVERSED: 'neutral', FAILED: 'danger', SUCCESS: 'success', WARNING: 'warning',
  // exceptions
  OPEN: 'warning', APPROVED_FULL: 'success', APPROVED_PARTIAL: 'info',
  // severity / alert level
  LOW: 'neutral', MEDIUM: 'warning', HIGH: 'danger', INFO: 'info', CRITICAL: 'danger',
  // bills
  RECEIVED: 'neutral', PENDING: 'neutral', PARTLY_BALED: 'info', ELIGIBLE: 'success', CONVERSION_PENDING: 'neutral', EXCEPTION: 'danger',
  // netting proposals (BR-9)
  PROPOSED: 'warning', ACTIVE: 'info', APPLIED: 'success', DISMISSED: 'neutral',
  // decisions
  APPROVE_FULL: 'success', APPROVE_PARTIAL: 'info', HOLD: 'warning', REJECT: 'danger',
};

export default function StatusBadge({ status, label }) {
  if (!status) return <span className="text-muted">—</span>;
  return <Badge tone={TONES[status] || 'neutral'} dot>{label || humanize(status)}</Badge>;
}
