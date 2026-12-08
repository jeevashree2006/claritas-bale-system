import { ROLES } from '../../config/roles.js';
import { ok } from '../../utils/http.js';
import { securedRouter } from '../../utils/router.js';
import { parseId } from '../../utils/validate.js';
import * as svc from './vendors.service.js';
import { listBills } from './bills.service.js';

// Purchases › Vendors – Admin only. No DELETE: vendors are deactivated instead.
const r = securedRouter([ROLES.ADMIN]);

r.get('/', async (req, res) => ok(res, await svc.listVendors(req.query)));
r.get('/:id', async (req, res) => ok(res, await svc.getVendor(parseId(req.params.id))));
r.get('/:id/bills', async (req, res) => ok(res, await listBills({ ...req.query, vendor_id: parseId(req.params.id) })));
r.post('/', async (req, res) => ok(res, await svc.createVendor(req.body, req), 'Vendor created', 201));
r.put('/:id', async (req, res) => ok(res, await svc.updateVendor(parseId(req.params.id), req.body, req), 'Vendor updated'));
r.patch('/:id/status', async (req, res) => ok(res, await svc.setVendorStatus(parseId(req.params.id), req.body, req), 'Status updated'));

export default r.router;
