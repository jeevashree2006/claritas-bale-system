import { useState } from 'react';
import { FilePlus2, RefreshCw } from 'lucide-react';
import { Alert, Button, Card, Input, PageHeader, Tabs } from '../../ui-kit';
import { useAuth } from '../../context/AuthContext';
import useApi from '../../hooks/useApi';
import api, { getErrorMessage } from '../../services/api';
import PendingBalesReport from './PendingBalesReport';
import WeeklySummaryReport from './WeeklySummaryReport';
import VendorYieldReport from './VendorYieldReport';
import SavedReports from './SavedReports';
import './reports.css';

const TABS = [
  { value: 'pending', label: 'Pending bales (daily)' },
  { value: 'weekly', label: 'Weekly summary' },
  { value: 'yield', label: 'Vendor yield (monthly)' },
  { value: 'saved', label: 'Saved reports' },
];

/** Local YYYY-MM-DD (not UTC) so "today" matches the user's calendar. */
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/**
 * Documents › Reports – read-only for ADMIN and MD.
 * Live tabs call /analytics/*; Saved reports shows snapshots stored by the Reporting agent.
 * Admin can "Generate now" to store today's snapshots immediately.
 */
export default function ReportsPage() {
  const { readOnly } = useAuth();
  const [tab, setTab] = useState('pending');
  const [weekTo, setWeekTo] = useState(today);
  const [month, setMonth] = useState(() => today().slice(0, 7));
  const [flash, setFlash] = useState(null); // { tone, text }
  const [generating, setGenerating] = useState(false);

  const pending = useApi(tab === 'pending' ? '/analytics/pending-bales' : null);
  const weekly = useApi(tab === 'weekly' && weekTo ? `/analytics/weekly?to=${encodeURIComponent(weekTo)}` : null);
  const yieldReport = useApi(tab === 'yield' && month ? `/analytics/vendor-yield?month=${encodeURIComponent(month)}` : null);
  const saved = useApi(tab === 'saved' ? '/analytics/generated' : null);

  const current = { pending, weekly, yield: yieldReport, saved }[tab];

  const generate = async () => {
    setGenerating(true);
    setFlash(null);
    try {
      const res = await api.post('/analytics/generate', null, { timeout: 60000 });
      setFlash({ tone: 'success', text: res.data.message || 'Reports generated.' });
      setTab('saved');
      saved.reload();
    } catch (err) {
      setFlash({ tone: 'danger', text: getErrorMessage(err) });
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div className="page">
      <PageHeader
        module="Documents"
        title="Reports"
        description="Daily pending bales, the weekly summary and monthly vendor yield – live, or as saved snapshots."
        actions={(
          <>
            <Button variant="outline" icon={RefreshCw} onClick={current.reload} loading={current.loading}>Refresh</Button>
            {!readOnly && <Button icon={FilePlus2} onClick={generate} loading={generating}>Generate now</Button>}
          </>
        )}
      />

      {flash && <Alert tone={flash.tone} onClose={() => setFlash(null)}>{flash.text}</Alert>}

      <Card flush>
        <div className="rp-tabs">
          <Tabs tabs={TABS} value={tab} onChange={setTab} />
        </div>
        <div className="rp-body">
          {tab !== 'saved' && current.error && (
            <Alert tone="danger" title="Could not load this report" action={<Button size="sm" variant="outline" onClick={current.reload}>Retry</Button>}>
              {current.error}
            </Alert>
          )}

          {tab === 'pending' && !pending.error && <PendingBalesReport data={pending.data} loading={pending.loading} />}

          {tab === 'weekly' && (
            <>
              <div className="rp-controls">
                <div className="rp-controls__fields">
                  <Input label="Week ending" type="date" value={weekTo} max={today()} onChange={(e) => setWeekTo(e.target.value)} />
                </div>
              </div>
              {!weekly.error && <WeeklySummaryReport data={weekly.data} loading={weekly.loading} />}
            </>
          )}

          {tab === 'yield' && (
            <>
              <div className="rp-controls">
                <div className="rp-controls__fields">
                  <Input label="Month" type="month" value={month} max={today().slice(0, 7)} onChange={(e) => setMonth(e.target.value)} />
                </div>
              </div>
              {!yieldReport.error && <VendorYieldReport data={yieldReport.data} loading={yieldReport.loading} />}
            </>
          )}

          {tab === 'saved' && <SavedReports list={saved} />}
        </div>
      </Card>
    </div>
  );
}
