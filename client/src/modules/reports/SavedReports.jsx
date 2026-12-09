import { useEffect, useState } from 'react';
import { ArrowLeft, Eye, FileClock } from 'lucide-react';
import { Alert, Badge, Button, Card, EmptyState, Spinner, Table } from '../../ui-kit';
import api, { getErrorMessage } from '../../services/api';
import { formatDateTime } from '../bale-payments/shared/format';
import PendingBalesReport from './PendingBalesReport';
import WeeklySummaryReport from './WeeklySummaryReport';
import VendorYieldReport from './VendorYieldReport';
import './reports.css';

export const KIND_LABELS = {
  DAILY_PENDING_BALES: 'Pending bales (daily)',
  WEEKLY_SUMMARY: 'Weekly summary',
  MONTHLY_VENDOR_YIELD: 'Vendor yield (monthly)',
};
const VIEWS = {
  DAILY_PENDING_BALES: PendingBalesReport,
  WEEKLY_SUMMARY: WeeklySummaryReport,
  MONTHLY_VENDOR_YIELD: VendorYieldReport,
};

/** Saved (generated) reports: list, then open one and render it with the same view as the live tab. */
export default function SavedReports({ list }) {
  const [openId, setOpenId] = useState(null);
  const [report, setReport] = useState({ data: null, loading: false, error: null });

  useEffect(() => {
    if (!openId) return undefined;
    let cancelled = false;
    setReport({ data: null, loading: true, error: null });
    api.get(`/analytics/generated/${openId}`)
      .then((res) => { if (!cancelled) setReport({ data: res.data.data, loading: false, error: null }); })
      .catch((err) => { if (!cancelled) setReport({ data: null, loading: false, error: getErrorMessage(err) }); });
    return () => { cancelled = true; };
  }, [openId]);

  if (openId) {
    const saved = report.data;
    const View = saved ? VIEWS[saved.report_kind] : null;
    return (
      <>
        <div className="rp-saved-head">
          <Button variant="ghost" size="sm" icon={ArrowLeft} onClick={() => setOpenId(null)}>All saved reports</Button>
          {saved && (
            <span className="rp-meta">
              <Badge tone="secondary">{KIND_LABELS[saved.report_kind] || saved.report_kind}</Badge>{' '}
              {saved.period_key} · generated {formatDateTime(saved.generated_at)}
            </span>
          )}
        </div>
        {report.loading && <div style={{ display: 'flex', justifyContent: 'center', padding: 24 }}><Spinner /></div>}
        {report.error && <Alert tone="danger" title="Could not load this report">{report.error}</Alert>}
        {saved && (View
          ? <View data={saved.payload} loading={false} />
          : <Alert tone="info" title="No viewer for this report type">{saved.report_kind}</Alert>)}
      </>
    );
  }

  return list.error ? (
    <Alert tone="danger" title="Could not load saved reports" action={<Button size="sm" variant="outline" onClick={list.reload}>Retry</Button>}>
      {list.error}
    </Alert>
  ) : (
    <Card title="Saved reports" subtitle="Snapshots stored by the Reporting agent each day, week and month" className="rp-card" flush>
      <Table
        loading={list.loading}
        rows={list.data || []}
        onRowClick={(r) => setOpenId(r.id)}
        empty={<EmptyState icon={FileClock} title="No saved reports yet" description="Reports are saved by the daily cycle, or with “Generate now”." compact />}
        columns={[
          { key: 'report_kind', label: 'Report', render: (r) => <strong>{KIND_LABELS[r.report_kind] || r.report_kind}</strong> },
          { key: 'period_key', label: 'Period' },
          { key: 'generated_at', label: 'Generated', render: (r) => <span style={{ whiteSpace: 'nowrap' }}>{formatDateTime(r.generated_at)}</span> },
          { key: 'open', label: '', align: 'right', render: (r) => (
            <Button size="sm" variant="ghost" icon={Eye} aria-label={`View report ${r.id}`} onClick={(e) => { e.stopPropagation(); setOpenId(r.id); }} />
          ) },
        ]}
      />
    </Card>
  );
}
