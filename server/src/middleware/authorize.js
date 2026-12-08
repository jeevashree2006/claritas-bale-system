import { ApiError } from '../utils/http.js';

/**
 * Role guard. Usage: router.get('/', authenticate, authorize(ROLES.ADMIN), handler)
 * Access is enforced here on the server – the client menu only mirrors it.
 */
export const authorize = (...allowedRoles) => (req, res, next) => {
  if (!req.user) return next(new ApiError(401, 'Authentication required'));
  if (!allowedRoles.includes(req.user.role)) {
    return next(new ApiError(403, `Your role (${req.user.role}) cannot access this resource`));
  }
  return next();
};
