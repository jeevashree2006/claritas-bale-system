import { CalendarX, Download, Layers, CirclePause, Receipt, Send, ShieldAlert, Warehouse } from 'lucide-react';
import { Button, Card, EmptyState, KpiCard, Table } from '../../ui-kit';
import exportCsv from '../bale-payments/shared/exportCsv';
import { formatDate, formatINR, formatKg, formatNumber, humanize } from '../bale-payments/shared/format';
import './reports.css';

const plural = (n, word) => `${formatNumber(n)} ${word}${Number(n) === 1 ? '' : 's'}`;

/** Weekly summary: KPIs, exceptions by type and kg per warehouse. `data` is a GET /analytics/weekly payload. */
export default function WeeklySummaryReport({ data, loading }) {
  const ready = !loading && !!data;
  const exceptions = (data?.exceptions || []).map((e) => ({ ...e, id: e.type }));
  const warehouses = (data?.byWarehouse || []).map((w) => ({ ...w, id: w.code }));
  const period = data ? `${data.from}_${data.to}` : 'week';
  const openTotal = exceptions.reduce((s, e) => s + Number(e.stillOpen || 0), 0);

  return (
    <>
      {data && <p className="rp-meta">Week {formatDate(data.from)} – {formatDate(data.to)}</p>}
      <div className="grid grid--kpi">
        <KpiCard label="Bought" value={ready ? formatINR(data.bought?.value) : null} icon={Receipt} tone="primary" loading={!ready}
          hint={ready ? `${plural(data.bought?.bills, 'bill')} · ${formatKg(data.bought?.kg)}` : ' '} />
        <KpiCard label="Baled" value={ready ? formatKg(data.baled?.kg) : null} icon={Layers} tone="secondary" loading={!ready}
          hint={ready ? `${formatNumber(data.baled?.entries)} ${Number(data.baled?.entries) === 1 ? 'entry' : 'entries'}` : ' '} />
        <KpiCard label="Released" value={ready ? formatINR(data.released?.amount) : null} icon={Send} tone="success" loading={!ready}
          hint={ready ? plural(data.released?.payments, 'payment') : ' '} />
        <KpiCard label="On hold now" value={ready ? formatINR(data.onHoldNow?.amount) : null} icon={CirclePause} tone="warning" loading={!ready}
          hint={ready ? plural(data.onHoldNow?.payments, 'payment') : ' '} />
        <KpiCard label="Exceptions still open" value={ready ? formatNumber(openTotal) : null} icon={ShieldAlert} tone="danger" loading={!ready}
          hint={ready ? `${formatNumber(exceptions.reduce((s, e) => s + Number(e.raised || 0), 0))} raised this week` : ' '} />
        <KpiCard label="Missed conversions" value={ready ? plural(data.missedConversions?.days, 'day') : null} icon={CalendarX} tone="info" loading={!ready}
          hint={ready ? `${formatNumber(data.missedConversions?.resolved)} resolved` : ' '} />
      </div>

      <div className="grid grid--2">
        <Card
          title="Exceptions raised"
          subtitle="By type, and how many are still open"
          actions={(
            <Button variant="outline" size="sm" icon={Download} disabled={!exceptions.length}
              onClick={() => exportCsv(`weekly-exceptions-${period}.csv`, exceptions, [
                { key: 'type', label: 'Type' }, { key: 'raised', label: 'Raised' }, { key: 'stillOpen', label: 'Still open' },
              ])}>
              CSV
            </Button>
          )}
          className="rp-card"
          flush
        >
          <Table
            loading={loading}
            rows={exceptions}
            empty={<EmptyState icon={ShieldAlert} title="No exceptions this week" compact />}
            columns={[
              { key: 'type', label: 'Type', render: (r) => humanize(r.type) },
              { key: 'raised', label: 'Raised', align: 'right', render: (r) => <span className="mo-num">{formatNumber(r.raised)}</span> },
              { key: 'stillOpen', label: 'Still open', align: 'right', render: (r) => <span className={`mo-num ${r.stillOpen ? 'rp-over' : ''}`}>{formatNumber(r.stillOpen)}</span> },
            ]}
          />
        </Card>

        <Card
          title="By warehouse"
          subtitle="Kg bought vs kg baled this week"
          actions={(
            <Button variant="outline" size="sm" icon={Download} disabled={!warehouses.length}
              onClick={() => exportCsv(`weekly-warehouses-${period}.csv`, warehouses, [
                { key: 'code', label: 'Warehouse' }, { key: 'bought_kg', label: 'Bought kg' }, { key: 'baled_kg', label: 'Baled kg' },
              ])}>
              CSV
            </Button>
          )}
          className="rp-card"
          flush
        >
          <Table
            loading={loading}
            rows={warehouses}
            empty={<EmptyState icon={Warehouse} title="No warehouse activity" compact />}
            columns={[
              { key: 'code', label: 'Warehouse', render: (r) => <strong>{r.code}</strong> },
              { key: 'bought_kg', label: 'Bought kg', align: 'right', render: (r) => <span className="mo-num">{formatNumber(r.bought_kg)}</span> },
              { key: 'baled_kg', label: 'Baled kg', align: 'right', render: (r) => <span className="mo-num">{formatNumber(r.baled_kg)}</span> },
            ]}
          />
        </Card>
      </div>
    </>
  );
}
