import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { query } from '../../config/db.js';
import { env } from '../../config/env.js';
import { ApiError } from '../../utils/http.js';
import { writeAudit } from '../audit/audit.service.js';

const toPublicUser = (u) => ({ id: u.id, name: u.name, email: u.email, role: u.role_code, roleName: u.role_name });

async function findUserByEmail(email) {
  const rows = await query(
    `SELECT u.id, u.name, u.email, u.password_hash, u.is_active, u.token_version, r.code AS role_code, r.name AS role_name
       FROM users u JOIN roles r ON r.id = u.role_id
      WHERE u.email = ? LIMIT 1`,
    [email],
  );
  return rows[0] || null;
}

export async function login(email, password) {
  const user = await findUserByEmail(email.trim().toLowerCase());
  // Same message for unknown email and wrong password – do not reveal which one failed
  if (!user || !(await bcrypt.compare(password, user.password_hash))) throw new ApiError(401, 'Invalid email or password');
  if (!user.is_active) throw new ApiError(403, 'This account is deactivated. Contact the administrator.');

  await query('UPDATE users SET last_login_at = NOW() WHERE id = ?', [user.id]);
  const publicUser = toPublicUser(user);
  // tv = token version; sign-out bumps users.token_version so this token stops working
  const token = jwt.sign({ ...publicUser, tv: user.token_version }, env.jwt.secret, { expiresIn: env.jwt.expiresIn });
  await writeAudit({ actorType: 'USER', actorId: user.id, actorName: user.name, action: 'USER_LOGIN', entityType: 'user', entityId: user.id });
  return { token, user: publicUser };
}

export async function getProfile(userId) {
  const rows = await query(
    `SELECT u.id, u.name, u.email, u.is_active, r.code AS role_code, r.name AS role_name
       FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = ? LIMIT 1`,
    [userId],
  );
  if (!rows[0] || !rows[0].is_active) throw new ApiError(401, 'Account not available');
  return toPublicUser(rows[0]);
}

/** Ends every session of this user: tokens signed with the old version are refused by authenticate(). */
export async function revokeSessions(userId) {
  await query('UPDATE users SET token_version = token_version + 1 WHERE id = ?', [userId]);
}
