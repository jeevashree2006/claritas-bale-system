import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Bot, Copy, Eye, Save, CircleCheck, Send, Trash2 } from 'lucide-react';
import {
  Alert, Badge, Button, Card, ConfirmDialog, DetailList, IconButton, Input, Modal, PageHeader, Pagination, Select, Table, Tabs, Textarea, useToast,
} from '../../ui-kit';
import RowActions from '../../components/RowActions';
import StatusBadge, { statusLabel } from '../../components/StatusBadge';
import useApi from '../../hooks/useApi';
import useLookups from '../../hooks/useLookups';
import { useAuth } from '../../context/AuthContext';
import api, { getErrorMessage } from '../../services/api';
import { formatDateTime } from '../../utils/format';
import '../../components/ListToolbar.css';

const PAGE_SIZE = 20;
const STATUS_TABS = ['', 'DRAFT', 'APPROVED', 'SENT', 'DISCARDED'].map((s) => ({ value: s, label: s ? statusLabel(s) : 'All' }));
const KIND_LABEL = { PAYMENT: 'Payment advice', PENDING: 'Pending material', STATUS: 'Status answer' };
const KIND_TONE = { PAYMENT: 'success', PENDING: 'warning', STATUS: 'info' };
const KIND_OPTIONS = Object.entries(KIND_LABEL).map(([value, label]) => ({ value, label }));

function MessageModal({ id, onClose, onChanged }) {
  const { data: m, loading, error, reload } = useApi(`/vendor-messages/${id}`);
  const { readOnly } = useAuth();
  const toast = useToast();
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState('');
  const [confirm, setConfirm] = useState(null);

  useEffect(() => {
    if (m) { setSubject(m.subject || ''); setBody(m.body || ''); }
  }, [m]);

  const editable = m?.status === 'DRAFT' && !readOnly;
  const dirty = !!m && (subject !== m.subject || body !== m.body);

  const patch = async (action, extra = {}) => {
    setBusy(action);
    try {
      // Unsaved edits are saved before approving, so the approved text is what's on screen
      if (action === 'APPROVE' && dirty) await api.patch(`/vendor-messages/${id}`, { action: 'EDIT', subject, body });
      await api.patch(`/vendor-messages/${id}`, { action, ...extra });
      toast.success({ EDIT: 'Changes saved', APPROVE: 'Message approved', SENT: 'Marked as sent', DISCARD: 'Message discarded' }[action]);
      setConfirm(null);
      reload();
      onChanged();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy('');
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`${subject}\n\n${body}`);
      toast.success('Message copied – paste it into WhatsApp, SMS or email');
    } catch {
      toast.error('Could not copy. Select the text and copy it manually.');
    }
  };

  return (
    <Modal open size="lg" title={m ? `${KIND_LABEL[m.kind] || m.kind} – ${m.vendor_name}` : 'Vendor message'} onClose={onClose}
      footer={m && (
        <>
          <Button variant="outline" icon={Copy} onClick={copy}>Copy text</Button>
          {!readOnly && ['DRAFT', 'APPROVED'].includes(m.status) && (
            <Button variant="outline" icon={Trash2} onClick={() => setConfirm('DISCARD')}>Discard</Button>
          )}
          {editable && <Button variant="outline" icon={Save} disabled={!dirty} loading={busy === 'EDIT'} onClick={() => patch('EDIT', { subject, body })}>Save changes</Button>}
          {editable && <Button icon={CircleCheck} loading={busy === 'APPROVE'} onClick={() => patch('APPROVE')}>Approve</Button>}
          {!readOnly && m.status === 'APPROVED' && <Button icon={Send} onClick={() => setConfirm('SENT')}>Mark as sent</Button>}
        </>
      )}>
      {error && <Alert tone="danger">{error}</Alert>}
      {loading && !m ? <p className="text-muted">Loading…</p> : m && (
        <div className="stack">
          <DetailList columns={3} items={[
            { label: 'Status', value: <StatusBadge status={m.status} /> },
            { label: 'Kind', value: <Badge tone={KIND_TONE[m.kind] || 'neutral'}>{KIND_LABEL[m.kind] || m.kind}</Badge> },
            { label: 'Vendor', value: `${m.vendor_code} – ${m.vendor_name}` },
            { label: 'Phone', value: m.phone },
            { label: 'Email', value: m.email },
            { label: 'Drafted', value: formatDateTime(m.drafted_at) },
            { label: m.status === 'SENT' ? 'Approved / sent by' : 'Decided by', value: m.decided_by_name && `${m.decided_by_name}, ${formatDateTime(m.decided_at)}` },
            { label: 'Sent', value: m.sent_at ? formatDateTime(m.sent_at) : 'Not sent' },
          ]} />
          {m.status === 'DRAFT' && <Alert tone="info">Drafted by the Vendor Communication agent. Check the figures, edit if needed, then approve.</Alert>}
          {m.status === 'APPROVED' && <Alert tone="warning">Approved but not sent. Copy the text, send it to the vendor yourself (WhatsApp / SMS / email), then mark it as sent.</Alert>}
          <Input label="Subject" value={subject} onChange={(e) => setSubject(e.target.value)} disabled={!editable} maxLength={200} />
          <Textarea label="Message" rows={14} value={body} onChange={(e) => setBody(e.target.value)} disabled={!editable}
            hint={editable ? 'Editable while the message is a draft.' : 'Locked – only drafts can be edited.'} />
        </div>
      )}
      <ConfirmDialog
        open={!!confirm}
        title={confirm === 'SENT' ? 'Mark as sent?' : 'Discard message?'}
        message={confirm === 'SENT'
          ? 'Confirm that you have sent this message to the vendor yourself. The system does not send it.'
          : 'The draft is kept for the record but will not be sent. The agent can draft a fresh one on its next run.'}
        confirmLabel={confirm === 'SENT' ? 'Mark as sent' : 'Discard'}
        tone={confirm === 'SENT' ? 'primary' : 'danger'}
        loading={busy === confirm}
        onConfirm={() => patch(confirm)}
        onClose={() => setConfirm(null)}
      />
    </Modal>
  );
}

export default function VendorMessagesPage() {
  const { readOnly } = useAuth();
  const lookups = useLookups();
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const [filters, setFilters] = useState({ status: '', kind: '', vendorId: '' });
  const [page, setPage] = useState(1);
  const [running, setRunning] = useState(false);
  const viewing = searchParams.get('open');

  const qs = new URLSearchParams(Object.entries({ ...filters, page, pageSize: PAGE_SIZE }).filter(([, v]) => v !== '')).toString();
  const { data, loading, error, reload } = useApi(`/vendor-messages?${qs}`, { initial: { rows: [], total: 0 } });
  const rows = data?.rows || [];
  const total = data?.total || 0;

  const setFilter = (k, v) => { setFilters((f) => ({ ...f, [k]: v })); setPage(1); };
  const open = (id) => setSearchParams(id ? { open: String(id) } : {});

  const runAgent = async () => {
    setRunning(true);
    try {
      const res = await api.post('/vendor-messages/draft', {}, { timeout: 120000 });
      toast.success(res.data.message || 'Drafts updated');
      setFilter('status', 'DRAFT');
      reload();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setRunning(false);
    }
  };

  const columns = [
    { key: 'vendor_name', label: 'Vendor', render: (m) => <div><strong>{m.vendor_name}</strong><div className="text-xs text-muted">{m.vendor_code}{m.phone ? ` · ${m.phone}` : ''}</div></div> },
    { key: 'kind', label: 'Kind', render: (m) => <Badge tone={KIND_TONE[m.kind] || 'neutral'}>{KIND_LABEL[m.kind] || m.kind}</Badge> },
    { key: 'subject', label: 'Subject', render: (m) => <span style={{ whiteSpace: 'normal' }}>{m.subject}</span> },
    { key: 'status', label: 'Status', render: (m) => <StatusBadge status={m.status} /> },
    { key: 'updated_at', label: 'Updated', render: (m) => <div>{formatDateTime(m.updated_at || m.drafted_at)}{m.decided_by_name && <div className="text-xs text-muted">{m.decided_by_name}</div>}</div> },
    { key: 'actions', label: '', align: 'right', render: (m) => <RowActions><IconButton icon={Eye} label="Open" size="sm" onClick={() => open(m.id)} /></RowActions> },
  ];

  return (
    <div className="page">
      <PageHeader module="Purchases" title="Vendor Messages"
        description="Payment advice, pending-material notes and status answers drafted for vendors."
        actions={!readOnly && <Button icon={Bot} loading={running} onClick={runAgent}>Run drafting agent</Button>} />
      <Alert tone="info" title="Nothing is sent automatically">
        The Vendor Communication agent only drafts messages. A person reviews and edits each draft, approves it, sends it to the vendor
        themselves (copy the text into WhatsApp, SMS or email), and then marks it as sent here.
      </Alert>
      <Card flush>
        <div style={{ padding: '0 var(--space-4)' }}>
          <Tabs tabs={STATUS_TABS} value={filters.status} onChange={(v) => setFilter('status', v)} />
        </div>
        <div className="list-toolbar">
          <Select className="list-toolbar__filter" aria-label="All kinds" placeholder="All kinds" options={KIND_OPTIONS}
            value={filters.kind} onChange={(e) => setFilter('kind', e.target.value)} />
          <Select className="list-toolbar__filter" aria-label="All vendors" placeholder="All vendors" options={lookups.vendorOptions}
            value={filters.vendorId} onChange={(e) => setFilter('vendorId', e.target.value)} />
        </div>
        {error && <div style={{ padding: 'var(--space-4)' }}><Alert tone="danger">{error}</Alert></div>}
        <Table columns={columns} rows={rows} loading={loading} onRowClick={(m) => open(m.id)}
          empty={<p className="text-muted" style={{ padding: 'var(--space-6)', textAlign: 'center' }}>No messages in this view.</p>} />
        <Pagination page={page} pageSize={PAGE_SIZE} total={total} totalPages={Math.max(1, Math.ceil(total / PAGE_SIZE))} onChange={setPage} />
      </Card>
      {viewing && <MessageModal id={viewing} onClose={() => open(null)} onChanged={reload} />}
    </div>
  );
}
