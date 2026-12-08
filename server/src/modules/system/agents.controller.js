import { ok } from '../../utils/http.js';
import * as service from './agents.service.js';

// ---- agents
export async function listAgents(req, res) {
  ok(res, await service.listAgents());
}
export async function updateAgent(req, res) {
  const agent = await service.setAgentEnabled(req.params.id, req.body?.is_enabled, req.user);
  ok(res, agent, agent.is_enabled ? 'Agent enabled' : 'Agent disabled');
}

// ---- runs
export async function listRuns(req, res) {
  ok(res, await service.listRuns(req.query));
}
export async function getRun(req, res) {
  ok(res, await service.getRun(req.params.id));
}
export async function reviewRun(req, res) {
  ok(res, await service.reviewRun(req.params.id, req.body?.review_note, req.user), 'Review recorded');
}

// ---- alerts
export async function listAlerts(req, res) {
  ok(res, await service.listAlerts(req.query));
}
export async function alertFilters(req, res) {
  ok(res, await service.alertFilters());
}
export async function acknowledgeAlert(req, res) {
  ok(res, await service.acknowledgeAlert(req.params.id, req.user), 'Alert acknowledged');
}
export async function generateAlerts(req, res) {
  const result = await service.generateAlerts(req.user);
  ok(res, result, `Alert pass finished – ${result.created} new alert${result.created === 1 ? '' : 's'}`, 201);
}
