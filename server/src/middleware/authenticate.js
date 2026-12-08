import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { ApiError } from '../utils/http.js';

/** Verifies the Bearer token and attaches { id, name, email, role } to req.user. */
export function authenticate(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return next(new ApiError(401, 'Authentication required'));
  try {
    req.user = jwt.verify(token, env.jwt.secret);
    return next();
  } catch {
    return next(new ApiError(401, 'Session expired or invalid. Please sign in again.'));
  }
}
