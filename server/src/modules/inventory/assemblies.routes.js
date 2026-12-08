import { ROLES } from '../../config/roles.js';
import { ok } from '../../utils/http.js';
import { securedRouter } from '../../utils/router.js';
import { parseId } from '../../utils/validate.js';
import * as svc from './assemblies.service.js';

// Inventory › Assemblies (loose material → bales). Mounted at /api/assemblies and /api/conversions.
const r = securedRouter([ROLES.ADMIN]);

r.get('/', async (req, res) => ok(res, await svc.listConversions(req.query)));
r.get('/:id', async (req, res) => ok(res, await svc.getConversionDetail(parseId(req.params.id))));
r.post('/', async (req, res) => ok(res, await svc.createConversion(req.body, req), 'Conversion recorded and submitted for verification', 201));
r.put('/:id', async (req, res) => ok(res, await svc.updateConversion(parseId(req.params.id), req.body, req), 'Conversion updated'));
r.patch('/:id/verify', async (req, res) => ok(res, await svc.verifyConversion(parseId(req.params.id), req.body, req), 'Conversion verified'));
r.patch('/:id/flag', async (req, res) => ok(res, await svc.flagConversion(parseId(req.params.id), req.body, req), 'Conversion flagged for review'));

export default r.router;
