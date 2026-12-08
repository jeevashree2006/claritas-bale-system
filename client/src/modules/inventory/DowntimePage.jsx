import { useMemo, useState } from 'react';
import { Plus, Pencil, CircleCheck } from 'lucide-react';
import {
  Alert, Button, Card, IconButton, Input, Modal, PageHeader, Pagination, Select, Table, Tabs, Textarea, useToast,
} from '../../ui-kit';
import ListToolbar from '../../components/ListToolbar';
import RowActions from '../../components/RowActions';
import StatusBadge from '../../components/StatusBadge';
import usePagedList from '../../hooks/usePagedList';
import useForm from '../../hooks/useForm';
import useLookups from '../../hooks/useLookups';
import api from '../../services/api';
import { formatDateTime, formatDuration, nowISTInput, toDateTimeInput } from '../../utils/format';

const TABS = [{ value: 'ACTIVE', label: 'Active' }, { value: 'RESOLVED', label: 'Resolved' }, { value: '', label: 'All' }];

function DeclareModal({ onClose, onSaved }) {
  const lookups = useLookups();
  const form = useForm({ warehouse_id: '', machine_id: '', start_at: nowISTInput(), end_at: '', reason: '', description: '' });
  const toast = useToast();
  const save = async () => {
    const res = await form.submit(() => api.post('/downtimes', form.values));
    if (res) {
      toast.success(`${res.data.data.downtime_no} declared`);
      onSaved();
    }
  };
  return (
    <Modal open size="lg" title="Declare machine downtime" onClose={onClose}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={save} loading={form.submitting}>Declare downtime</Button></>}>
      <div className="stack">
        {form.formError && <Alert tone="danger">{form.formError}</Alert>}
        <div className="form-grid">
          <Select label="Warehouse *" placeholder="Select warehouse" options={lookups.warehouseOptions} {...form.field('warehouse_id')}
            onChange={(e) => { form.set('warehouse_id', e.target.value); form.set('machine_id', ''); }} />
          <Select label="Machine *" placeholder={form.values.warehouse_id ? 'Select machine' : 'Select a warehouse first'}
            options={lookups.machineOptions(form.values.warehouse_id)} disabled={!form.values.warehouse_id} {...form.field('machine_id')} />
          <Input label="Start date and time *" type="datetime-local" max={nowISTInput()} {...form.field('start_at')} />
          <Input label="End date and time" type="datetime-local" max={nowISTInput()} {...form.field('end_at')}
            hint="Leave empty while the machine is still down." />
          <Input label="Reason *" placeholder="e.g. Hydraulic pump failure" className="form-grid__full" {...form.field('reason')} />
          <Textarea label="Description" rows={3} className="form-grid__full" {...form.field('description')} />
        </div>
      </div>
    </Modal>
  );
}

function EditModal({ downtime, onClose, onSaved }) {
  const form = useForm({
    start_at: toDateTimeInput(downtime.start_at), end_at: toDateTimeInput(downtime.end_at),
    reason: downtime.reason || '', description: downtime.description || '',
  });
  const toast = useToast();
  const save = async () => {
    const res = await form.submit(() => api.put(`/downtimes/${downtime.id}`, form.values));
    if (res) { toast.success('Downtime updated'); onSaved(); }
  };
  return (
    <Modal open title={`Edit ${downtime.downtime_no}`} onClose={onClose}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={save} loading={form.submitting}>Save changes</Button></>}>
      <div className="stack">
        {form.formError && <Alert tone="danger">{form.formError}</Alert>}
        <p className="text-muted">{downtime.machine_code} – {downtime.machine_name} · {downtime.warehouse_code}</p>
        <div className="form-grid">
          <Input label="Start date and time *" type="datetime-local" max={nowISTInput()} {...form.field('start_at')} />
          {downtime.status === 'RESOLVED' && <Input label="End date and time *" type="datetime-local" max={nowISTInput()} {...form.field('end_at')} />}
          <Input label="Reason *" className="form-grid__full" {...form.field('reason')} />
          <Textarea label="Description" rows={3} className="form-grid__full" {...form.field('description')} />
        </div>
      </div>
    </Modal>
  );
}

function ResolveModal({ downtime, onClose, onSaved }) {
  const form = useForm({ end_at: nowISTInput(), resolution_note: '' });
  const toast = useToast();
  const save = async () => {
    const res = await form.submit(() => api.patch(`/downtimes/${downtime.id}/resolve`, form.values));
    if (res) { toast.success(`${downtime.machine_code} is back in service`); onSaved(); }
  };
  return (
    <Modal open size="sm" title={`Resolve ${downtime.downtime_no}`} onClose={onClose}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button icon={CircleCheck} onClick={save} loading={form.submitting}>Mark resolved</Button></>}>
      <div className="stack">
        {form.formError && <Alert tone="danger">{form.formError}</Alert>}
        <p className="text-muted">{downtime.machine_code} has been down since {formatDateTime(downtime.start_at)}.</p>
        <Input label="Back in service at *" type="datetime-local" max={nowISTInput()} min={toDateTimeInput(downtime.start_at)} {...form.field('end_at')} />
        <Textarea label="Resolution note" rows={2} placeholder="e.g. Pump replaced" {...form.field('resolution_note')} />
      </div>
    </Modal>
  );
}

export default function DowntimePage() {
  const list = usePagedList('/downtimes', { status: 'ACTIVE', warehouse_id: '', machine_id: '', date_from: '', date_to: '' });
  const lookups = useLookups();
  const [declaring, setDeclaring] = useState(false);
  const [editing, setEditing] = useState(null);
  const [resolving, setResolving] = useState(null);
  const machineOptions = useMemo(() => lookups.machineOptions(list.filters.warehouse_id), [lookups, list.filters.warehouse_id]);

  const done = (close) => () => { close(); list.reload(); lookups.reload(); };

  const columns = [
    { key: 'downtime_no', label: 'Downtime #', render: (d) => <strong className="mono">{d.downtime_no}</strong> },
    { key: 'machine', label: 'Machine', render: (d) => <div>{d.machine_code}<div className="text-xs text-muted">{d.machine_name}</div></div> },
    { key: 'warehouse_code', label: 'Warehouse' },
    { key: 'start_at', label: 'Started', render: (d) => formatDateTime(d.start_at) },
    { key: 'end_at', label: 'Ended', render: (d) => (d.end_at ? formatDateTime(d.end_at) : <span className="text-danger">Still down</span>) },
    { key: 'duration', label: 'Duration', align: 'right', render: (d) => <strong className={d.status === 'ACTIVE' ? 'text-danger' : ''}>{formatDuration(d.duration_minutes)}</strong> },
    { key: 'reason', label: 'Reason', render: (d) => <span style={{ whiteSpace: 'normal', display: 'block', minWidth: 160 }}>{d.reason}</span> },
    { key: 'people', label: 'Declared / resolved by', render: (d) => <div>{d.declared_by_name}{d.resolved_by_name && <div className="text-xs text-muted">Resolved: {d.resolved_by_name}</div>}</div> },
    { key: 'status', label: 'Status', render: (d) => <StatusBadge status={d.status} context="downtime" /> },
    {
      key: 'actions', label: '', align: 'right', render: (d) => (
        <RowActions>
          <IconButton icon={Pencil} label="Edit" size="sm" onClick={() => setEditing(d)} />
          {d.status === 'ACTIVE' && <IconButton icon={CircleCheck} label="Resolve" size="sm" onClick={() => setResolving(d)} />}
        </RowActions>
      ),
    },
  ];

  return (
    <div className="page">
      <PageHeader module="Inventory" title="Machine Downtime"
        description="Baler breakdowns. Recording downtime never changes bills or payments."
        actions={<Button icon={Plus} onClick={() => setDeclaring(true)}>Declare downtime</Button>} />
      <Card flush>
        <div style={{ padding: '0 var(--space-4)' }}>
          <Tabs tabs={TABS} value={list.filters.status} onChange={(v) => list.setFilter('status', v)} />
        </div>
        <ListToolbar list={list} searchPlaceholder="Search #, reason or machine…" filters={[
          { key: 'warehouse_id', placeholder: 'All warehouses', options: lookups.warehouseOptions },
          { key: 'machine_id', placeholder: 'All machines', options: machineOptions },
          { key: 'date_from', type: 'date', label: 'From' },
          { key: 'date_to', type: 'date', label: 'To' },
        ]} />
        {list.error && <div style={{ padding: 'var(--space-4)' }}><Alert tone="danger">{list.error}</Alert></div>}
        <Table columns={columns} rows={list.items} loading={list.loading}
          empty={<p className="text-muted" style={{ padding: 'var(--space-8)', textAlign: 'center' }}>{list.filters.status === 'ACTIVE' ? 'No machine is down right now.' : 'No downtime records.'}</p>} />
        <Pagination {...list.pagination} />
      </Card>
      {declaring && <DeclareModal onClose={() => setDeclaring(false)} onSaved={done(() => setDeclaring(false))} />}
      {editing && <EditModal downtime={editing} onClose={() => setEditing(null)} onSaved={done(() => setEditing(null))} />}
      {resolving && <ResolveModal downtime={resolving} onClose={() => setResolving(null)} onSaved={done(() => setResolving(null))} />}
    </div>
  );
}
