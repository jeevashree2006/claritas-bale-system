import { useState } from 'react';
import { Plus, Pencil, Eye, CircleCheck, Flag } from 'lucide-react';
import {
  Alert, Badge, Button, Card, ConfirmDialog, DetailList, IconButton, Input, Modal, PageHeader, Pagination, Select, Table, Tabs, Textarea, useToast,
} from '../../ui-kit';
import ListToolbar from '../../components/ListToolbar';
import RowActions from '../../components/RowActions';
import StatusBadge, { statusLabel } from '../../components/StatusBadge';
import usePagedList from '../../hooks/usePagedList';
import useApi from '../../hooks/useApi';
import useForm from '../../hooks/useForm';
import useLookups from '../../hooks/useLookups';
import api, { getErrorMessage } from '../../services/api';
import { formatDate, formatDateTime, formatKg, formatPct, todayIST } from '../../utils/format';
import '../purchases/BillsPage.css';

const STATUS_TABS = ['', 'PENDING_VERIFICATION', 'VERIFIED', 'FLAGGED'].map((s) => ({ value: s, label: s ? statusLabel(s) : 'All' }));
const EMPTY = { conversion_no: '', conversion_date: todayIST(), warehouse_id: '', machine_id: '', grade_id: '', loose_qty: '', baled_qty: '', operator_name: '', note: '' };

const YIELD_TONE = { LOW: 'danger', HIGH: 'danger', OK: 'success', RULE_NOT_CONFIRMED: 'neutral' };

function YieldBadge({ pct, flag }) {
  if (flag === 'LOW' || flag === 'HIGH') return <Badge tone="danger" dot>{formatPct(pct)} · {flag === 'LOW' ? 'low' : 'high'}</Badge>;
  return <span title={flag === 'RULE_NOT_CONFIRMED' ? 'Yield range rules are not confirmed' : 'Within the confirmed range'}>{formatPct(pct)}</span>;
}

function ConversionFormModal({ conversion, onClose, onSaved }) {
  const isEdit = !!conversion?.id;
  const lookups = useLookups();
  const form = useForm(isEdit ? Object.fromEntries(Object.keys(EMPTY).map((k) => [k, conversion[k] == null ? '' : String(conversion[k])])) : EMPTY);
  const toast = useToast();
  const loose = Number(form.values.loose_qty) || 0;
  const baled = Number(form.values.baled_qty) || 0;
  const yieldPct = loose > 0 ? Math.round((baled / loose) * 10000) / 100 : null;
  const tooMuch = baled > loose && loose > 0;

  const onWarehouse = (e) => {
    form.set('warehouse_id', e.target.value);
    form.set('machine_id', '');
  };

  const save = async () => {
    const res = await form.submit(() => (isEdit ? api.put(`/assemblies/${conversion.id}`, form.values) : api.post('/assemblies', form.values)));
    if (res) {
      const saved = res.data.data;
      toast.success(isEdit ? 'Conversion updated and sent for verification' : `${saved.conversion_no} recorded – pending verification`);
      if (saved.yield_check && ['LOW', 'HIGH'].includes(saved.yield_check.status)) toast.info(saved.yield_check.message);
      onSaved();
    }
  };

  return (
    <Modal open size="lg" title={isEdit ? `Edit ${conversion.conversion_no}` : 'Record conversion'} onClose={onClose}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={save} loading={form.submitting} disabled={tooMuch}>{isEdit ? 'Save & resubmit' : 'Submit for verification'}</Button></>}>
      <div className="stack">
        {isEdit && conversion.status === 'FLAGGED' && <Alert tone="warning">This conversion was flagged. Saving sends it back for verification.</Alert>}
        {form.formError && <Alert tone="danger">{form.formError}</Alert>}
        <div className="form-grid">
          <Input label="Conversion date *" type="date" max={todayIST()} {...form.field('conversion_date')} autoFocus={!isEdit} />
          <Input label="Conversion number" placeholder="Auto-generated if blank" {...form.field('conversion_no')} />
          <Select label="Warehouse *" placeholder="Select warehouse" options={lookups.warehouseOptions} {...form.field('warehouse_id')} onChange={onWarehouse} />
          <Select label="Machine *" placeholder={form.values.warehouse_id ? 'Select machine' : 'Select a warehouse first'}
            options={lookups.machineOptions(form.values.warehouse_id)} disabled={!form.values.warehouse_id} {...form.field('machine_id')} />
          <Select label="Material grade *" placeholder="Select grade" options={lookups.gradeOptions} {...form.field('grade_id')} />
          <Input label="Operator / responsible person *" {...form.field('operator_name')} />
          <Input label="Input loose quantity (kg) *" type="number" min="0" step="0.01" {...form.field('loose_qty')} />
          <Input label="Output baled quantity (kg) *" type="number" min="0" step="0.01" {...form.field('baled_qty')}
            error={form.errors.baled_qty || (tooMuch ? 'Cannot be more than the input quantity' : undefined)} />
        </div>
        <div className="bill-calc">
          <div><span>Yield</span><strong>{yieldPct === null ? '—' : formatPct(yieldPct)}</strong><small>baled ÷ loose × 100</small></div>
          <div><span>Weight loss</span><strong>{loose ? formatKg(Math.round((loose - baled) * 100) / 100) : '—'}</strong><small>loose − baled</small></div>
        </div>
        <Textarea label="Remarks" rows={2} {...form.field('note')} />
      </div>
    </Modal>
  );
}

function ConversionDetailModal({ id, onClose, onChanged, onEdit }) {
  const { data: c, loading, error, reload } = useApi(`/assemblies/${id}`);
  const toast = useToast();
  const [action, setAction] = useState(null); // 'verify' | 'flag'
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const run = async () => {
    setBusy(true);
    try {
      await api.patch(`/assemblies/${id}/${action}`, { note });
      toast.success(action === 'verify' ? 'Conversion verified' : 'Conversion flagged for review');
      setAction(null);
      setNote('');
      reload();
      onChanged();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const allocated = c && c.allocated_qty > 0;
  return (
    <Modal open size="lg" title={c ? c.conversion_no : 'Conversion'} onClose={onClose}
      footer={c && (
        <>
          {c.status !== 'VERIFIED' && !allocated && <Button variant="outline" icon={Pencil} onClick={() => onEdit(c)}>Edit</Button>}
          {c.status !== 'FLAGGED' && !allocated && <Button variant="outline" icon={Flag} onClick={() => setAction('flag')}>Flag</Button>}
          {c.status !== 'VERIFIED' && <Button icon={CircleCheck} onClick={() => setAction('verify')}>Verify</Button>}
        </>
      )}>
      {error && <Alert tone="danger">{error}</Alert>}
      {loading && !c ? <p className="text-muted">Loading…</p> : c && (
        <div className="stack">
          {c.yield_check && (
            <Alert tone={c.yield_check.status === 'OK' ? 'success' : c.yield_check.status === 'RULE_NOT_CONFIRMED' ? 'info' : 'warning'}
              title={c.yield_check.status === 'RULE_NOT_CONFIRMED' ? 'Yield range not confirmed' : c.yield_check.status === 'OK' ? 'Yield looks normal' : 'Unusual yield'}>
              {c.yield_check.message}
            </Alert>
          )}
          {allocated && <Alert tone="info">FIFO has allocated {formatKg(c.allocated_qty)} of this conversion to bills, so it can no longer be edited or flagged.</Alert>}
          <DetailList columns={3} items={[
            { label: 'Status', value: <StatusBadge status={c.status} /> },
            { label: 'Date', value: formatDate(c.conversion_date) },
            { label: 'Warehouse', value: `${c.warehouse_code} – ${c.warehouse_name}` },
            { label: 'Machine', value: c.machine_code ? `${c.machine_code} – ${c.machine_name}` : null },
            { label: 'Grade', value: `${c.grade_code} – ${c.grade_name}` },
            { label: 'Operator', value: c.operator_name },
            { label: 'Recorded by', value: c.recorded_by_name },
            { label: 'Verified by', value: c.verified_by_name && `${c.verified_by_name}, ${formatDateTime(c.verified_at)}` },
            { label: 'Source', value: c.report_id ? `Imported (report #${c.report_id})` : 'Entered manually' },
            { label: 'Remarks', value: c.note, wide: true },
          ]} />
          <div className="bill-qty">
            <div><span>Input loose</span><strong>{formatKg(c.loose_qty)}</strong></div>
            <div><span>Output baled</span><strong>{formatKg(c.baled_qty)}</strong></div>
            <div><span>Yield</span><strong className={YIELD_TONE[c.yield_check?.status] === 'danger' ? 'text-danger' : ''}>{formatPct(c.yield_pct)}</strong></div>
          </div>
          <h3 className="section-heading">Verification history</h3>
          <Card flush>
            <Table rows={c.verifications} columns={[
              { key: 'acted_at', label: 'When', render: (v) => formatDateTime(v.acted_at) },
              { key: 'action', label: 'Action', render: (v) => v.action.charAt(0) + v.action.slice(1).toLowerCase() },
              { key: 'acted_by_name', label: 'By' },
              { key: 'note', label: 'Note', render: (v) => <span style={{ whiteSpace: 'normal' }}>{v.note || '—'}</span> },
            ]} />
          </Card>
        </div>
      )}
      <ConfirmDialog
        open={!!action}
        title={action === 'verify' ? 'Verify conversion?' : 'Flag conversion?'}
        message={action === 'verify'
          ? 'Confirms the quantities are correct. Verified conversions can be used by FIFO allocation.'
          : 'Marks the conversion for review. Quantities are not changed; it is left out of stock until resolved.'}
        confirmLabel={action === 'verify' ? 'Verify' : 'Flag'}
        tone={action === 'flag' ? 'danger' : 'primary'}
        loading={busy}
        confirmDisabled={action === 'flag' && note.trim().length < 3}
        onConfirm={run}
        onClose={() => { setAction(null); setNote(''); }}
      >
        <Textarea label={action === 'flag' ? 'Reason *' : 'Note (optional)'} rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
      </ConfirmDialog>
    </Modal>
  );
}

export default function AssembliesPage() {
  const list = usePagedList('/assemblies', { status: '', warehouse_id: '', grade_id: '', date_from: '', date_to: '' });
  const lookups = useLookups();
  const [editing, setEditing] = useState(null);
  const [viewing, setViewing] = useState(null);
  const rules = list.extra?.yield_rules;

  const columns = [
    { key: 'conversion_no', label: 'Conversion #', render: (c) => <strong className="mono">{c.conversion_no}</strong> },
    { key: 'conversion_date', label: 'Date', render: (c) => formatDate(c.conversion_date) },
    { key: 'warehouse_code', label: 'Warehouse' },
    { key: 'machine_code', label: 'Machine', render: (c) => c.machine_code || <span className="text-muted">—</span> },
    { key: 'grade_code', label: 'Grade' },
    { key: 'loose_qty', label: 'Input', align: 'right', render: (c) => formatKg(c.loose_qty) },
    { key: 'baled_qty', label: 'Baled', align: 'right', render: (c) => formatKg(c.baled_qty) },
    { key: 'yield_pct', label: 'Yield', align: 'right', render: (c) => <YieldBadge pct={c.yield_pct} flag={c.yield_flag} /> },
    { key: 'operator_name', label: 'Operator' },
    { key: 'status', label: 'Status', render: (c) => <StatusBadge status={c.status} /> },
    { key: 'actions', label: '', align: 'right', render: (c) => <RowActions><IconButton icon={Eye} label="View" size="sm" onClick={() => setViewing(c.id)} /></RowActions> },
  ];

  return (
    <div className="page">
      <PageHeader module="Inventory" title="Assemblies"
        description="Loose material converted into bales. Each conversion is verified before FIFO can use it."
        actions={<Button icon={Plus} onClick={() => setEditing({})}>Record conversion</Button>} />
      {!list.loading && !rules && (
        <Alert tone="warning" title="Yield range not confirmed">
          Minimum/maximum yield rules are not confirmed in Settings › Business Rules, so unusual yields are not highlighted automatically. Review yield manually.
        </Alert>
      )}
      <Card flush>
        <div style={{ padding: '0 var(--space-4)' }}>
          <Tabs tabs={STATUS_TABS} value={list.filters.status} onChange={(v) => list.setFilter('status', v)} />
        </div>
        <ListToolbar list={list} searchPlaceholder="Search conversion #, operator, machine…" filters={[
          { key: 'warehouse_id', placeholder: 'All warehouses', options: lookups.warehouseOptions },
          { key: 'grade_id', placeholder: 'All grades', options: lookups.gradeOptions },
          { key: 'date_from', type: 'date', label: 'From' },
          { key: 'date_to', type: 'date', label: 'To' },
        ]}>
          {rules && <span className="text-xs text-muted">Expected yield {rules.min}%–{rules.max}%</span>}
        </ListToolbar>
        {list.error && <div style={{ padding: 'var(--space-4)' }}><Alert tone="danger">{list.error}</Alert></div>}
        <Table columns={columns} rows={list.items} loading={list.loading} onRowClick={(c) => setViewing(c.id)} />
        <Pagination {...list.pagination} />
      </Card>

      {editing && <ConversionFormModal conversion={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); list.reload(); }} />}
      {viewing && (
        <ConversionDetailModal id={viewing} onClose={() => setViewing(null)} onChanged={list.reload}
          onEdit={(c) => { setViewing(null); setEditing(c); }} />
      )}
    </div>
  );
}
