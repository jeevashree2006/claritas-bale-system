import { ok } from '../../utils/http.js';
import * as service from './exceptions.service.js';

export async function detect(req, res) {
  const summary = await service.detectExceptions(req.user);
  ok(res, summary, summary.created ? `${summary.created} new exception(s) raised` : 'No new exceptions');
}

export async function list(req, res) {
  ok(res, await service.listExceptions(req.query));
}

export async function detail(req, res) {
  ok(res, await service.getException(req.params.id));
}

export async function decide(req, res) {
  ok(res, await service.decideException(req.params.id, req.body, req.user), 'Decision recorded');
}
