import { useState } from 'react';
import { Plus, Pencil, Eye, Ban, CircleCheck } from 'lucide-react';
import {
  Alert, Button, Card, ConfirmDialog, DetailList, IconButton, Input, Modal, PageHeader, Pagination, Select, Table, Textarea, useToast,
} from '../../ui-kit';
import ListToolbar from '../../components/ListToolbar';
import RowActions from '../../components/RowActions';
import StatusBadge from '../../components/StatusBadge';
import usePagedList from '../../hooks/usePagedList';
import useApi from '../../hooks/useApi';
import useForm from '../../hooks/useForm';
import useLookups from '../../hooks/useLookups';
import api, { getErrorMessage } from '../../services/api';
import { formatDate, formatDateTime, formatINR, formatKg } from '../../utils/format';

const EMPTY = { vendor_code: '', name: '', contact_person: '', phone: '', email: '', address: '', gst_number: '', grade_id: '', warehouse_id: '' };
const STATUS_OPTIONS = [{ value: 'ACTIVE', label: 'Active' }, { value: 'INACTIVE', label: 'Inactive' }];

function VendorFormModal({ vendor, onClose, onSaved }) {
  const isEdit = !!vendor?.id;
  const lookups = useLookups();
  const form = useForm(isEdit
    ? Object.fromEntries(Object.keys(EMPTY).map((k) => [k, vendor[k] == null ? '' : String(vendor[k])]))
    : EMPTY);
  const toast = useToast();

  const save = async () => {
    const res = await form.submit(() => (isEdit ? api.put(`/vendors/${vendor.id}`, form.values) : api.post('/vendors', form.values)));
    if (res) {
      toast.success(isEdit ? 'Vendor updated' : 'Vendor created');
      onSaved(res.data.data);
    }
  };

  return (
    <Modal open size="lg" title={isEdit ? `Edit ${vendor.name}` : 'New vendor'} onClose={onClose}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={save} loading={form.submitting}>{isEdit ? 'Save changes' : 'Create vendor'}</Button></>}>
      <div className="stack">
        {form.formError && <Alert tone="danger">{form.formError}</Alert>}
        <div className="form-grid">
          <Input label="Vendor code *" placeholder="V-0001" {...form.field('vendor_code')} autoFocus />
          <Input label="Vendor name *" {...form.field('name')} />
          <Input label="Contact person" {...form.field('contact_person')} />
          <Input label="Phone number" {...form.field('phone')} placeholder="+91 98765 43210" />
          <Input label="Email" type="email" {...form.field('email')} />
          <Input label="GST number" placeholder="33ABCDE1234F1Z5" {...form.field('gst_number')} />
          <Select label="Default grade" placeholder="None" options={lookups.gradeOptions} {...form.field('grade_id')} />
          <Select label="Default warehouse" placeholder="None" options={lookups.warehouseOptions} {...form.field('warehouse_id')} />
          <Textarea label="Address" rows={2} className="form-grid__full" {...form.field('address')} />
        </div>
      </div>
    </Modal>
  );
}

function VendorProfileModal({ vendorId, onClose, onEdit }) {
  const { data: v, loading, error } = useApi(`/vendors/${vendorId}`);
  const bills = usePagedList(`/vendors/${vendorId}/bills`, {}, { pageSize: 10 });
  return (
    <Modal open size="lg" title={v ? `${v.name} (${v.vendor_code})` : 'Vendor'} onClose={onClose}
      footer={v && <Button variant="outline" icon={Pencil} onClick={() => onEdit(v)}>Edit vendor</Button>}>
      {error && <Alert tone="danger">{error}</Alert>}
      {loading && !v ? <p className="text-muted">Loading…</p> : v && (
        <>
          <DetailList items={[
            { label: 'Status', value: <StatusBadge status={v.status} /> },
            { label: 'Contact person', value: v.contact_person },
            { label: 'Phone', value: v.phone },
            { label: 'Email', value: v.email },
            { label: 'GST number', value: v.gst_number && <span className="mono">{v.gst_number}</span> },
            { label: 'Default grade', value: v.grade_code && `${v.grade_code} – ${v.grade_name}` },
            { label: 'Default warehouse', value: v.warehouse_code && `${v.warehouse_code} – ${v.warehouse_name}` },
            { label: 'Total billed', value: formatINR(v.billed_amount) },
            { label: 'Address', value: v.address, wide: true },
            { label: 'Created', value: formatDateTime(v.created_at) },
            { label: 'Updated', value: formatDateTime(v.updated_at) },
          ]} />
          <h3 className="section-heading">Purchase bills ({bills.total})</h3>
          <Card flush>
            <Table loading={bills.loading} rows={bills.items} columns={[
              { key: 'bill_no', label: 'Bill #', render: (b) => <strong>{b.bill_no}</strong> },
              { key: 'bill_date', label: 'Date', render: (b) => formatDate(b.bill_date) },
              { key: 'warehouse_code', label: 'Warehouse' },
              { key: 'grade_code', label: 'Grade' },
              { key: 'accepted_qty', label: 'Accepted', align: 'right', render: (b) => formatKg(b.accepted_qty) },
              { key: 'total_amount', label: 'Amount', align: 'right', render: (b) => formatINR(b.total_amount) },
              { key: 'status', label: 'Status', render: (b) => <StatusBadge status={b.status} /> },
            ]} />
            <Pagination {...bills.pagination} />
          </Card>
        </>
      )}
    </Modal>
  );
}

export default function VendorsPage() {
  const list = usePagedList('/vendors', { status: '' });
  const toast = useToast();
  const [editing, setEditing] = useState(null);
  const [viewing, setViewing] = useState(null);
  const [toggling, setToggling] = useState(null);
  const [busy, setBusy] = useState(false);

  const toggleStatus = async () => {
    setBusy(true);
    const status = toggling.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    try {
      await api.patch(`/vendors/${toggling.id}/status`, { status });
      toast.success(`${toggling.name} is now ${status.toLowerCase()}`);
      setToggling(null);
      list.reload();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const columns = [
    { key: 'vendor_code', label: 'Code', render: (v) => <span className="mono">{v.vendor_code}</span> },
    { key: 'name', label: 'Vendor', render: (v) => <div><strong>{v.name}</strong>{v.contact_person && <div className="text-xs text-muted">{v.contact_person}</div>}</div> },
    { key: 'phone', label: 'Phone', render: (v) => v.phone || <span className="text-muted">—</span> },
    { key: 'gst_number', label: 'GST', render: (v) => (v.gst_number ? <span className="mono text-xs">{v.gst_number}</span> : <span className="text-muted">—</span>) },
    { key: 'bill_count', label: 'Bills', align: 'right' },
    { key: 'billed_amount', label: 'Billed', align: 'right', render: (v) => formatINR(v.billed_amount) },
    { key: 'status', label: 'Status', render: (v) => <StatusBadge status={v.status} /> },
    {
      key: 'actions', label: '', align: 'right', render: (v) => (
        <RowActions>
          <IconButton icon={Eye} label="View profile" size="sm" onClick={() => setViewing(v.id)} />
          <IconButton icon={Pencil} label="Edit" size="sm" onClick={() => setEditing(v)} />
          <IconButton icon={v.status === 'ACTIVE' ? Ban : CircleCheck} label={v.status === 'ACTIVE' ? 'Deactivate' : 'Activate'} size="sm" onClick={() => setToggling(v)} />
        </RowActions>
      ),
    },
  ];

  return (
    <div className="page">
      <PageHeader module="Purchases" title="Vendors" description="Suppliers of loose material. Vendors with bills are deactivated, never deleted."
        actions={<Button icon={Plus} onClick={() => setEditing({})}>New vendor</Button>} />
      <Card flush>
        <ListToolbar list={list} searchPlaceholder="Search name, code or phone…" filters={[
          { key: 'status', placeholder: 'Any status', options: STATUS_OPTIONS },
        ]} />
        {list.error && <div style={{ padding: 'var(--space-4)' }}><Alert tone="danger">{list.error}</Alert></div>}
        <Table columns={columns} rows={list.items} loading={list.loading} onRowClick={(v) => setViewing(v.id)} />
        <Pagination {...list.pagination} />
      </Card>

      {editing && <VendorFormModal vendor={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); list.reload(); }} />}
      {viewing && <VendorProfileModal vendorId={viewing} onClose={() => setViewing(null)} onEdit={(v) => { setViewing(null); setEditing(v); }} />}
      <ConfirmDialog
        open={!!toggling}
        title={toggling?.status === 'ACTIVE' ? 'Deactivate vendor?' : 'Activate vendor?'}
        message={toggling?.status === 'ACTIVE'
          ? `${toggling?.name} will not be available for new bills. Existing bills and history are kept.`
          : `${toggling?.name} will be available for new bills again.`}
        confirmLabel={toggling?.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
        tone={toggling?.status === 'ACTIVE' ? 'danger' : 'primary'}
        loading={busy}
        onConfirm={toggleStatus}
        onClose={() => setToggling(null)}
      />
    </div>
  );
}
