import { ROLES } from '../../config/roles.js';
import { ok } from '../../utils/http.js';
import { securedRouter } from '../../utils/router.js';
import { parseId } from '../../utils/validate.js';
import * as svc from './users.service.js';

// Settings › Users – Admin only. password_hash is never returned.
const r = securedRouter([ROLES.ADMIN]);

r.get('/', async (req, res) => ok(res, await svc.listUsers(req.query)));
r.get('/roles', async (req, res) => ok(res, await svc.listRoles()));
r.get('/:id', async (req, res) => ok(res, await svc.getUser(parseId(req.params.id))));
r.post('/', async (req, res) => ok(res, await svc.createUser(req.body, req), 'User created', 201));
r.put('/:id', async (req, res) => ok(res, await svc.updateUser(parseId(req.params.id), req.body, req), 'User updated'));
r.patch('/:id/status', async (req, res) => ok(res, await svc.setUserStatus(parseId(req.params.id), req.body, req), 'Status updated'));
r.post('/:id/reset-password', async (req, res) => {
  await svc.resetPassword(parseId(req.params.id), req.body, req);
  ok(res, null, 'Password reset');
});

export default r.router;
