import { ROLES } from '../../config/roles.js';
import { ok } from '../../utils/http.js';
import { securedRouter } from '../../utils/router.js';
import { parseId } from '../../utils/validate.js';
import * as svc from './warehouses.service.js';

// Inventory › Warehouses (+ stock by grade) – Admin only.
const r = securedRouter([ROLES.ADMIN]);

r.get('/', async (req, res) => ok(res, await svc.listWarehouses(req.query)));
r.get('/stock', async (req, res) => ok(res, await svc.stockByGrade(req.query)));
r.get('/:id', async (req, res) => ok(res, await svc.getWarehouse(parseId(req.params.id))));
r.post('/', async (req, res) => ok(res, await svc.createWarehouse(req.body, req), 'Warehouse created', 201));
r.put('/:id', async (req, res) => ok(res, await svc.updateWarehouse(parseId(req.params.id), req.body, req), 'Warehouse updated'));
r.patch('/:id/status', async (req, res) => ok(res, await svc.setWarehouseStatus(parseId(req.params.id), req.body, req), 'Status updated'));

export default r.router;
