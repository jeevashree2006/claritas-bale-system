import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertAgentEnabled, createAlert, finishAgentRun, startAgentRun } from '../system/agent-activity.service.js';
import { AGENT } from '../bale-payments/shared/constants.js';
import { agentActor } from '../bale-payments/shared/db-helpers.js';
import { REPORT_TYPES } from './report-validators.js';
import { importReport, uploadReport } from './uploaded-reports.service.js';

/**
 * Report Intake agent (FR-1): picks up the daily Zoho exports without a person uploading them.
 * Zoho's scheduled e-mail exports are saved (by a mail rule or sync tool) into server/inbox.
 * Each CSV is typed from its header row, uploaded, validated and – if it passed – imported.
 * Files are moved to inbox/processed or inbox/failed so nothing is read twice.
 * Direct mailbox (IMAP) reading is not built: it needs the client's mailbox details (open question).
 */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../');
export const INBOX_DIR = process.env.REPORT_INBOX_DIR ? path.resolve(process.env.REPORT_INBOX_DIR) : path.join(ROOT, 'inbox');

const norm = (s) => String(s || '').replace(/^﻿/, '').trim().toLowerCase().replace(/\s+/g, '_');

/** Picks the report type whose columns all appear in the header row */
export function detectType(headerLine) {
  const cols = new Set(headerLine.split(',').map((c) => norm(c.replace(/^"|"$/g, ''))));
  const hits = Object.entries(REPORT_TYPES).filter(([, t]) => t.required.every((c) => cols.has(c)) && t.columns.filter((c) => cols.has(c)).length >= t.columns.length - 2);
  hits.sort((a, b) => b[1].columns.length - a[1].columns.length);
  return hits[0]?.[0] || null;
}

async function move(file, sub) {
  const dir = path.join(INBOX_DIR, sub);
  await fs.mkdir(dir, { recursive: true });
  const target = path.join(dir, `${new Date().toISOString().replace(/[:.]/g, '-')}_${path.basename(file)}`);
  await fs.rename(file, target);
}

export async function runReportIntake() {
  await assertAgentEnabled(AGENT.REPORT_INTAKE, 'report intake');
  await fs.mkdir(INBOX_DIR, { recursive: true });
  const entries = (await fs.readdir(INBOX_DIR, { withFileTypes: true })).filter((e) => e.isFile() && /\.csv$/i.test(e.name));
  const runId = await startAgentRun(AGENT.REPORT_INTAKE);
  const req = { user: agentActor('Report Intake Agent') };
  const done = [];
  const failed = [];
  try {
    for (const e of entries) {
      const full = path.join(INBOX_DIR, e.name);
      try {
        const buffer = await fs.readFile(full);
        const type = detectType(buffer.toString('utf8').split(/\r?\n/)[0]);
        if (!type) throw new Error('Columns do not match a purchase, conversion or quality report');
        const report = await uploadReport({ buffer, originalname: e.name, size: buffer.length }, { report_type: type }, req);
        let imported = 0;
        if (report.status !== 'VALIDATION_FAILED' && Number(report.valid_rows) > 0) imported = (await importReport(report.id, req)).imported_rows ?? 0;
        done.push({ file: e.name, type, reportId: report.id, status: report.status, imported: Number(imported) });
        await move(full, 'processed');
      } catch (err) {
        failed.push({ file: e.name, error: err.message });
        await createAlert({ agentRunId: runId, level: 'CRITICAL', alertType: 'REPORT_INTAKE_FAILED', targetRole: 'MANAGEMENT', message: `Report Intake could not load "${e.name}": ${err.message}. Nothing from it was loaded.` });
        await move(full, 'failed').catch(() => {});
      }
    }
    const summary = entries.length ? `${done.length} report(s) loaded, ${failed.length} failed` : 'Inbox empty – no new reports';
    await finishAgentRun(runId, { status: failed.length ? 'WARNING' : 'SUCCESS', tasksCompleted: done.length, summary });
    return { runId, inbox: INBOX_DIR, done, failed, summary };
  } catch (err) {
    await finishAgentRun(runId, { status: 'FAILED', errorMessage: err.message });
    throw err;
  }
}
