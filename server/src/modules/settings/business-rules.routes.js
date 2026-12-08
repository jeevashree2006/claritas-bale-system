import { ROLES } from '../../config/roles.js';
import { ok } from '../../utils/http.js';
import { securedRouter } from '../../utils/router.js';
import { parseId } from '../../utils/validate.js';
import * as svc from './business-rules.service.js';

// Settings › Business Rules – Admin only.
const r = securedRouter([ROLES.ADMIN]);

r.get('/', async (req, res) => ok(res, await svc.listRules()));
r.get('/:id', async (req, res) => ok(res, await svc.getRule(parseId(req.params.id))));
r.get('/:id/history', async (req, res) => ok(res, await svc.getRuleHistory(parseId(req.params.id))));
r.put('/:id', async (req, res) => ok(res, await svc.updateRule(parseId(req.params.id), req.body, req), 'Rule updated – confirm it to make it active'));
r.patch('/:id/confirm', async (req, res) => ok(res, await svc.confirmRule(parseId(req.params.id), req.body, req), 'Rule confirmed'));

export default r.router;
