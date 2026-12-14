import { Fragment, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Printer, MessageSquare, ChevronRight, ChevronDown, Receipt, Boxes, Hourglass, Wallet, CircleCheck, CirclePause, Scale,
} from 'lucide-react';
import { Alert, Button, Card, DetailList, EmptyState, Input, KpiCard, PageHeader, Select, Table, useToast } from '../../ui-kit';
import StatusBadge from '../../components/StatusBadge';
import useApi from '../../hooks/useApi';
import { useAuth } from '../../context/AuthContext';
import api, { getErrorMessage } from '../../services/api';
import { formatDate, formatINR, formatKg, formatPct } from '../../utils/format';
import './VendorStatementPage.css';

const BASIS_LABEL = { FIFO: 'FIFO (baled)', EXCEPTION: 'Exception', SMALL_LOT: 'Small lot', PURCHASE_BASED: 'Purchase based', ZOHO_DIRECT: 'Paid directly in Zoho' };

/** Vendor list for the dropdown: full list for Admin (incl. inactive), active vendors from /lookups otherwise. */
function useVendorOptions() {
  const [options, setOptions] = useState([]);
  useEffect(() => {
    let alive = true;
    const toOpt = (id, code, name, inactive) => ({ value: String(id), label: `${code} – ${name}${inactive ? ' (inactive)' : ''}` });
    api.get('/vendors', { params: { pageSize: 200 } })
      .then((res) => res.data.data.items.map((v) => toOpt(v.id, v.vendor_code, v.name, v.status === 'INACTIVE')))
      .catch(() => api.get('/lookups').then((res) => (res.data.data.vendors || []).map((v) => toOpt(v.id, v.code, v.name))))
      .then((opts) => { if (alive) setOptions(opts); })
      .catch(() => {});
    return () => { alive = false; };
  }, []);
  return options;
}

function PaymentLines({ payments }) {
  if (!payments?.length) return <p className="text-xs text-muted">No payment lines for this bill yet.</p>;
  return (
    <table className="vs-payments">
      <thead>
        <tr><th>Payment</th><th>Basis</th><th className="num">Qty</th><th className="num">Payable</th><th>Status</th><th>Reason</th></tr>
      </thead>
      <tbody>
        {payments.map((p) => (
          <tr key={p.id || p.payment_ref}>
            <td className="mono">{p.payment_ref}</td>
            <td>{BASIS_LABEL[p.basis] || p.basis}</td>
            <td className="num">{formatKg(p.qty)}</td>
            <td className="num">
              {formatINR(p.payable)}
              {(Number(p.quality_deduction) > 0 || Number(p.netted_amount) > 0) && (
                <div className="text-xs text-muted">
                  {Number(p.quality_deduction) > 0 && <>quality −{formatINR(p.quality_deduction)} </>}
                  {Number(p.netted_amount) > 0 && <>netted −{formatINR(p.netted_amount)}</>}
                </div>
              )}
            </td>
            <td><StatusBadge status={p.status} />{p.paid_at && <div className="text-xs text-muted">{formatDate(p.paid_at)}</div>}</td>
            <td className="vs-wrap">{p.reason || <span className="text-muted">—</span>}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function BillsTable({ bills }) {
  const [open, setOpen] = useState({});
  const toggle = (id) => setOpen((o) => ({ ...o, [id]: !o[id] }));
  if (!bills.length) return <EmptyState icon={Receipt} title="No bills" description="This vendor has no purchase bills in the selected period." compact />;
  return (
    <div className="table-wrap">
      <table className="table vs-bills">
        <thead>
          <tr>
            <th aria-label="Expand" />
            <th>Bill #</th>
            <th>Date</th>
            <th>Wh / grade</th>
            <th style={{ textAlign: 'right' }}>Accepted</th>
            <th style={{ textAlign: 'right' }}>Baled</th>
            <th style={{ textAlign: 'right' }}>Waiting</th>
            <th style={{ textAlign: 'right' }}>Paid / released</th>
            <th style={{ textAlign: 'right' }}>Pending</th>
            <th>Status &amp; why</th>
          </tr>
        </thead>
        <tbody>
          {bills.map((b) => {
            const pending = Number(b.approved || 0) + Number(b.pendingApproval || 0) + Number(b.onHold || 0);
            const isOpen = !!open[b.id];
            return (
              <Fragment key={b.id}>
                <tr className="table__row--click" onClick={() => toggle(b.id)}>
                  <td>{isOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}</td>
                  <td><strong>{b.billNo}</strong><div className="text-xs text-muted">{b.payments?.length || 0} payment line(s)</div></td>
                  <td>{formatDate(b.billDate)}</td>
                  <td>{b.warehouse_code}<div className="text-xs text-muted">{b.grade_code}</div></td>
                  <td style={{ textAlign: 'right' }}>
                    {formatKg(b.acceptedKg)}
                    <div className="text-xs text-muted">@ {formatINR(b.ratePerKg)}/kg{b.qualityDeductionPct > 0 ? ` · −${formatPct(b.qualityDeductionPct)}` : ''}</div>
                  </td>
                  <td style={{ textAlign: 'right' }}>{formatKg(b.baledKg)}{Number(b.toleranceKg) > 0 && <div className="text-xs text-muted">+{formatKg(b.toleranceKg)} tolerance</div>}</td>
                  <td style={{ textAlign: 'right' }}>
                    {Number(b.waitingKg) > 0 ? <span className="text-warning">{formatKg(b.waitingKg)}</span> : formatKg(0)}
                    {Number(b.waitingKg) > 0 && <div className="text-xs text-muted">day {b.waitDays}{b.pausedDays ? ` (${b.pausedDays} paused)` : ''}</div>}
                  </td>
                  <td style={{ textAlign: 'right' }}>{formatINR(Number(b.paid || 0) + Number(b.released || 0))}</td>
                  <td style={{ textAlign: 'right' }}>{pending > 0 ? formatINR(pending) : <span className="text-muted">—</span>}</td>
                  <td className="vs-why"><StatusBadge status={b.status} /><div className="text-xs">{b.why}</div></td>
                </tr>
                {isOpen && (
                  <tr className="vs-expand">
                    <td />
                    <td colSpan={9}><PaymentLines payments={b.payments} /></td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export default function VendorStatementPage() {
  const vendorOptions = useVendorOptions();
  const { readOnly } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [vendorId, setVendorId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [drafting, setDrafting] = useState(false);

  const qs = new URLSearchParams(Object.entries({ from, to }).filter(([, v]) => v)).toString();
  const { data: st, loading, error } = useApi(vendorId ? `/vendor-statements/${vendorId}${qs ? `?${qs}` : ''}` : null);
  const t = st?.totals;
  const busy = loading && !!vendorId;

  const draftReply = async () => {
    setDrafting(true);
    try {
      const res = await api.post(`/vendor-messages/status/${vendorId}`);
      toast.success(res.data.message || 'Status answer drafted');
      navigate(`/purchases/vendor-messages?open=${res.data.data.id}`);
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setDrafting(false);
    }
  };

  return (
    <div className="page vendor-statement">
      <PageHeader module="Purchases" title="Vendor Statement"
        description="Per vendor: what was bought, what was baled, what is paid, what is pending – and why."
        actions={st && (
          <>
            <Button variant="outline" icon={Printer} onClick={() => window.print()}>Print</Button>
            {!readOnly && <Button icon={MessageSquare} loading={drafting} onClick={draftReply}>Draft status reply</Button>}
          </>
        )} />

      <Card className="vs-filters">
        <div className="vs-filter-row">
          <Select label="Vendor" placeholder="Select vendor" options={vendorOptions} value={vendorId} onChange={(e) => setVendorId(e.target.value)} />
          <Input label="Bills from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          <Input label="Bills to" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
      </Card>

      {error && <Alert tone="danger">{error}</Alert>}

      {!vendorId ? (
        <Card><EmptyState icon={Receipt} title="Choose a vendor" description="The statement lists every bill with its quantities, payments and the reason for its status." /></Card>
      ) : (st || busy) && (
        <>
          {st && (
            <Card className="vs-head">
              <DetailList columns={3} items={[
                { label: 'Vendor', value: <strong>{st.vendor.vendor_code} – {st.vendor.name}</strong> },
                { label: 'Contact', value: [st.vendor.contact_person, st.vendor.phone, st.vendor.email].filter(Boolean).join(' · ') },
                { label: 'Period', value: st.from || st.to ? `${st.from ? formatDate(st.from) : 'start'} – ${st.to ? formatDate(st.to) : 'today'}` : 'All bills' },
                { label: 'Status', value: <StatusBadge status={st.vendor.status} /> },
                { label: 'Generated', value: st.generatedAt ? new Date(st.generatedAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '—' },
              ]} />
            </Card>
          )}

          <div className="grid grid--kpi">
            <KpiCard label="Bought" value={formatKg(t?.acceptedKg)} hint={t && `${t.bills} bill(s) · ${formatINR(t.billValue)}`} icon={Receipt} tone="primary" loading={busy && !t} />
            <KpiCard label="Baled" value={formatKg(t?.baledKg)} icon={Boxes} tone="info" loading={busy && !t} />
            <KpiCard label="Waiting to be baled" value={formatKg(t?.waitingKg)} icon={Hourglass} tone="warning" loading={busy && !t} />
            <KpiCard label="Paid / released" value={t && formatINR(t.paid + t.released)} hint={t && `Paid ${formatINR(t.paid)} · released ${formatINR(t.released)}`} icon={CircleCheck} tone="success" loading={busy && !t} />
            <KpiCard label="Approved / awaiting" value={t && formatINR(t.approved + t.pendingApproval)} hint={t && `Approved ${formatINR(t.approved)} · awaiting ${formatINR(t.pendingApproval)}`} icon={Wallet} tone="secondary" loading={busy && !t} />
            <KpiCard label="On hold" value={formatINR(t?.onHold)} icon={CirclePause} tone="danger" loading={busy && !t} />
            <KpiCard label="Not yet paid" value={formatINR(t?.notYetPaid)} hint="Bill value − paid − released" icon={Wallet} tone="warning" loading={busy && !t} />
            <KpiCard label="Netting balance" value={formatINR(t?.nettingBalance)} hint="Advance still to recover" icon={Scale} tone="info" loading={busy && !t} />
          </div>

          <Card title="Bills" subtitle="Click a bill to see its payment lines, basis and reason." flush>
            {busy && !st ? <p className="text-muted" style={{ padding: 'var(--space-4)' }}>Loading…</p> : <BillsTable bills={st?.bills || []} />}
          </Card>

          {st && st.nettings?.length > 0 && (
            <Card title="Nettings" subtitle="Advance payments recovered against later bills." flush>
              <Table rows={st.nettings} columns={[
                { key: 'netting_no', label: 'Netting', render: (n) => <span className="mono">{n.netting_no}</span> },
                { key: 'bill_id', label: 'Bill', render: (n) => st.bills.find((b) => b.id === n.bill_id)?.billNo || (n.bill_id ? `#${n.bill_id}` : '—') },
                { key: 'qty', label: 'Qty', align: 'right', render: (n) => formatKg(n.qty) },
                { key: 'amount', label: 'Amount', align: 'right', render: (n) => formatINR(n.amount) },
                { key: 'applied_amount', label: 'Recovered', align: 'right', render: (n) => formatINR(n.applied_amount) },
                { key: 'status', label: 'Status', render: (n) => <StatusBadge status={n.status} /> },
                { key: 'reason', label: 'Reason', render: (n) => <span className="vs-wrap">{n.reason || '—'}</span> },
                { key: 'proposed_at', label: 'Proposed', render: (n) => formatDate(n.proposed_at) },
              ]} />
            </Card>
          )}
        </>
      )}
    </div>
  );
}
