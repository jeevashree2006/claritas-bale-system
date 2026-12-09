import { Download, Users } from 'lucide-react';
import { Badge, Button, Card, EmptyState, Table } from '../../ui-kit';
import exportCsv from '../bale-payments/shared/exportCsv';
import { formatINR, formatNumber } from '../bale-payments/shared/format';
import './reports.css';

const pct = (v) => (v === null || v === undefined ? '—' : `${formatNumber(v)}%`);

const CSV_COLUMNS = [
  { key: 'vendorCode', label: 'Vendor code' },
  { key: 'vendorName', label: 'Vendor' },
  { key: 'bills', label: 'Bills' },
  { key: 'acceptedKg', label: 'Accepted kg' },
  { key: 'baledKg', label: 'Baled kg' },
  { key: 'billValue', label: 'Bill value (INR)' },
  { key: 'yieldPct', label: 'Yield %' },
  { key: 'avgDeductionPct', label: 'Avg deduction %' },
  { key: 'inferiorBills', label: 'Inferior bills' },
];

/** Monthly vendor yield table. `data` is a GET /analytics/vendor-yield payload. */
export default function VendorYieldReport({ data, loading }) {
  const rows = (data?.rows || []).map((r) => ({ ...r, id: r.vendorId ?? r.vendorCode }));

  return (
    <Card
      title={`Vendor yield${data?.month ? ` · ${data.month}` : ''}`}
      subtitle="Accepted kg bought vs kg baled per vendor, with average deduction and inferior-grade bills"
      actions={(
        <Button variant="outline" size="sm" icon={Download} disabled={!rows.length}
          onClick={() => exportCsv(`vendor-yield-${data?.month || 'report'}.csv`, rows, CSV_COLUMNS)}>
          Export CSV
        </Button>
      )}
      className="rp-card"
      flush
    >
      <Table
        loading={loading}
        rows={rows}
        empty={<EmptyState icon={Users} title="No vendor bills this month" compact />}
        columns={[
          { key: 'vendor', label: 'Vendor', render: (r) => <span className="rp-cell"><strong>{r.vendorName}</strong><span className="mo-sub">{r.vendorCode}</span></span> },
          { key: 'bills', label: 'Bills', align: 'right', render: (r) => <span className="mo-num">{formatNumber(r.bills)}</span> },
          { key: 'acceptedKg', label: 'Accepted kg', align: 'right', render: (r) => <span className="mo-num">{formatNumber(r.acceptedKg)}</span> },
          { key: 'baledKg', label: 'Baled kg', align: 'right', render: (r) => <span className="mo-num">{formatNumber(r.baledKg)}</span> },
          { key: 'billValue', label: 'Bill value', align: 'right', render: (r) => <span className="mo-num">{formatINR(r.billValue)}</span> },
          { key: 'yieldPct', label: 'Yield', align: 'right', render: (r) => <span className="rp-pct">{pct(r.yieldPct)}</span> },
          { key: 'avgDeductionPct', label: 'Avg deduction', align: 'right', render: (r) => <span className="rp-pct">{pct(r.avgDeductionPct)}</span> },
          { key: 'inferiorBills', label: 'Inferior bills', align: 'right', render: (r) => (
            r.inferiorBills ? <Badge tone="warning">{formatNumber(r.inferiorBills)}</Badge> : <span className="mo-num">0</span>
          ) },
        ]}
      />
    </Card>
  );
}
