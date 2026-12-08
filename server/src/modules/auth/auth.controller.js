import { ok, ApiError } from '../../utils/http.js';
import { writeAudit } from '../audit/audit.service.js';
import * as authService from './auth.service.js';
import { assertLoginAllowed, recordLoginFailure, clearLoginFailures } from './login-throttle.js';

export async function login(req, res) {
  const { email, password } = req.body || {};
  if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
    throw new ApiError(400, 'Email and password are required');
  }
  assertLoginAllowed(req, res, email);
  try {
    const result = await authService.login(email, password);
    clearLoginFailures(req, email);
    ok(res, result, 'Signed in');
  } catch (err) {
    if (err?.status === 401) recordLoginFailure(req, email);
    throw err;
  }
}

export async function me(req, res) {
  ok(res, await authService.getProfile(req.user.id));
}

export async function logout(req, res) {
  await authService.revokeSessions(req.user.id);
  await writeAudit({ actorType: 'USER', actorId: req.user.id, actorName: req.user.name, action: 'USER_LOGOUT', entityType: 'user', entityId: req.user.id });
  ok(res, null, 'Signed out');
}
