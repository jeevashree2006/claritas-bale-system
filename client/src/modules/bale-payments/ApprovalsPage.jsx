import { useCallback, useEffect, useState } from 'react';
import { CirclePause, ListChecks, RefreshCw, ScanSearch, ShieldAlert, Wallet } from 'lucide-react';
import { Alert, Badge, Button, Card, KpiCard, PageHeader, Tabs } from '../../ui-kit';
import { useAuth } from '../../context/AuthContext';
import { getErrorMessage } from '../../services/api';
import PaymentApprovalsTab from './approvals/PaymentApprovalsTab';
import ExceptionsTab from './approvals/ExceptionsTab';
import HistoryTab from './approvals/HistoryTab';
import NettingTab from './approvals/NettingTab';
import DetectResult from './approvals/DetectResult';
import { detectExceptions, getMeta, preparePayments } from './approvals/approvalsApi';
import { exceptionTypeLabel } from './shared/labels';
import './shared/shared.css';
import './approvals/approvals.css';

/**
 * Bale Payments › Approvals (owner: Jeeva). Four tabs on one screen:
 *  Payment approvals – FIFO / exception / small-lot / purchase-based payments awaiting approve full / partial / hold / reject
 *  Exceptions        – rule-based cases raised by the Exceptions agent (block FIFO + approval)
 *  Netting           – BR-9 proposals to net uncovered advances against the vendor's next bills
 *  Decision history  – every decision with approver, time, reason and amount
 * "Prepare payments" runs Payment Prep (BR-6 small lots, BR-8 purchase-based lines, BR-9 netting proposals).
 * MD sees everything read-only (no decision buttons, no detection).
 */
export default function ApprovalsPage() {
  const { readOnly } = useAuth();
  const [tab, setTab] = useState('payments');
  const [meta, setMeta] = useState({ warehouses: [], counts: null, exceptionRules: [] });
  const [metaError, setMetaError] = useState(null);
  const [metaLoading, setMetaLoading] = useState(true);
  const [detecting, setDetecting] = useState(false);
  const [detectResult, setDetectResult] = useState(null);
  const [preparing, setPreparing] = useState(false);
  const [toast, setToast] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);

  const loadMeta = useCallback(async () => {
    setMetaLoading(true);
    try {
      setMeta(await getMeta());
      setMetaError(null);
    } catch (err) {
      setMetaError(getErrorMessage(err));
    } finally {
      setMetaLoading(false);
    }
  }, []);
  useEffect(() => { loadMeta(); }, [loadMeta]);

  useEffect(() => {
    if (!toast) return undefined;
    const t = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(t);
  }, [toast]);

  const onChanged = useCallback(() => { loadMeta(); setReloadKey((k) => k + 1); }, [loadMeta]);

  const runDetect = async () => {
    setDetecting(true);
    setToast(null);
    try {
      const res = await detectExceptions();
      setDetectResult(res.data);
      setToast({ tone: res.data.created ? 'warning' : 'success', text: res.message });
      setTab('exceptions');
      onChanged();
    } catch (err) {
      setToast({ tone: 'danger', text: getErrorMessage(err) });
    } finally {
      setDetecting(false);
    }
  };

  const runPrepare = async () => {
    setPreparing(true);
    setToast(null);
    try {
      const res = await preparePayments();
      const lines = (res.data.smallLots?.created?.length || 0) + (res.data.purchaseBased?.created?.length || 0);
      const proposals = res.data.netting?.proposed?.length || 0;
      setToast({
        tone: lines || proposals ? 'success' : 'info',
        text: `Payment Prep finished: ${res.message}. New lines wait in Payment approvals${proposals ? '; netting proposals wait in the Netting tab' : ''}.`,
      });
      if (proposals && !lines) setTab('netting');
      else if (lines) setTab('payments');
      onChanged();
    } catch (err) {
      setToast({ tone: 'danger', text: getErrorMessage(err) });
    } finally {
      setPreparing(false);
    }
  };

  const c = meta.counts;
  const unconfigured = meta.exceptionRules.filter((r) => !r.configured);
  const fmt = (v) => (c ? String(v ?? 0) : '—');

  return (
    <div className="page">
      <PageHeader
        module="Bale Payments"
        title="Approvals"
        description="Decide payments, rule-based exceptions and netting proposals. Every hold, partial approval and rejection needs a reason."
        badge={readOnly ? <Badge tone="info" dot>Read-only</Badge> : null}
        actions={(
          <>
            <Button variant="outline" icon={RefreshCw} onClick={onChanged} loading={metaLoading && !!c}>Refresh</Button>
            {!readOnly && <Button variant="outline" icon={ListChecks} onClick={runPrepare} loading={preparing}
              title="Prepare small-lot (BR-6) and purchase-based (BR-8) payment lines for approval, and propose netting (BR-9)">Prepare payments</Button>}
            {!readOnly && <Button icon={ScanSearch} onClick={runDetect} loading={detecting}>Detect exceptions</Button>}
          </>
        )}
      />

      {toast && <Alert tone={toast.tone} onClose={() => setToast(null)}>{toast.text}</Alert>}
      {metaError && <Alert tone="danger" title="Could not load summary" action={<Button size="sm" variant="outline" onClick={loadMeta}>Retry</Button>}>{metaError}</Alert>}

      <div className="grid grid--kpi">
        <KpiCard label="Awaiting approval" value={fmt(c?.pending_payments)} icon={Wallet} tone="warning" loading={metaLoading && !c} />
        <KpiCard label="Payments on hold" value={fmt(c?.on_hold_payments)} icon={CirclePause} tone="info" loading={metaLoading && !c} />
        <KpiCard label="Open exceptions" value={fmt(c?.open_exceptions)} icon={ShieldAlert} tone="danger" loading={metaLoading && !c} hint="Block FIFO and approval" />
        <KpiCard label="Exceptions on hold" value={fmt(c?.on_hold_exceptions)} icon={CirclePause} tone="secondary" loading={metaLoading && !c} />
      </div>

      {unconfigured.length > 0 && !detectResult && (
        <Alert tone="info" title="Some exception checks are not configured">
          {unconfigured.map((r) => `${exceptionTypeLabel(r.type).toLowerCase()} (${r.rules.filter((x) => x.value == null).map((x) => x.key).join(', ')})`).join('; ')}
          {' '}– these checks are skipped until a value is set in Business rules.
        </Alert>
      )}

      <DetectResult result={detectResult} onClose={() => setDetectResult(null)} />

      <Card flush>
        <div className="apr-tabs">
          <Tabs
            value={tab}
            onChange={setTab}
            tabs={[
              { value: 'payments', label: 'Payment approvals', count: c ? Number(c.pending_payments) + Number(c.on_hold_payments) : undefined },
              { value: 'exceptions', label: 'Exceptions', count: c ? Number(c.open_exceptions) + Number(c.on_hold_exceptions) : undefined },
              { value: 'netting', label: 'Netting' },
              { value: 'history', label: 'Decision history' },
            ]}
          />
        </div>
        {tab === 'payments' && <PaymentApprovalsTab readOnly={readOnly} warehouses={meta.warehouses} onChanged={loadMeta} onToast={setToast} reloadKey={reloadKey} />}
        {tab === 'exceptions' && <ExceptionsTab readOnly={readOnly} warehouses={meta.warehouses} onChanged={loadMeta} onToast={setToast} reloadKey={reloadKey} />}
        {tab === 'netting' && <NettingTab readOnly={readOnly} onChanged={loadMeta} onToast={setToast} reloadKey={reloadKey} />}
        {tab === 'history' && <HistoryTab reloadKey={reloadKey} />}
      </Card>
    </div>
  );
}
