import { ROLES } from '../../config/roles.js';
import { ok } from '../../utils/http.js';
import { securedRouter } from '../../utils/router.js';
import { parseId } from '../../utils/validate.js';
import * as svc from './bills.service.js';

// Purchases › Bills – Admin only. Bills are never deleted; edits are blocked once FIFO/payments use them.
const r = securedRouter([ROLES.ADMIN]);

r.get('/', async (req, res) => ok(res, await svc.listBills(req.query)));
r.get('/:id', async (req, res) => ok(res, await svc.getBillDetail(parseId(req.params.id))));
r.post('/', async (req, res) => ok(res, await svc.createBill(req.body, req), 'Bill created', 201));
r.put('/:id', async (req, res) => ok(res, await svc.updateBill(parseId(req.params.id), req.body, req), 'Bill updated'));
r.patch('/:id/rejected-quantity', async (req, res) => ok(res, await svc.updateRejectedQty(parseId(req.params.id), req.body, req), 'Rejected quantity updated'));

export default r.router;
