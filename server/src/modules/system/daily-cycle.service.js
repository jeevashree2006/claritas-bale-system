import { query } from '../../config/db.js';
import { ApiError } from '../../utils/http.js';
import { writeAudit } from '../audit/audit.service.js';
import { SYSTEM_ACTOR, auditActor, getBusinessRules } from '../bale-payments/shared/db-helpers.js';
import { runReportIntake } from '../documents/report-intake.service.js';
import { evaluateWarehouseModes, syncDowntimePauses } from '../inventory/downtime-modes.service.js';
import { runConversionCheck, runEscalations } from '../inventory/conversion-monitor.service.js';
import { runFifo } from '../bale-payments/fifo.service.js';
import { detectExceptions } from '../bale-payments/exceptions.service.js';
import { runPaymentPrep } from '../bale-payments/payment-prep.service.js';
import { runAnomalyAgent } from './anomaly.service.js';
import { generateAlerts } from './agents.service.js';
import { runVendorCommAgent } from '../purchases/vendor-messages.service.js';
import { runReportingAgent } from '../analytics/analytics.service.js';

/**
 * The daily cycle (PRD §5 "How it runs each day"). Each step runs on its own: a disabled agent or a
 * failing step is recorded and the cycle carries on. Agents never approve or release payments.
 */

const STEPS = [
  ['Report intake', () => runReportIntake()],
  ['Downtime and warehouse mode', async (a) => ({ ...(await syncDowntimePauses()), ...(await evaluateWarehouseModes(a)) })],
  ['Conversion check (yesterday)', async (a) => runConversionCheck({ actor: a, date: (await query("SELECT DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 1 DAY), '%Y-%m-%d') AS d"))[0].d })],
  ['Escalations', (a) => runEscalations({ actor: a })],
  ['FIFO allocation', (a) => runFifo({ user: a })],
  ['Exception check', (a) => detectExceptions(a)],
  ['Anomaly check', (a) => runAnomalyAgent(a)],
  ['Payment preparation', (a) => runPaymentPrep(a)],
  ['Alerts', (a) => generateAlerts(a)],
  ['Vendor message drafts', (a) => runVendorCommAgent(a)],
  ['Reports', () => runReportingAgent()],
];

const short = (v) => {
  if (v == null) return null;
  if (typeof v === 'string') return v;
  return v.summary || v.message || (v.run?.summary) || JSON.stringify(v).slice(0, 300);
};

let running = false;

export async function runDailyCycle(actor = SYSTEM_ACTOR) {
  if (running) throw new ApiError(409, 'The daily cycle is already running');
  running = true;
  const started = Date.now();
  const steps = [];
  try {
    for (const [name, fn] of STEPS) {
      const t = Date.now();
      try {
        const out = await fn(actor);
        steps.push({ step: name, status: 'OK', summary: short(out), ms: Date.now() - t });
      } catch (err) {
        const skipped = err.status === 409 || /disabled/i.test(err.message);
        steps.push({ step: name, status: skipped ? 'SKIPPED' : 'FAILED', summary: err.message, ms: Date.now() - t });
        if (!skipped) console.error(`[daily-cycle] ${name} failed:`, err.message);
      }
    }
  } finally {
    running = false;
  }
  const failed = steps.filter((s) => s.status === 'FAILED').length;
  const summary = `${steps.filter((s) => s.status === 'OK').length} step(s) done, ${steps.filter((s) => s.status === 'SKIPPED').length} skipped, ${failed} failed`;
  await writeAudit({ ...auditActor(actor), action: 'DAILY_CYCLE_RUN', entityType: 'agent_run', entityId: null, newValue: JSON.stringify({ summary, steps: steps.map((s) => `${s.step}: ${s.status}`) }) });
  return { summary, steps, ms: Date.now() - started };
}

/* ------------------------------------------------------------------ scheduler */

async function claim(job) {
  const r = await query(`INSERT IGNORE INTO job_runs (job, run_date, status) VALUES (?, CURDATE(), 'RUNNING')`, [job]);
  return r.affectedRows === 1;
}
async function finish(job, status, summary) {
  await query('UPDATE job_runs SET finished_at = NOW(), status = ?, summary = ? WHERE job = ? AND run_date = CURDATE()', [status, String(summary || '').slice(0, 500), job]);
}

async function tick() {
  const rules = await getBusinessRules();
  const hour = new Date().getHours();
  const cutoff = rules.CONVERSION_CUTOFF_HOUR?.value ?? null;
  const runHour = rules.DAILY_RUN_HOUR?.value ?? null;

  if (cutoff != null && hour >= cutoff && await claim('CONVERSION_CHECK')) {
    try { const r = await runConversionCheck({ actor: SYSTEM_ACTOR }); await finish('CONVERSION_CHECK', 'SUCCESS', r.summary); } catch (err) { await finish('CONVERSION_CHECK', 'FAILED', err.message); }
  }
  if (runHour != null && hour >= runHour && await claim('DAILY_CYCLE')) {
    try { const r = await runDailyCycle(SYSTEM_ACTOR); await finish('DAILY_CYCLE', 'SUCCESS', r.summary); } catch (err) { await finish('DAILY_CYCLE', 'FAILED', err.message); }
  }
  await runEscalations({ actor: SYSTEM_ACTOR }).catch(() => {});
}

/** Starts the in-process scheduler (SCHEDULER_ENABLED=false turns it off). Runs nothing until the hours are confirmed rules. */
export function startScheduler() {
  if (String(process.env.SCHEDULER_ENABLED ?? 'true').toLowerCase() === 'false') {
    console.log('[scheduler] disabled (SCHEDULER_ENABLED=false)');
    return;
  }
  const every = Math.max(1, Number(process.env.SCHEDULER_INTERVAL_MIN) || 5) * 60 * 1000;
  const safeTick = () => tick().catch((err) => console.error('[scheduler]', err.message));
  setTimeout(safeTick, 15000);
  setInterval(safeTick, every);
  console.log(`[scheduler] daily cycle checks every ${every / 60000} min (runs at the confirmed DAILY_RUN_HOUR)`);
}

export async function listJobRuns() {
  return query('SELECT id, job, DATE_FORMAT(run_date, \'%Y-%m-%d\') AS run_date, started_at, finished_at, status, summary FROM job_runs ORDER BY id DESC LIMIT 30');
}
