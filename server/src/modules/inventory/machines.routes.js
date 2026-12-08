import { ROLES } from '../../config/roles.js';
import { ok } from '../../utils/http.js';
import { securedRouter } from '../../utils/router.js';
import { parseId } from '../../utils/validate.js';
import * as svc from './warehouses.service.js';

// Inventory › Machines – Admin only.
const r = securedRouter([ROLES.ADMIN]);

r.get('/', async (req, res) => ok(res, await svc.listMachines(req.query)));
r.get('/:id', async (req, res) => ok(res, await svc.getMachine(parseId(req.params.id))));
r.post('/', async (req, res) => ok(res, await svc.createMachine(req.body, req), 'Machine created', 201));
r.put('/:id', async (req, res) => ok(res, await svc.updateMachine(parseId(req.params.id), req.body, req), 'Machine updated'));
r.patch('/:id/status', async (req, res) => ok(res, await svc.setMachineStatus(parseId(req.params.id), req.body, req), 'Status updated'));

export default r.router;
