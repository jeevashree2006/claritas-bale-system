import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { asyncHandler } from './http.js';

/**
 * Router where every route is authenticated and limited to `roles`,
 * and every handler is wrapped in asyncHandler.
 *   const r = securedRouter([ROLES.ADMIN]);
 *   r.get('/', async (req, res) => ok(res, …));
 */
export function securedRouter(roles) {
  const router = Router();
  router.use(authenticate, authorize(...roles));
  const wrap = (method) => (path, ...handlers) => router[method](path, ...handlers.map((h) => (h.length >= 4 ? h : asyncHandler(h))));
  return {
    router,
    get: wrap('get'),
    post: wrap('post'),
    put: wrap('put'),
    patch: wrap('patch'),
    delete: wrap('delete'),
    use: (...args) => router.use(...args),
  };
}

/** Actor fields for writeAudit from the signed-in user. */
export const actor = (req) => ({ actorType: 'USER', actorId: req.user.id, actorName: req.user.name });
