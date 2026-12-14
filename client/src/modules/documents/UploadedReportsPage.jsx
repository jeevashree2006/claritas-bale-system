import { useRef, useState } from 'react';
import { Upload, Download, Eye, RefreshCw, DatabaseZap, FileText } from 'lucide-react';
import {
  Alert, Button, Card, ConfirmDialog, DetailList, IconButton, Modal, PageHeader, Pagination, Select, Table, Tabs, useToast,
} from '../../ui-kit';
import ListToolbar from '../../components/ListToolbar';
import RowActions from '../../components/RowActions';
import StatusBadge, { statusLabel } from '../../components/StatusBadge';
import usePagedList from '../../hooks/usePagedList';
import useApi from '../../hooks/useApi';
import api, { getErrorMessage } from '../../services/api';
import { downloadFile } from '../../services/download';
import { formatDateTime } from '../../utils/format';
import './UploadedReportsPage.css';

const TYPE_OPTIONS = [
  { value: 'PURCHASE', label: 'Purchase bills' },
  { value: 'CONVERSION', label: 'Conversions (assemblies)' },
  { value: 'QUALITY', label: 'Quality report (deductions)' },
];
const TYPE_LABEL = { PURCHASE: 'Purchase bills', CONVERSION: 'Conversions', QUALITY: 'Quality report' };
const TYPE_COLUMNS = {
  PURCHASE: ['bill_no', 'bill_date', 'vendor_code', 'warehouse_code', 'grade_code', 'received_qty', 'rejected_qty', 'rate_per_kg'],
  CONVERSION: ['conversion_no', 'conversion_date', 'warehouse_code', 'machine_code', 'grade_code', 'loose_qty', 'baled_qty'],
  QUALITY: ['bill_no', 'vendor_code', 'grade_code', 'inferior_flag', 'deduction_pct', 'remarks'],
};
// Zoho Books bill export: show the Zoho columns that are used
const ZOHO_BILL_COLUMNS = ['bill_number', 'bill_date', 'bill_status', 'vendor_name', 'warehouse_name', 'item_name', 'quantity', 'rate', 'account'];
const IMPORT_EFFECT = {
  PURCHASE: 'purchase bill(s) will be created',
  CONVERSION: 'conversion(s) will be created as Pending verification',
  QUALITY: 'bill(s) will get their quality deduction and inferior flag; payment lines not yet approved are recalculated',
};
const REPORT_STATUSES = ['UPLOADED', 'VALIDATION_FAILED', 'VALIDATED', 'PARTIALLY_PROCESSED', 'PROCESSED'].map((s) => ({ value: s, label: statusLabel(s) }));
const ROW_TABS = ['', 'VALID', 'INVALID', 'DUPLICATE', 'SKIPPED', 'IMPORTED'].map((s) => ({ value: s, label: s ? statusLabel(s) : 'All rows' }));

function UploadPanel({ onUploaded }) {
  const toast = useToast();
  const fileRef = useRef(null);
  const [type, setType] = useState('PURCHASE');
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const upload = async () => {
    setError('');
    if (!file) { setError('Choose a CSV file first'); return; }
    const body = new FormData();
    body.append('report_type', type);
    body.append('file', file);
    setBusy(true);
    try {
      const res = await api.post('/uploaded-reports/upload', body, { timeout: 0 }) /* no time limit for large files */;
      const r = res.data.data;
      toast.success(`${r.file_name}: ${r.valid_rows} valid, ${r.invalid_rows} invalid, ${r.duplicate_rows} duplicate${r.skipped_rows ? `, ${r.skipped_rows} skipped` : ''}`);
      setFile(null);
      if (fileRef.current) fileRef.current.value = '';
      onUploaded(r);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const template = async (t) => {
    try { await downloadFile(`/uploaded-reports/templates/${t}`, `${t.toLowerCase()}-template.csv`); } catch (err) { toast.error(getErrorMessage(err)); }
  };

  return (
    <Card title="Upload a report" subtitle="CSV only, any size. Rows are validated first; nothing is saved until you import.">
      <div className="stack">
        {error && <Alert tone="danger" onClose={() => setError('')}>{error}</Alert>}
        <div className="upload-row">
          <Select label="Report type" options={TYPE_OPTIONS} value={type} onChange={(e) => setType(e.target.value)} />
          <div className="field">
            <span className="field__label">CSV file</span>
            <label className="file-pick">
              <input ref={fileRef} type="file" accept=".csv,text/csv" onChange={(e) => setFile(e.target.files?.[0] || null)} />
              <FileText size={16} />
              <span>{file ? `${file.name} (${Math.ceil(file.size / 1024)} KB)` : 'Choose file…'}</span>
            </label>
          </div>
          <Button icon={Upload} onClick={upload} loading={busy}>Upload & validate</Button>
        </div>
        <p className="text-xs text-muted">
          Purchase bills: upload the Zoho Books bill export (Purchases › Bills › Export) as-is, or use the template. Templates:{' '}
          <button type="button" className="link-btn" onClick={() => template('PURCHASE')}>purchase bills</button>{' · '}
          <button type="button" className="link-btn" onClick={() => template('CONVERSION')}>conversions</button>{' · '}
          <button type="button" className="link-btn" onClick={() => template('QUALITY')}>quality report</button>
          . Quality rows match an existing bill by bill_no + vendor_code; deduction_pct is a percentage, inferior_flag Y/N. Dates as YYYY-MM-DD or DD-MM-YYYY. Vendors, warehouses, machines and grades are matched by code.
        </p>
      </div>
    </Card>
  );
}

function ReportDetailModal({ id, onClose, onChanged }) {
  const { data: r, loading, error, reload } = useApi(`/uploaded-reports/${id}`);
  const rows = usePagedList(`/uploaded-reports/${id}/rows`, { status: '' }, { pageSize: 25 });
  const toast = useToast();
  const [busy, setBusy] = useState('');
  const [confirmImport, setConfirmImport] = useState(false);

  const act = async (what) => {
    setBusy(what);
    try {
      const res = await api.post(`/uploaded-reports/${id}/${what}`, null, { timeout: 0 });
      const d = res.data.data;
      toast.success(what === 'import' ? `Imported ${d.imported_rows} row(s)` : `Validation: ${d.valid_rows} valid, ${d.invalid_rows} invalid, ${d.duplicate_rows} duplicate${d.skipped_rows ? `, ${d.skipped_rows} skipped` : ''}`);
      setConfirmImport(false);
      reload();
      rows.reload();
      onChanged();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy('');
    }
  };

  const done = r && ['PROCESSED', 'PARTIALLY_PROCESSED'].includes(r.status);
  const columns = (r?.source_format === 'ZOHO_BOOKS_BILLS' ? ZOHO_BILL_COLUMNS : TYPE_COLUMNS[r?.type] || TYPE_COLUMNS.PURCHASE).map((k) => ({ key: k, label: k.replace(/_/g, ' '), render: (row) => row.raw_data?.[k] || <span className="text-muted">—</span> }));

  return (
    <Modal open size="lg" title={r ? r.file_name : 'Report'} onClose={onClose}
      footer={r && (
        <>
          <Button variant="outline" icon={Download} onClick={() => downloadFile(`/uploaded-reports/${id}/file`, r.file_name).catch((e) => toast.error(getErrorMessage(e)))}>Original file</Button>
          {!done && <Button variant="outline" icon={RefreshCw} loading={busy === 'validate'} onClick={() => act('validate')}>Re-validate</Button>}
          {r.status === 'VALIDATED' && <Button icon={DatabaseZap} onClick={() => setConfirmImport(true)}>Import {r.valid_rows} valid row(s)</Button>}
        </>
      )}>
      {error && <Alert tone="danger">{error}</Alert>}
      {loading && !r ? <p className="text-muted">Loading…</p> : r && (
        <div className="stack">
          {r.validation_note && <Alert tone={r.status === 'VALIDATION_FAILED' ? 'danger' : 'info'}>{r.validation_note}</Alert>}
          {r.status === 'VALIDATED' && (r.invalid_rows > 0 || r.duplicate_rows > 0) && (
            <Alert tone="warning">Only the {r.valid_rows} valid row(s) will be imported. Fix the others in the file and upload it again, or fix the master data (e.g. add the missing vendor) and re-validate.</Alert>
          )}
          <DetailList columns={3} items={[
            { label: 'Status', value: <StatusBadge status={r.status} /> },
            { label: 'Type', value: TYPE_LABEL[r.type] || r.report_type },
            { label: 'Uploaded', value: `${formatDateTime(r.uploaded_at)} by ${r.uploaded_by_name || '—'}` },
            { label: 'Rows', value: r.total_rows },
            { label: 'Valid / invalid / duplicate / skipped', value: <span><b className="text-success">{r.valid_rows}</b> / <b className="text-danger">{r.invalid_rows}</b> / <b className="text-warning">{r.duplicate_rows}</b> / <b>{r.skipped_rows || 0}</b></span> },
            ...(r.source_format === 'ZOHO_BOOKS_BILLS' ? [{ label: 'Format', value: 'Zoho Books bill export' }] : []),
            { label: 'Imported', value: done ? `${r.imported_rows} on ${formatDateTime(r.processed_at)}` : 'Not yet' },
          ]} />
          <Card flush>
            <div style={{ padding: '0 var(--space-4)' }}>
              <Tabs tabs={ROW_TABS} value={rows.filters.status} onChange={(v) => rows.setFilter('status', v)} />
            </div>
            <Table rows={rows.items} loading={rows.loading} columns={[
              { key: 'row_no', label: 'Row', align: 'right' },
              { key: 'status', label: 'Result', render: (row) => <StatusBadge status={row.status} /> },
              ...columns,
              { key: 'errors', label: 'Problems', render: (row) => (row.errors.length ? <ul className="row-errors">{row.errors.map((e) => <li key={e}>{e}</li>)}</ul> : <span className="text-muted">—</span>) },
            ]} empty={<p className="text-muted" style={{ padding: 'var(--space-6)', textAlign: 'center' }}>No rows in this view.</p>} />
            <Pagination {...rows.pagination} />
          </Card>
        </div>
      )}
      <ConfirmDialog
        open={confirmImport}
        title="Import valid rows?"
        message={r && `${r.valid_rows} ${IMPORT_EFFECT[r.type] || IMPORT_EFFECT.PURCHASE}. Rows are re-checked first, and everything is saved in one transaction – if anything fails, nothing is saved. A report can only be imported once.`}
        confirmLabel="Import"
        loading={busy === 'import'}
        onConfirm={() => act('import')}
        onClose={() => setConfirmImport(false)}
      />
    </Modal>
  );
}

export default function UploadedReportsPage() {
  const list = usePagedList('/uploaded-reports', { type: '', status: '' });
  const [viewing, setViewing] = useState(null);

  const columns = [
    { key: 'file_name', label: 'File', render: (r) => <strong>{r.file_name}</strong> },
    { key: 'type', label: 'Type', render: (r) => TYPE_LABEL[r.type] || r.report_type },
    { key: 'uploaded_at', label: 'Uploaded', render: (r) => <div>{formatDateTime(r.uploaded_at)}<div className="text-xs text-muted">{r.uploaded_by_name}</div></div> },
    { key: 'total_rows', label: 'Rows', align: 'right' },
    { key: 'valid_rows', label: 'Valid', align: 'right', render: (r) => <span className="text-success">{r.valid_rows}</span> },
    { key: 'invalid_rows', label: 'Invalid', align: 'right', render: (r) => (r.invalid_rows ? <span className="text-danger">{r.invalid_rows}</span> : 0) },
    { key: 'duplicate_rows', label: 'Duplicate', align: 'right', render: (r) => (r.duplicate_rows ? <span className="text-warning">{r.duplicate_rows}</span> : 0) },
    { key: 'imported_rows', label: 'Imported', align: 'right' },
    { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
    { key: 'actions', label: '', align: 'right', render: (r) => <RowActions><IconButton icon={Eye} label="Review" size="sm" onClick={() => setViewing(r.id)} /></RowActions> },
  ];

  return (
    <div className="page">
      <PageHeader module="Documents" title="Uploaded Reports"
        description="Purchase, conversion and quality reports: upload, review validation errors, then import only the valid rows." />
      <UploadPanel onUploaded={(r) => { list.reload(); setViewing(r.id); }} />
      <Card flush>
        <ListToolbar list={list} searchPlaceholder="Search file name…" filters={[
          { key: 'type', placeholder: 'All types', options: TYPE_OPTIONS },
          { key: 'status', placeholder: 'Any status', options: REPORT_STATUSES },
        ]} />
        {list.error && <div style={{ padding: 'var(--space-4)' }}><Alert tone="danger">{list.error}</Alert></div>}
        <Table columns={columns} rows={list.items} loading={list.loading} onRowClick={(r) => setViewing(r.id)} />
        <Pagination {...list.pagination} />
      </Card>
      {viewing && <ReportDetailModal id={viewing} onClose={() => setViewing(null)} onChanged={list.reload} />}
    </div>
  );
}
