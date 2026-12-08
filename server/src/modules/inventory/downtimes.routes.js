import { ROLES } from '../../config/roles.js';
import { ok } from '../../utils/http.js';
import { securedRouter } from '../../utils/router.js';
import { parseId } from '../../utils/validate.js';
import * as svc from './downtimes.service.js';

// Inventory › Machine Downtime – Admin only. Never changes bills or payments.
const r = securedRouter([ROLES.ADMIN]);

r.get('/', async (req, res) => ok(res, await svc.listDowntimes(req.query)));
r.get('/:id', async (req, res) => ok(res, await svc.getDowntime(parseId(req.params.id))));
r.post('/', async (req, res) => ok(res, await svc.declareDowntime(req.body, req), 'Downtime declared', 201));
r.put('/:id', async (req, res) => ok(res, await svc.updateDowntime(parseId(req.params.id), req.body, req), 'Downtime updated'));
r.patch('/:id/resolve', async (req, res) => ok(res, await svc.resolveDowntime(parseId(req.params.id), req.body, req), 'Downtime resolved'));

export default r.router;
