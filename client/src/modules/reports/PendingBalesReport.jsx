import { Download, Hourglass, PackageOpen, TriangleAlert } from 'lucide-react';
import { Badge, Button, Card, EmptyState, KpiCard, Table } from '../../ui-kit';
import StatusBadge from '../bale-payments/shared/StatusBadge';
import exportCsv from '../bale-payments/shared/exportCsv';
import { formatDate, formatINR, formatKg, formatNumber } from '../bale-payments/shared/format';
import './reports.css';

const CSV_COLUMNS = [
  { key: 'billNo', label: 'Bill no' },
  { key: 'billDate', label: 'Bill date' },
  { key: 'warehouse_code', label: 'Warehouse' },
  { key: 'vendor_name', label: 'Vendor' },
  { key: 'grade_code', label: 'Grade' },
  { key: 'status', label: 'Status' },
  { key: 'acceptedKg', label: 'Accepted kg' },
  { key: 'baledKg', label: 'Baled kg' },
  { key: 'waitingKg', label: 'Waiting kg' },
  { key: 'waitDays', label: 'Wait days' },
  { key: 'pausedDays', label: 'Paused days' },
  { key: 'waitingValue', label: 'Waiting value (INR)' },
  { label: 'Over limit', value: (r) => (r.overLimit ? 'Yes' : 'No') },
];

const COLUMNS = [
  { key: 'bill', label: 'Bill', render: (r) => (<span className="rp-cell"><strong>{r.billNo}</strong><span className="mo-sub">{formatDate(r.billDate)}</span></span>) },
  { key: 'warehouse_code', label: 'Warehouse' },
  { key: 'vendor', label: 'Vendor', render: (r) => <span className="rp-cell">{r.vendor_name}<span className="mo-sub">{r.grade_code}</span></span> },
  { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
  { key: 'acceptedKg', label: 'Accepted kg', align: 'right', render: (r) => <span className="mo-num">{formatNumber(r.acceptedKg)}</span> },
  { key: 'baledKg', label: 'Baled kg', align: 'right', render: (r) => <span className="mo-num">{formatNumber(r.baledKg)}</span> },
  { key: 'waitingKg', label: 'Waiting kg', align: 'right', render: (r) => <span className="mo-num">{formatNumber(r.waitingKg)}</span> },
  {
    key: 'waitDays', label: 'Waiting', align: 'right',
    render: (r) => (
      <span className="mo-num">
        <span className={r.overLimit ? 'rp-over' : ''}>{formatNumber(r.waitDays)} d</span>
        {r.overLimit && <> <Badge tone="danger" dot>Over limit</Badge></>}
        {r.pausedDays > 0 && <span className="mo-sub">{formatNumber(r.pausedDays)} d paused</span>}
      </span>
    ),
  },
  { key: 'waitingValue', label: 'Waiting ₹', align: 'right', render: (r) => <span className="mo-num">{formatINR(r.waitingValue)}</span> },
];

/** Daily pending-bales report: ageing tiles + bill table. `data` is a GET /analytics/pending-bales payload. */
export default function PendingBalesReport({ data, loading }) {
  const rows = data?.rows || [];
  const overLimit = rows.filter((r) => r.overLimit).length;
  const ready = !loading && !!data;

  return (
    <>
      <div className="grid grid--kpi">
        <KpiCard label="Bills waiting" value={formatNumber(data?.totals?.bills)} icon={Hourglass} tone="primary" loading={!ready}
          hint={ready ? `${formatKg(data.totals?.waitingKg)} · ${formatINR(data.totals?.value)}` : ' '} />
        {(data?.ageing || []).map((a) => (
          <KpiCard key={a.label} label={a.label} value={formatNumber(a.bills)} icon={PackageOpen} tone="info" loading={!ready}
            hint={`${formatKg(a.waitingKg)} · ${formatINR(a.value)}`} />
        ))}
        <KpiCard label="Over wait limit" value={formatNumber(overLimit)} icon={TriangleAlert} tone={overLimit ? 'danger' : 'success'} loading={!ready}
          hint={data?.maxWaitDays ? `Limit ${data.maxWaitDays} days` : 'No wait limit set'} />
      </div>

      <Card
        title={`Bills waiting for baling${data?.date ? ` · ${formatDate(data.date)}` : ''}`}
        subtitle="Accepted kg not yet matched to baled kg – oldest first"
        actions={(
          <Button variant="outline" size="sm" icon={Download} disabled={!rows.length}
            onClick={() => exportCsv(`pending-bales-${data?.date || 'report'}.csv`, rows, CSV_COLUMNS)}>
            Export CSV
          </Button>
        )}
        className="rp-card"
        flush
      >
        <Table
          rowKey="billId"
          loading={loading}
          rows={rows}
          columns={COLUMNS}
          empty={<EmptyState icon={PackageOpen} title="Nothing waiting" description="Every accepted bill has been baled." compact />}
        />
      </Card>
    </>
  );
}
