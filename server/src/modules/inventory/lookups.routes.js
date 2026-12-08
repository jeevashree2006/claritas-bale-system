import { ROLES } from '../../config/roles.js';
import { ok } from '../../utils/http.js';
import { securedRouter } from '../../utils/router.js';
import * as svc from './warehouses.service.js';

// Dropdown data (active warehouses, grades, machines, vendors) and the grade list. Readable by both roles.
const r = securedRouter([ROLES.ADMIN, ROLES.MD]);

r.get('/', async (req, res) => ok(res, await svc.lookups()));
r.get('/grades', async (req, res) => ok(res, await svc.listGrades()));

export default r.router;
