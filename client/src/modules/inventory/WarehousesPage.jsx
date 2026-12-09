import { useState } from 'react';
import { Plus, Pencil, Eye, Ban, CircleCheck } from 'lucide-react';
import {
  Alert, Badge, Button, Card, ConfirmDialog, DetailList, IconButton, Input, Modal, PageHeader, Pagination, Select, Table, Tabs, Textarea, useToast,
} from '../../ui-kit';
import ListToolbar from '../../components/ListToolbar';
import RowActions from '../../components/RowActions';
import StatusBadge from '../../components/StatusBadge';
import usePagedList from '../../hooks/usePagedList';
import useApi from '../../hooks/useApi';
import useForm from '../../hooks/useForm';
import useLookups from '../../hooks/useLookups';
import api, { getErrorMessage } from '../../services/api';
import { formatDateTime, formatKg, formatNumber } from '../../utils/format';

const TABS = [{ value: 'warehouses', label: 'Warehouses' }, { value: 'machines', label: 'Machines' }, { value: 'stock', label: 'Stock by grade' }];
const ACTIVE_OPTIONS = [{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }];

/* ----------------------------- shared toggle ----------------------------- */
function useStatusToggle(urlFor, onDone) {
  const toast = useToast();
  const [target, setTarget] = useState(null);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      await api.patch(urlFor(target), { is_active: !target.is_active });
      toast.success(`${target.code} ${target.is_active ? 'deactivated' : 'activated'}`);
      setTarget(null);
      onDone();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return { target, setTarget, busy, run };
}

/* ------------------------------ Warehouses ------------------------------ */
/** 'Manual mode' badge (with reason) for warehouses paid outside the bale/FIFO flow. */
function PaymentModeBadge({ w, showSince }) {
  if (w.payment_mode !== 'MANUAL') return showSince ? <Badge tone="neutral">Bale-based</Badge> : null;
  return (
    <span title={w.manual_reason || 'Manual payment mode'}>
      <Badge tone="warning" dot>Manual mode</Badge>
      {w.manual_reason && <div className="text-xs text-muted" style={{ whiteSpace: 'normal' }}>{w.manual_reason}</div>}
      {showSince && w.manual_since && <div className="text-xs text-muted">Since {formatDateTime(w.manual_since)}</div>}
    </span>
  );
}

function WarehouseFormModal({ warehouse, onClose, onSaved }) {
  const isEdit = !!warehouse?.id;
  const form = useForm({
    code: warehouse?.code || '', name: warehouse?.name || '', city: warehouse?.city || '', address: warehouse?.address || '',
    supervisor_name: warehouse?.supervisor_name || '', plant_manager_name: warehouse?.plant_manager_name || '',
  });
  const toast = useToast();
  const save = async () => {
    const res = await form.submit(() => (isEdit ? api.put(`/warehouses/${warehouse.id}`, form.values) : api.post('/warehouses', form.values)));
    if (res) { toast.success(isEdit ? 'Warehouse updated' : 'Warehouse created'); onSaved(); }
  };
  return (
    <Modal open title={isEdit ? `Edit ${warehouse.code}` : 'New warehouse'} onClose={onClose}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={save} loading={form.submitting}>{isEdit ? 'Save changes' : 'Create warehouse'}</Button></>}>
      <div className="stack">
        {form.formError && <Alert tone="danger">{form.formError}</Alert>}
        <div className="form-grid">
          <Input label="Warehouse code *" placeholder="WH-04" {...form.field('code')} autoFocus />
          <Input label="Warehouse name *" {...form.field('name')} />
          <Input label="Location (city) *" {...form.field('city')} />
          <Textarea label="Address" rows={2} className="form-grid__full" {...form.field('address')} />
          <Input label="Warehouse supervisor" placeholder="Name" {...form.field('supervisor_name')}
            hint="Alerted when the day's conversion is not posted by the cutoff." />
          <Input label="Plant manager" placeholder="Name" {...form.field('plant_manager_name')}
            hint="Escalation point if the conversion is still missing." />
        </div>
      </div>
    </Modal>
  );
}

function WarehouseDetailModal({ id, onClose }) {
  const { data: w, loading, error } = useApi(`/warehouses/${id}`);
  const stock = useApi(`/warehouses/stock?warehouse_id=${id}`, { initial: [] });
  return (
    <Modal open size="lg" title={w ? `${w.code} – ${w.name}` : 'Warehouse'} onClose={onClose}>
      {error && <Alert tone="danger">{error}</Alert>}
      {loading && !w ? <p className="text-muted">Loading…</p> : w && (
        <>
          <DetailList columns={3} items={[
            { label: 'Status', value: <StatusBadge status={w.is_active ? 'ACTIVE' : 'INACTIVE'} /> },
            { label: 'Location', value: w.city },
            { label: 'Machines', value: w.machine_count },
            { label: 'Warehouse supervisor', value: w.supervisor_name || <span className="text-muted">Not set</span> },
            { label: 'Plant manager', value: w.plant_manager_name || <span className="text-muted">Not set</span> },
            { label: 'Payment mode', value: <PaymentModeBadge w={w} showSince /> },
            { label: 'Address', value: w.address, wide: true },
          ]} />
          <h3 className="section-heading">Machines</h3>
          <Card flush>
            <Table rows={w.machines} columns={[
              { key: 'code', label: 'Code', render: (m) => <span className="mono">{m.code}</span> },
              { key: 'name', label: 'Name' },
              { key: 'machine_type', label: 'Type' },
              { key: 'state', label: 'State', render: (m) => (m.active_downtime_id ? <Badge tone="danger" dot>Down</Badge> : <StatusBadge status={m.is_active ? 'ACTIVE' : 'INACTIVE'} />) },
            ]} />
          </Card>
          <h3 className="section-heading">Stock by grade</h3>
          <Card flush><StockTable rows={stock.data || []} loading={stock.loading} hideWarehouse /></Card>
        </>
      )}
    </Modal>
  );
}

function WarehousesTab() {
  const list = usePagedList('/warehouses', { status: '' });
  const [editing, setEditing] = useState(null);
  const [viewing, setViewing] = useState(null);
  const toggle = useStatusToggle((w) => `/warehouses/${w.id}/status`, list.reload);
  return (
    <>
      <Card flush>
        <ListToolbar list={list} searchPlaceholder="Search code, name or city…" filters={[{ key: 'status', placeholder: 'Any status', options: ACTIVE_OPTIONS }]}>
          <div style={{ marginLeft: 'auto' }}><Button icon={Plus} onClick={() => setEditing({})}>New warehouse</Button></div>
        </ListToolbar>
        {list.error && <div style={{ padding: 'var(--space-4)' }}><Alert tone="danger">{list.error}</Alert></div>}
        <Table loading={list.loading} rows={list.items} onRowClick={(w) => setViewing(w.id)} columns={[
          { key: 'code', label: 'Code', render: (w) => <strong className="mono">{w.code}</strong> },
          { key: 'name', label: 'Name', render: (w) => <div>{w.name}{w.payment_mode === 'MANUAL' && <div><PaymentModeBadge w={w} /></div>}</div> },
          { key: 'city', label: 'Location' },
          { key: 'people', label: 'Supervisor / plant manager', render: (w) => (
            <div>{w.supervisor_name || <span className="text-muted">—</span>}<div className="text-xs text-muted">{w.plant_manager_name || '—'}</div></div>
          ) },
          { key: 'machine_count', label: 'Machines', align: 'right' },
          { key: 'active_downtime', label: 'Machines down', align: 'right', render: (w) => (w.active_downtime > 0 ? <Badge tone="danger">{w.active_downtime}</Badge> : 0) },
          { key: 'status', label: 'Status', render: (w) => <StatusBadge status={w.is_active ? 'ACTIVE' : 'INACTIVE'} /> },
          {
            key: 'actions', label: '', align: 'right', render: (w) => (
              <RowActions>
                <IconButton icon={Eye} label="View" size="sm" onClick={() => setViewing(w.id)} />
                <IconButton icon={Pencil} label="Edit" size="sm" onClick={() => setEditing(w)} />
                <IconButton icon={w.is_active ? Ban : CircleCheck} label={w.is_active ? 'Deactivate' : 'Activate'} size="sm" onClick={() => toggle.setTarget(w)} />
              </RowActions>
            ),
          },
        ]} />
        <Pagination {...list.pagination} />
      </Card>
      {editing && <WarehouseFormModal warehouse={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); list.reload(); }} />}
      {viewing && <WarehouseDetailModal id={viewing} onClose={() => setViewing(null)} />}
      <ConfirmDialog open={!!toggle.target} title={toggle.target?.is_active ? 'Deactivate warehouse?' : 'Activate warehouse?'}
        message={toggle.target?.is_active ? `${toggle.target?.code} will not be available for new bills, machines or conversions. History is kept.` : `${toggle.target?.code} will be available again.`}
        confirmLabel={toggle.target?.is_active ? 'Deactivate' : 'Activate'} tone={toggle.target?.is_active ? 'danger' : 'primary'}
        loading={toggle.busy} onConfirm={toggle.run} onClose={() => toggle.setTarget(null)} />
    </>
  );
}

/* ------------------------------- Machines ------------------------------- */
function MachineFormModal({ machine, onClose, onSaved }) {
  const isEdit = !!machine?.id;
  const lookups = useLookups();
  const form = useForm({
    code: machine?.code || '', name: machine?.name || '', warehouse_id: machine?.warehouse_id ? String(machine.warehouse_id) : '',
    machine_type: machine?.machine_type || '', capacity_kg_per_hr: machine?.capacity_kg_per_hr ?? '',
  });
  const toast = useToast();
  const save = async () => {
    const res = await form.submit(() => (isEdit ? api.put(`/machines/${machine.id}`, form.values) : api.post('/machines', form.values)));
    if (res) { toast.success(isEdit ? 'Machine updated' : 'Machine added'); onSaved(); }
  };
  return (
    <Modal open title={isEdit ? `Edit ${machine.code}` : 'Add machine'} onClose={onClose}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={save} loading={form.submitting}>{isEdit ? 'Save changes' : 'Add machine'}</Button></>}>
      <div className="stack">
        {form.formError && <Alert tone="danger">{form.formError}</Alert>}
        <div className="form-grid">
          <Input label="Machine code *" placeholder="WH-01-B3" {...form.field('code')} autoFocus />
          <Input label="Machine name *" placeholder="Baler 3" {...form.field('name')} />
          <Select label="Warehouse *" placeholder="Select warehouse" options={lookups.warehouseOptions} {...form.field('warehouse_id')} />
          <Input label="Machine type" placeholder="Hydraulic baler" {...form.field('machine_type')} />
          <Input label="Capacity (kg/hr)" type="number" min="0" step="0.01" {...form.field('capacity_kg_per_hr')} />
        </div>
      </div>
    </Modal>
  );
}

function MachinesTab() {
  const list = usePagedList('/machines', { warehouse_id: '', status: '' });
  const lookups = useLookups();
  const [editing, setEditing] = useState(null);
  const toggle = useStatusToggle((m) => `/machines/${m.id}/status`, list.reload);
  return (
    <>
      <Card flush>
        <ListToolbar list={list} searchPlaceholder="Search code, name or type…" filters={[
          { key: 'warehouse_id', placeholder: 'All warehouses', options: lookups.warehouseOptions },
          { key: 'status', placeholder: 'Any status', options: ACTIVE_OPTIONS },
        ]}>
          <div style={{ marginLeft: 'auto' }}><Button icon={Plus} onClick={() => setEditing({})}>Add machine</Button></div>
        </ListToolbar>
        {list.error && <div style={{ padding: 'var(--space-4)' }}><Alert tone="danger">{list.error}</Alert></div>}
        <Table loading={list.loading} rows={list.items} columns={[
          { key: 'code', label: 'Code', render: (m) => <strong className="mono">{m.code}</strong> },
          { key: 'name', label: 'Name' },
          { key: 'warehouse_code', label: 'Warehouse' },
          { key: 'machine_type', label: 'Type', render: (m) => m.machine_type || <span className="text-muted">—</span> },
          { key: 'capacity_kg_per_hr', label: 'Capacity', align: 'right', render: (m) => (m.capacity_kg_per_hr ? `${formatNumber(m.capacity_kg_per_hr)} kg/hr` : '—') },
          { key: 'state', label: 'Status', render: (m) => (m.active_downtime_id ? <Badge tone="danger" dot>Down</Badge> : <StatusBadge status={m.is_active ? 'ACTIVE' : 'INACTIVE'} />) },
          {
            key: 'actions', label: '', align: 'right', render: (m) => (
              <RowActions>
                <IconButton icon={Pencil} label="Edit" size="sm" onClick={() => setEditing(m)} />
                <IconButton icon={m.is_active ? Ban : CircleCheck} label={m.is_active ? 'Deactivate' : 'Activate'} size="sm" onClick={() => toggle.setTarget(m)} />
              </RowActions>
            ),
          },
        ]} />
        <Pagination {...list.pagination} />
      </Card>
      {editing && <MachineFormModal machine={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); list.reload(); lookups.reload(); }} />}
      <ConfirmDialog open={!!toggle.target} title={toggle.target?.is_active ? 'Deactivate machine?' : 'Activate machine?'}
        message={toggle.target?.is_active ? `${toggle.target?.code} will not be available for new conversions.` : `${toggle.target?.code} will be available again.`}
        confirmLabel={toggle.target?.is_active ? 'Deactivate' : 'Activate'} tone={toggle.target?.is_active ? 'danger' : 'primary'}
        loading={toggle.busy} onConfirm={toggle.run} onClose={() => toggle.setTarget(null)} />
    </>
  );
}

/* ---------------------------- Stock by grade ---------------------------- */
function StockTable({ rows, loading, hideWarehouse }) {
  return (
    <Table loading={loading} rows={rows} rowKey="key" columns={[
      ...(hideWarehouse ? [] : [{ key: 'warehouse_code', label: 'Warehouse', render: (r) => <strong>{r.warehouse_code}</strong> }]),
      { key: 'grade', label: 'Grade', render: (r) => `${r.grade_code} – ${r.grade_name}` },
      { key: 'received_qty', label: 'Received (accepted)', align: 'right', render: (r) => formatKg(r.received_qty) },
      { key: 'converted_input', label: 'Converted (input)', align: 'right', render: (r) => formatKg(r.converted_input) },
      { key: 'available_loose', label: 'Available loose', align: 'right', render: (r) => <strong className={r.available_loose < 0 ? 'text-danger' : ''}>{formatKg(r.available_loose)}</strong> },
      { key: 'baled_qty', label: 'Baled (output)', align: 'right', render: (r) => formatKg(r.baled_qty) },
      { key: 'verified_baled_qty', label: 'Baled – verified', align: 'right', render: (r) => formatKg(r.verified_baled_qty) },
      { key: 'flagged_input', label: 'Flagged input', align: 'right', render: (r) => (r.flagged_input > 0 ? <span className="text-danger">{formatKg(r.flagged_input)}</span> : '—') },
      { key: 'last_updated', label: 'Last updated', render: (r) => formatDateTime(r.last_updated) },
    ]} empty={<p className="text-muted" style={{ padding: 'var(--space-4)' }}>No bills or conversions recorded yet.</p>} />
  );
}

function StockTab() {
  const lookups = useLookups();
  const [warehouseId, setWarehouseId] = useState('');
  const { data, loading, error } = useApi(`/warehouses/stock${warehouseId ? `?warehouse_id=${warehouseId}` : ''}`, { initial: [] });
  const rows = (data || []).map((r) => ({ ...r, key: `${r.warehouse_id}-${r.grade_id}` }));
  return (
    <>
      <Alert tone="info">
        Stock is calculated from records, not typed in: <b>available loose</b> = accepted kg on bills − loose kg sent to balers.
        Flagged conversions are left out until they are reviewed. A negative value means conversions exceed bills – check the records.
      </Alert>
      <Card flush>
        <div className="list-toolbar">
          <Select aria-label="Warehouse" placeholder="All warehouses" options={lookups.warehouseOptions} value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)} className="list-toolbar__filter" />
        </div>
        {error && <div style={{ padding: 'var(--space-4)' }}><Alert tone="danger">{error}</Alert></div>}
        <StockTable rows={rows} loading={loading} />
      </Card>
    </>
  );
}

export default function WarehousesPage() {
  const [tab, setTab] = useState('warehouses');
  return (
    <div className="page">
      <PageHeader module="Inventory" title="Warehouses" description="Yards, their baling machines and stock by material grade." />
      <Tabs tabs={TABS} value={tab} onChange={setTab} />
      {tab === 'warehouses' && <WarehousesTab />}
      {tab === 'machines' && <MachinesTab />}
      {tab === 'stock' && <StockTab />}
    </div>
  );
}
