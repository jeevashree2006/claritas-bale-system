import { ok } from '../../utils/http.js';
import * as service from './approvals.service.js';

export async function meta(req, res) {
  ok(res, await service.getMeta());
}

export async function list(req, res) {
  ok(res, await service.listPending(req.query));
}

export async function history(req, res) {
  ok(res, await service.listHistory(req.query));
}

export async function detail(req, res) {
  ok(res, await service.getPayment(req.params.paymentId));
}

export async function decide(req, res) {
  ok(res, await service.decidePayment(req.params.paymentId, req.body, req.user), 'Decision recorded');
}
