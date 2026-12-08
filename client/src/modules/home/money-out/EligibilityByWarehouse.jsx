import { Link } from 'react-router-dom';
import { Warehouse } from 'lucide-react';
import { Alert, Button, Card, EmptyState, Table } from '../../../ui-kit';
import useApi from '../../../hooks/useApi';
import { formatINR, formatNumber } from '../../bale-payments/shared/format';
import './money-out-dashboard.css';

const SUM_KEYS = ['baledKg', 'allocatedKg', 'eligibleAmount', 'pendingAmount'];

/** Per warehouse: baled kg, FIFO-allocated kg, eligible ₹ (approved) and pending ₹ (awaiting approval / on hold). */
export default function EligibilityByWarehouse() {
  const { data, loading, error, reload } = useApi('/dashboard/money-out/eligibility');
  const rows = data || [];
  const total = rows.length > 1
    ? { id: 'total', code: 'Total', ...Object.fromEntries(SUM_KEYS.map((k) => [k, rows.reduce((s, r) => s + Number(r[k] || 0), 0)])) }
    : null;

  return (
    <Card
      title="Payment eligibility by warehouse"
      subtitle="Baled stock, FIFO allocation and payment value per warehouse"
      actions={<Link to="/bale-payments/payments" className="mo-dash__link">Payment list</Link>}
      className="mo-dash__card"
      flush
    >
      {error ? (
        <div className="mo-dash__state">
          <Alert tone="danger" title="Could not load eligibility" action={<Button variant="outline" size="sm" onClick={reload}>Retry</Button>}>
            {error}
          </Alert>
        </div>
      ) : (
        <Table
          loading={loading}
          rows={total ? [...rows, total] : rows}
          empty={<EmptyState icon={Warehouse} title="No warehouses yet" description="Warehouses appear once they are set up in Inventory." compact />}
          columns={[
            { key: 'code', label: 'Warehouse', render: (r) => (r.id === 'total' ? <strong>Total</strong> : (
              <span><strong>{r.code}</strong><span className="mo-sub">{r.name}</span></span>
            )) },
            { key: 'baledKg', label: 'Baled kg', align: 'right', render: (r) => <span className="mo-num">{formatNumber(r.baledKg)}</span> },
            { key: 'allocatedKg', label: 'Allocated kg', align: 'right', render: (r) => <span className="mo-num">{formatNumber(r.allocatedKg)}</span> },
            { key: 'eligibleAmount', label: 'Eligible ₹', align: 'right', render: (r) => <span className="mo-num">{formatINR(r.eligibleAmount)}</span> },
            { key: 'pendingAmount', label: 'Pending ₹', align: 'right', render: (r) => <span className="mo-num">{formatINR(r.pendingAmount)}</span> },
          ]}
        />
      )}
    </Card>
  );
}
