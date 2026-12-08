import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { query } from '../config/db.js';
import { ApiError } from '../utils/http.js';

/**
 * Verifies the Bearer token and attaches { id, name, email, role } to req.user.
 * The user row is re-checked on every request so that a deactivated user, or a
 * token from before sign-out (users.token_version bumped), stops working at once.
 * The role is taken from the database, not from the token.
 */
export async function authenticate(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return next(new ApiError(401, 'Authentication required'));

  let payload;
  try {
    payload = jwt.verify(token, env.jwt.secret);
  } catch {
    return next(new ApiError(401, 'Session expired or invalid. Please sign in again.'));
  }

  try {
    const rows = await query(
      `SELECT u.id, u.name, u.email, u.is_active, u.token_version, r.code AS role
         FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = ? LIMIT 1`,
      [payload.id],
    );
    const user = rows[0];
    if (!user || !user.is_active) return next(new ApiError(401, 'This account is no longer active. Please contact the administrator.'));
    if (Number(payload.tv ?? 0) !== Number(user.token_version)) {
      return next(new ApiError(401, 'Your session has ended. Please sign in again.'));
    }
    req.user = { id: user.id, name: user.name, email: user.email, role: user.role };
    return next();
  } catch (err) {
    return next(err);
  }
}
