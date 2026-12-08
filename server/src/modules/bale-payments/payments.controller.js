import { ok, ApiError } from '../../utils/http.js';
import * as service from './payments.service.js';

const parseId = (raw) => {
  const id = parseInt(raw, 10);
  if (!Number.isInteger(id) || id <= 0 || String(id) !== String(raw)) throw new ApiError(400, 'Invalid payment id');
  return id;
};

export async function list(req, res) {
  ok(res, await service.listPayments(req.query));
}

export async function exportCsv(req, res) {
  const data = await service.exportPayments(req.query);
  ok(res, data, data.truncated ? `Export limited to the first ${data.cap} rows – narrow the filters` : 'OK');
}

export async function filters(req, res) {
  ok(res, { warehouses: await service.listWarehouses() });
}

export async function detail(req, res) {
  ok(res, await service.getPayment(parseId(req.params.id)));
}

export async function release(req, res) {
  const payment = await service.releasePayment(parseId(req.params.id), req.user);
  ok(res, payment, `${payment.payment_ref} released to Finance`);
}

export async function releaseBatch(req, res) {
  const result = await service.releaseBatch(req.body?.ids, req.user);
  const msg = `${result.released.length} released${result.skipped.length ? `, ${result.skipped.length} skipped` : ''}`;
  ok(res, result, msg);
}

export async function markPaid(req, res) {
  const { zohoPaymentRef, paidAt } = req.body || {};
  const payment = await service.markPaid(parseId(req.params.id), { zohoPaymentRef, paidAt }, req.user);
  ok(res, payment, `${payment.payment_ref} marked paid`);
}
