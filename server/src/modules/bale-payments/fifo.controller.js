import { ok, ApiError } from '../../utils/http.js';
import { parsePaging } from './shared/db-helpers.js';
import * as fifoService from './fifo.service.js';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Optional positive integer id from query/body; throws 400 when present but invalid. */
function optionalId(value, label) {
  if (value === undefined || value === null || value === '') return null;
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) throw new ApiError(400, `${label} must be a valid id`);
  return n;
}

function optionalDate(value, label) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || !DATE_RE.test(value) || Number.isNaN(Date.parse(value))) {
    throw new ApiError(400, `${label} must be a date (YYYY-MM-DD)`);
  }
  return value;
}

export async function run(req, res) {
  const body = req.body || {};
  const warehouseId = optionalId(body.warehouseId, 'Warehouse');
  const gradeId = optionalId(body.gradeId, 'Grade');
  const result = await fifoService.runFifo({ user: req.user, warehouseId, gradeId });
  ok(res, result, result.message, 201);
}

export async function list(req, res) {
  const { status } = req.query;
  if (status && !fifoService.RUN_STATUSES.includes(status)) throw new ApiError(400, 'Unknown run status');
  const from = optionalDate(req.query.from, 'From date');
  const to = optionalDate(req.query.to, 'To date');
  if (from && to && from > to) throw new ApiError(400, 'From date must be on or before To date');
  ok(res, await fifoService.listRuns({ status: status || null, from, to }, parsePaging(req.query)));
}

export async function detail(req, res) {
  const id = optionalId(req.params.id, 'Run');
  ok(res, await fifoService.getRun(id));
}

export async function allocations(req, res) {
  const filters = {
    warehouseId: optionalId(req.query.warehouseId, 'Warehouse'),
    gradeId: optionalId(req.query.gradeId, 'Grade'),
    runId: optionalId(req.query.runId, 'Run'),
    vendor: typeof req.query.vendor === 'string' && req.query.vendor.trim() ? req.query.vendor.trim().slice(0, 100) : null,
  };
  // Larger pages allowed so the screen can export all lines to CSV
  ok(res, await fifoService.listAllocations(filters, parsePaging(req.query, { maxSize: 5000 })));
}

export async function preview(req, res) {
  ok(res, await fifoService.getPreview());
}
