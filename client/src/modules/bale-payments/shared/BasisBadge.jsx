import { Badge } from '../../../ui-kit';
import { humanize } from './format';
import { PAYMENT_BASES } from './labels';

/** Payment basis (FIFO / Exception / Small lot / Purchase-based) as a badge with its meaning as tooltip. */
export default function BasisBadge({ basis }) {
  if (!basis) return null;
  const b = PAYMENT_BASES[basis];
  return <span title={b?.hint}><Badge tone={b?.tone || 'neutral'}>{b?.label || humanize(basis)}</Badge></span>;
}

/** Table cell: basis badge + the plain-language reason (clamped to two lines, full text on hover). */
export function BasisCell({ row }) {
  return (
    <span className="mo-basis">
      <BasisBadge basis={row.basis} />
      {row.reason && <span className="mo-basis__reason" title={row.reason}>{row.reason}</span>}
    </span>
  );
}
