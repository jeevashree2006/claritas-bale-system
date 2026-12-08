import { useState } from 'react';
import { Plus, Pencil, Eye, Scale, Lock } from 'lucide-react';
import {
  Alert, Button, Card, DetailList, IconButton, Input, Modal, PageHeader, Pagination, Select, Table, Tabs, Textarea, useToast,
} from '../../ui-kit';
import ListToolbar from '../../components/ListToolbar';
import RowActions from '../../components/RowActions';
import StatusBadge, { statusLabel } from '../../components/StatusBadge';
import usePagedList from '../../hooks/usePagedList';
import useApi from '../../hooks/useApi';
import useForm from '../../hooks/useForm';
import useLookups from '../../hooks/useLookups';
import api from '../../services/api';
import { formatDate, formatDateTime, formatINR, formatKg, todayIST } from '../../utils/format';
import './BillsPage.css';

const STATUS_TABS = ['', 'RECEIVED', 'PENDING', 'ELIGIBLE', 'ON_HOLD', 'PAID'].map((s) => ({ value: s, label: s ? statusLabel(s) : 'All' }));
const EMPTY = { bill_no: '', bill_date: todayIST(), vendor_id: '', warehouse_id: '', grade_id: '', received_qty: '', rejected_qty: '0', rate_per_kg: '', remarks: '' };

/** Same formulas as the server (and the generated columns in MySQL). */
function totals(v) {
  const received = Number(v.received_qty) || 0;
  const rejected = Number(v.rejected_qty) || 0;
  const accepted = Math.round((received - rejected) * 100) / 100;
  return { accepted, amount: Math.round(accepted * (Number(v.rate_per_kg) || 0) * 100) / 100, invalid: rejected > received };
}

function BillFormModal({ bill, onClose, onSaved }) {
  const isEdit = !!bill?.id;
  const lookups = useLookups();
  const form = useForm(isEdit ? Object.fromEntries(Object.keys(EMPTY).map((k) => [k, bill[k] == null ? '' : String(bill[k])])) : EMPTY);
  const toast = useToast();
  const t = totals(form.values);

  // An existing bill may point at a vendor that is now inactive – keep it selectable
  const vendorOptions = isEdit && !lookups.vendorOptions.some((o) => o.value === String(bill.vendor_id))
    ? [{ value: String(bill.vendor_id), label: `${bill.vendor_code} – ${bill.vendor_name} (inactive)` }, ...lookups.vendorOptions]
    : lookups.vendorOptions;

  const save = async () => {
    const res = await form.submit(() => (isEdit ? api.put(`/bills/${bill.id}`, form.values) : api.post('/bills', form.values)));
    if (res) {
      toast.success(isEdit ? 'Bill updated' : `Bill ${res.data.data.bill_no} created`);
      onSaved();
    }
  };

  return (
    <Modal open size="lg" title={isEdit ? `Edit bill ${bill.bill_no}` : 'New purchase bill'} onClose={onClose}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={save} loading={form.submitting} disabled={t.invalid}>{isEdit ? 'Save changes' : 'Create bill'}</Button></>}>
      <div className="stack">
        {form.formError && <Alert tone="danger">{form.formError}</Alert>}
        <div className="form-grid">
          <Input label="Bill number *" {...form.field('bill_no')} autoFocus={!isEdit} />
          <Input label="Bill date *" type="date" max={todayIST()} {...form.field('bill_date')} />
          <Select label="Vendor *" placeholder="Select vendor" options={vendorOptions} {...form.field('vendor_id')} className="form-grid__full" />
          <Select label="Warehouse *" placeholder="Select warehouse" options={lookups.warehouseOptions} {...form.field('warehouse_id')} />
          <Select label="Material grade *" placeholder="Select grade" options={lookups.gradeOptions} {...form.field('grade_id')} />
        </div>
        <div className="form-grid form-grid--3">
          <Input label="Received (kg) *" type="number" min="0" step="0.01" {...form.field('received_qty')} />
          <Input label="Rejected (kg)" type="number" min="0" step="0.01" {...form.field('rejected_qty')}
            error={form.errors.rejected_qty || (t.invalid ? 'Cannot exceed received quantity' : undefined)} />
          <Input label="Rate per kg (₹) *" type="number" min="0" step="0.01" {...form.field('rate_per_kg')} />
        </div>
        <div className="bill-calc">
          <div><span>Accepted quantity</span><strong>{formatKg(t.accepted)}</strong><small>received − rejected</small></div>
          <div><span>Total bill amount</span><strong>{formatINR(t.amount)}</strong><small>accepted × rate</small></div>
        </div>
        <Textarea label="Remarks" rows={2} {...form.field('remarks')} />
      </div>
    </Modal>
  );
}

function RejectedQtyModal({ bill, onClose, onSaved }) {
  const form = useForm({ rejected_qty: String(bill.rejected_qty), reason: '' });
  const toast = useToast();
  const t = totals({ ...form.values, received_qty: bill.received_qty, rate_per_kg: bill.rate_per_kg });
  const save = async () => {
    const res = await form.submit(() => api.patch(`/bills/${bill.id}/rejected-quantity`, form.values));
    if (res) {
      toast.success('Rejected quantity updated');
      onSaved();
    }
  };
  return (
    <Modal open size="sm" title={`Rejected material – ${bill.bill_no}`} onClose={onClose}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={save} loading={form.submitting} disabled={t.invalid}>Save</Button></>}>
      <div className="stack">
        {form.formError && <Alert tone="danger">{form.formError}</Alert>}
        <p className="text-muted">Received {formatKg(bill.received_qty)} at {formatINR(bill.rate_per_kg)}/kg.</p>
        <Input label="Rejected quantity (kg) *" type="number" min="0" step="0.01" {...form.field('rejected_qty')}
          error={form.errors.rejected_qty || (t.invalid ? 'Cannot exceed received quantity' : undefined)} autoFocus />
        <Textarea label="Reason *" rows={2} placeholder="e.g. Moisture found during quality check" {...form.field('reason')} />
        <div className="bill-calc">
          <div><span>New accepted</span><strong>{formatKg(t.accepted)}</strong></div>
          <div><span>New amount</span><strong>{formatINR(t.amount)}</strong></div>
        </div>
      </div>
    </Modal>
  );
}

function BillDetailModal({ billId, onClose, onEdit, onRejected }) {
  const { data: b, loading, error } = useApi(`/bills/${billId}`);
  return (
    <Modal open size="lg" title={b ? `Bill ${b.bill_no}` : 'Bill'} onClose={onClose}
      footer={b && !b.lock && (
        <>
          <Button variant="outline" icon={Scale} onClick={() => onRejected(b)}>Record rejected qty</Button>
          <Button icon={Pencil} onClick={() => onEdit(b)}>Edit bill</Button>
        </>
      )}>
      {error && <Alert tone="danger">{error}</Alert>}
      {loading && !b ? <p className="text-muted">Loading…</p> : b && (
        <div className="stack">
          {b.lock && <Alert tone="info" title="Read-only"><Lock size={14} style={{ display: 'inline', verticalAlign: '-2px' }} /> {b.lock}. Corrections need an approved workflow in Bale Payments.</Alert>}
          <DetailList columns={3} items={[
            { label: 'Status', value: <StatusBadge status={b.status} /> },
            { label: 'Bill date', value: formatDate(b.bill_date) },
            { label: 'Vendor', value: `${b.vendor_code} – ${b.vendor_name}` },
            { label: 'Warehouse', value: `${b.warehouse_code} – ${b.warehouse_name}` },
            { label: 'Material grade', value: `${b.grade_code} – ${b.grade_name}` },
            { label: 'Source', value: b.report_id ? `Imported (report #${b.report_id})` : 'Entered manually' },
          ]} />
          <div className="bill-qty">
            <div><span>Received</span><strong>{formatKg(b.received_qty)}</strong></div>
            <div><span>Rejected</span><strong className={b.rejected_qty > 0 ? 'text-danger' : ''}>{formatKg(b.rejected_qty)}</strong></div>
            <div><span>Accepted</span><strong>{formatKg(b.accepted_qty)}</strong></div>
            <div><span>Rate</span><strong>{formatINR(b.rate_per_kg)}/kg</strong></div>
            <div><span>Total amount</span><strong>{formatINR(b.total_amount)}</strong></div>
            <div><span>Allocated by FIFO</span><strong>{formatKg(b.allocated_qty)}</strong></div>
          </div>
          {b.remarks && <DetailList items={[{ label: 'Remarks', value: b.remarks, wide: true }]} />}

          <h3 className="section-heading">FIFO allocations</h3>
          <Card flush>
            <Table rows={b.allocations} columns={[
              { key: 'run_no', label: 'Run' },
              { key: 'conversion_no', label: 'Conversion' },
              { key: 'qty', label: 'Qty', align: 'right', render: (a) => formatKg(a.qty) },
              { key: 'amount', label: 'Amount', align: 'right', render: (a) => formatINR(a.amount) },
              { key: 'created_at', label: 'When', render: (a) => formatDateTime(a.created_at) },
            ]} empty={<p className="text-muted" style={{ padding: 'var(--space-4)' }}>Not allocated yet.</p>} />
          </Card>

          <h3 className="section-heading">Change history</h3>
          <Card flush>
            <Table rows={b.history} columns={[
              { key: 'created_at', label: 'When', render: (h) => formatDateTime(h.created_at) },
              { key: 'action', label: 'Action', render: (h) => h.action.replace(/_/g, ' ').toLowerCase() },
              { key: 'actor_name', label: 'By' },
              { key: 'change', label: 'Change', render: (h) => <HistoryDiff before={h.previous_value} after={h.new_value} /> },
            ]} empty={<p className="text-muted" style={{ padding: 'var(--space-4)' }}>No changes recorded.</p>} />
          </Card>
        </div>
      )}
    </Modal>
  );
}

/** Shows only the fields that changed between two JSON audit snapshots. */
function HistoryDiff({ before, after }) {
  const parse = (s) => { try { return JSON.parse(s) || {}; } catch { return {}; } };
  const a = parse(before);
  const b = parse(after);
  if (!before) return <span className="text-muted">Created</span>;
  const changed = Object.keys(b).filter((k) => String(a[k]) !== String(b[k]));
  if (!changed.length) return <span className="text-muted">—</span>;
  return (
    <span className="history-diff">
      {changed.map((k) => <span key={k}><b>{k.replace(/_/g, ' ')}</b>: {a[k] ?? '—'} → {b[k] ?? '—'}</span>)}
    </span>
  );
}

export default function BillsPage() {
  const list = usePagedList('/bills', { status: '', vendor_id: '', warehouse_id: '', grade_id: '', date_from: '', date_to: '' });
  const lookups = useLookups();
  const [editing, setEditing] = useState(null);
  const [viewing, setViewing] = useState(null);
  const [rejecting, setRejecting] = useState(null);

  const refresh = () => list.reload();

  const columns = [
    { key: 'bill_no', label: 'Bill #', render: (b) => <strong>{b.bill_no}</strong> },
    { key: 'bill_date', label: 'Date', render: (b) => formatDate(b.bill_date) },
    { key: 'vendor_name', label: 'Vendor', render: (b) => <div>{b.vendor_name}<div className="text-xs text-muted">{b.vendor_code}</div></div> },
    { key: 'warehouse_code', label: 'Warehouse' },
    { key: 'grade_code', label: 'Grade' },
    { key: 'received_qty', label: 'Received', align: 'right', render: (b) => formatKg(b.received_qty) },
    { key: 'rejected_qty', label: 'Rejected', align: 'right', render: (b) => (b.rejected_qty > 0 ? <span className="text-danger">{formatKg(b.rejected_qty)}</span> : formatKg(0)) },
    { key: 'accepted_qty', label: 'Accepted', align: 'right', render: (b) => <strong>{formatKg(b.accepted_qty)}</strong> },
    { key: 'total_amount', label: 'Amount', align: 'right', render: (b) => formatINR(b.total_amount) },
    { key: 'status', label: 'Status', render: (b) => <StatusBadge status={b.status} /> },
    {
      key: 'actions', label: '', align: 'right', render: (b) => (
        <RowActions>
          <IconButton icon={Eye} label="View bill" size="sm" onClick={() => setViewing(b.id)} />
        </RowActions>
      ),
    },
  ];

  return (
    <div className="page">
      <PageHeader module="Purchases" title="Purchase Bills"
        description="Material received from vendors. Accepted quantity = received − rejected; amount = accepted × rate."
        actions={<Button icon={Plus} onClick={() => setEditing({})}>New bill</Button>} />
      <Card flush>
        <div style={{ padding: '0 var(--space-4)' }}>
          <Tabs tabs={STATUS_TABS} value={list.filters.status} onChange={(v) => list.setFilter('status', v)} />
        </div>
        <ListToolbar list={list} searchPlaceholder="Search bill # or vendor…" filters={[
          { key: 'vendor_id', placeholder: 'All vendors', options: lookups.vendorOptions },
          { key: 'warehouse_id', placeholder: 'All warehouses', options: lookups.warehouseOptions },
          { key: 'grade_id', placeholder: 'All grades', options: lookups.gradeOptions },
          { key: 'date_from', type: 'date', label: 'From' },
          { key: 'date_to', type: 'date', label: 'To' },
        ]} />
        {list.error && <div style={{ padding: 'var(--space-4)' }}><Alert tone="danger">{list.error}</Alert></div>}
        <Table columns={columns} rows={list.items} loading={list.loading} onRowClick={(b) => setViewing(b.id)} />
        <Pagination {...list.pagination} />
      </Card>

      {editing && <BillFormModal bill={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); refresh(); }} />}
      {viewing && (
        <BillDetailModal billId={viewing} onClose={() => setViewing(null)}
          onEdit={(b) => { setViewing(null); setEditing(b); }}
          onRejected={(b) => { setViewing(null); setRejecting(b); }} />
      )}
      {rejecting && <RejectedQtyModal bill={rejecting} onClose={() => setRejecting(null)} onSaved={() => { setRejecting(null); refresh(); }} />}
    </div>
  );
}
