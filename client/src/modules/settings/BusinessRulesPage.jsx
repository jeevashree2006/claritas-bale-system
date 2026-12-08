import { useState } from 'react';
import { Pencil, ShieldCheck, History, RefreshCw } from 'lucide-react';
import {
  Alert, Button, Card, ConfirmDialog, IconButton, Input, Modal, PageHeader, Table, Textarea, useToast,
} from '../../ui-kit';
import RowActions from '../../components/RowActions';
import StatusBadge from '../../components/StatusBadge';
import useApi from '../../hooks/useApi';
import useForm from '../../hooks/useForm';
import api, { getErrorMessage } from '../../services/api';
import { formatDateTime } from '../../utils/format';

function EditRuleModal({ rule, onClose, onSaved }) {
  const form = useForm({ value: rule.value ?? '', note: rule.note ?? '' });
  const toast = useToast();
  const save = async () => {
    const res = await form.submit(() => api.put(`/business-rules/${rule.id}`, form.values));
    if (res) {
      toast.success(`${rule.label} saved – confirm it to make it active`);
      onSaved();
    }
  };
  return (
    <Modal open size="sm" title={`Edit – ${rule.label}`} onClose={onClose}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={save} loading={form.submitting}>Save value</Button></>}>
      <div className="stack">
        {rule.description && <p className="text-muted">{rule.description}</p>}
        {form.formError && <Alert tone="danger">{form.formError}</Alert>}
        <Input label={`Value (${rule.unit}) *`} type="number" min="0" step="any" {...form.field('value')} autoFocus />
        <Textarea label="Note" rows={2} placeholder="e.g. Agreed with client on 08 Dec" {...form.field('note')} />
        {rule.status === 'CONFIRMED' && (
          <Alert tone="warning">Changing the value moves this rule back to “Pending confirmation”. Calculations stop using it until it is confirmed again.</Alert>
        )}
      </div>
    </Modal>
  );
}

function HistoryModal({ rule, onClose }) {
  const { data, loading, error } = useApi(`/business-rules/${rule.id}/history`, { initial: [] });
  return (
    <Modal open size="lg" title={`History – ${rule.label}`} onClose={onClose}>
      {error && <Alert tone="danger">{error}</Alert>}
      <Table loading={loading} rows={data || []} columns={[
        { key: 'changed_at', label: 'When', render: (h) => formatDateTime(h.changed_at) },
        { key: 'action', label: 'Action', render: (h) => (h.action === 'CONFIRMED' ? 'Confirmed' : 'Value changed') },
        { key: 'values', label: 'Value', render: (h) => (h.action === 'UPDATED' ? `${h.old_value ?? '—'} → ${h.new_value}` : h.new_value) },
        { key: 'status', label: 'Status', render: (h) => <StatusBadge status={h.new_status} /> },
        { key: 'changed_by_name', label: 'By' },
        { key: 'note', label: 'Note', render: (h) => h.note || <span className="text-muted">—</span> },
      ]} />
    </Modal>
  );
}

export default function BusinessRulesPage() {
  const { data: rules, loading, error, reload } = useApi('/business-rules', { initial: [] });
  const toast = useToast();
  const [editing, setEditing] = useState(null);
  const [history, setHistory] = useState(null);
  const [confirming, setConfirming] = useState(null);
  const [busy, setBusy] = useState(false);

  const pending = (rules || []).filter((r) => r.status !== 'CONFIRMED');

  const confirm = async () => {
    setBusy(true);
    try {
      await api.patch(`/business-rules/${confirming.id}/confirm`, {});
      toast.success(`${confirming.label} confirmed`);
      setConfirming(null);
      reload();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const columns = [
    { key: 'label', label: 'Rule', render: (r) => <div><strong>{r.label}</strong><div className="text-xs text-muted mono">{r.rule_key}</div></div> },
    { key: 'description', label: 'Description', render: (r) => <span className="text-muted" style={{ whiteSpace: 'normal', display: 'block', minWidth: 220 }}>{r.description}</span> },
    { key: 'value', label: 'Current value', align: 'right', render: (r) => (r.value === null ? <span className="text-muted">Not set</span> : <strong>{r.value} {r.unit}</strong>) },
    { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
    { key: 'confirmed', label: 'Confirmed by', render: (r) => (r.confirmed_by_name ? <div>{r.confirmed_by_name}<div className="text-xs text-muted">{formatDateTime(r.confirmed_at)}</div></div> : <span className="text-muted">—</span>) },
    { key: 'updated_at', label: 'Last updated', render: (r) => <div>{formatDateTime(r.updated_at)}{r.updated_by_name && <div className="text-xs text-muted">{r.updated_by_name}</div>}</div> },
    {
      key: 'actions', label: '', align: 'right', render: (r) => (
        <RowActions>
          <IconButton icon={Pencil} label="Edit value" size="sm" onClick={() => setEditing(r)} />
          {r.status !== 'CONFIRMED' && <IconButton icon={ShieldCheck} label="Confirm rule" size="sm" disabled={r.value === null} onClick={() => setConfirming(r)} />}
          <IconButton icon={History} label="History" size="sm" onClick={() => setHistory(r)} />
        </RowActions>
      ),
    },
  ];

  return (
    <div className="page">
      <PageHeader module="Settings" title="Business Rules"
        description="Thresholds used by yield checks, FIFO and exceptions. Only confirmed rules are used by calculations."
        actions={<Button variant="outline" icon={RefreshCw} onClick={reload} loading={loading}>Refresh</Button>} />

      {!loading && pending.length > 0 && (
        <Alert tone="warning" title={`${pending.length} rule${pending.length > 1 ? 's are' : ' is'} not confirmed`}>
          Calculations will not use {pending.map((r) => r.label).join(', ')} and will show a warning instead of assuming a value.
          Enter the client-approved value, then confirm it.
        </Alert>
      )}
      {error && <Alert tone="danger">{error}</Alert>}

      <Card flush>
        <Table columns={columns} rows={rules || []} loading={loading} />
      </Card>

      {editing && <EditRuleModal rule={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
      {history && <HistoryModal rule={history} onClose={() => setHistory(null)} />}
      <ConfirmDialog
        open={!!confirming}
        title="Confirm business rule?"
        message={confirming && `${confirming.label} = ${confirming.value} ${confirming.unit}. Once confirmed, calculations will use this value. Your name and the time are recorded.`}
        confirmLabel="Confirm rule"
        loading={busy}
        onConfirm={confirm}
        onClose={() => setConfirming(null)}
      />
    </div>
  );
}
