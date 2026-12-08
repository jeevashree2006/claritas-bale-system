import { CircleCheck, CirclePause, CircleX, Percent } from 'lucide-react';
import { Button } from '../../../ui-kit';

/**
 * Approve full / partial / hold / reject buttons. `blockedReason` disables the approve buttons
 * (e.g. bill has an open exception); hold and reject stay available.
 */
export default function DecisionButtons({ onDecide, blockedReason, size = 'sm', compact = false }) {
  const stop = (fn) => (e) => { e.stopPropagation(); fn(); };
  return (
    <div className="mo-actions apr-actions" onClick={(e) => e.stopPropagation()}>
      <Button size={size} icon={CircleCheck} disabled={!!blockedReason} title={blockedReason || 'Approve the full amount'}
        onClick={stop(() => onDecide('APPROVE_FULL'))}>{compact ? 'Full' : 'Approve full'}</Button>
      <Button size={size} variant="outline" icon={Percent} disabled={!!blockedReason} title={blockedReason || 'Approve part of the amount'}
        onClick={stop(() => onDecide('APPROVE_PARTIAL'))}>{compact ? 'Partial' : 'Approve partial'}</Button>
      <Button size={size} variant="outline" icon={CirclePause} title="Put on hold with a reason"
        onClick={stop(() => onDecide('HOLD'))}>Hold</Button>
      <Button size={size} variant="ghost" icon={CircleX} className="apr-reject" title="Reject (final)"
        onClick={stop(() => onDecide('REJECT'))}>Reject</Button>
    </div>
  );
}
