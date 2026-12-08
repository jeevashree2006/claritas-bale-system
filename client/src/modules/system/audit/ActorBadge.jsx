import { Badge } from '../../../ui-kit';

const TONES = { USER: 'primary', AGENT: 'secondary', SYSTEM: 'neutral' };
const LABELS = { USER: 'User', AGENT: 'Agent', SYSTEM: 'System' };

/** USER / AGENT / SYSTEM chip used in the audit table and detail view. */
export default function ActorBadge({ type }) {
  if (!type) return null;
  return <Badge tone={TONES[type] || 'neutral'}>{LABELS[type] || type}</Badge>;
}
