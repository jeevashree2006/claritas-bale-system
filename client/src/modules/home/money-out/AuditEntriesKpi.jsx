import { ScrollText } from 'lucide-react';
import { KpiCard } from '../../../ui-kit';
import { formatNumber } from '../../bale-payments/shared/format';
import useMoneyOutSummary from './useMoneyOutSummary';

/** "Audit entries" KPI with the real audit_logs count (MD dashboard). */
export default function AuditEntriesKpi() {
  const { data, loading, error } = useMoneyOutSummary();
  return (
    <KpiCard
      label="Audit entries"
      value={error ? '—' : formatNumber(data?.auditEntries)}
      icon={ScrollText}
      tone="info"
      loading={loading}
      hint={error ? 'Count unavailable' : 'See Audit Logs'}
    />
  );
}
