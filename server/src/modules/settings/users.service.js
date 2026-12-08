import bcrypt from 'bcryptjs';
import { query } from '../../config/db.js';
import { ApiError } from '../../utils/http.js';
import { addSearch, pagedQuery, parsePaging, parseSort } from '../../utils/paging.js';
import { validate } from '../../utils/validate.js';
import { writeAudit } from '../audit/audit.service.js';
import { ROLES } from '../../config/roles.js';

const PASSWORD_RULE = {
  type: 'string', required: true, min: 8, max: 72, label: 'Password',
  pattern: /^(?=.*[A-Za-z])(?=.*\d).+$/, patternMessage: 'Password must contain at least one letter and one number',
};

const SELECT = `SELECT u.id, u.name, u.email, u.phone, r.code AS role, r.name AS role_name, u.is_active,
                       u.last_login_at, u.created_at, u.updated_at
                  FROM users u JOIN roles r ON r.id = u.role_id`;

// Never select password_hash here – these rows go to the client.
const publicRow = (r) => r && { ...r, is_active: !!r.is_active };

export async function listUsers(q) {
  const where = [];
  const params = [];
  addSearch(where, params, q.search, ['u.name', 'u.email', 'u.phone']);
  if (q.role) { where.push('r.code = ?'); params.push(String(q.role).toUpperCase()); }
  if (q.status === 'active') where.push('u.is_active = 1');
  if (q.status === 'inactive') where.push('u.is_active = 0');
  const result = await pagedQuery({
    select: SELECT,
    countFrom: 'FROM users u JOIN roles r ON r.id = u.role_id',
    where, params,
    orderBy: parseSort(q, { name: 'u.name', email: 'u.email', created_at: 'u.created_at', last_login_at: 'u.last_login_at' }, 'u.name ASC'),
    paging: parsePaging(q),
  });
  return { ...result, items: result.items.map(publicRow) };
}

export async function getUser(id) {
  const [row] = await query(`${SELECT} WHERE u.id = ?`, [id]);
  if (!row) throw new ApiError(404, 'User not found');
  return publicRow(row);
}

export const listRoles = () => query('SELECT id, code, name, description FROM roles ORDER BY id');

async function roleIdFor(code) {
  const [role] = await query('SELECT id FROM roles WHERE code = ?', [code]);
  if (!role) throw new ApiError(400, `Unknown role ${code}`);
  return role.id;
}

async function assertEmailFree(email, exceptId = 0) {
  const [dup] = await query('SELECT id FROM users WHERE email = ? AND id <> ?', [email, exceptId]);
  if (dup) throw new ApiError(409, 'A user with this email already exists', { email: 'Email already in use' });
}

async function assertNotLastAdmin(userId) {
  const [{ n }] = await query(
    `SELECT COUNT(*) AS n FROM users u JOIN roles r ON r.id = u.role_id
      WHERE r.code = 'ADMIN' AND u.is_active = 1 AND u.id <> ?`,
    [userId],
  );
  if (n === 0) throw new ApiError(409, 'At least one active Admin must remain');
}

const roleValues = Object.values(ROLES);

export async function createUser(body, req) {
  const data = validate(body, {
    name: { type: 'string', required: true, max: 120, label: 'Full name' },
    email: { type: 'email', required: true, label: 'Email' },
    phone: { type: 'phone', label: 'Phone number' },
    role: { type: 'enum', required: true, values: roleValues, label: 'Role' },
    password: PASSWORD_RULE,
  });
  await assertEmailFree(data.email);
  const hash = await bcrypt.hash(data.password, 10);
  const result = await query(
    'INSERT INTO users (name, email, phone, password_hash, role_id) VALUES (?, ?, ?, ?, ?)',
    [data.name, data.email, data.phone, hash, await roleIdFor(data.role)],
  );
  const user = await getUser(result.insertId);
  await writeAudit({ actorId: req.user.id, actorName: req.user.name, action: 'USER_CREATED', entityType: 'user', entityId: user.id, newValue: JSON.stringify({ name: user.name, email: user.email, role: user.role }) });
  return user;
}

export async function updateUser(id, body, req) {
  const before = await getUser(id);
  const data = validate(body, {
    name: { type: 'string', required: true, max: 120, label: 'Full name' },
    email: { type: 'email', required: true, label: 'Email' },
    phone: { type: 'phone', label: 'Phone number' },
    role: { type: 'enum', required: true, values: roleValues, label: 'Role' },
  });
  if (id === req.user.id && data.role !== before.role) throw new ApiError(409, 'You cannot change your own role');
  if (before.role === ROLES.ADMIN && data.role !== ROLES.ADMIN && before.is_active) await assertNotLastAdmin(id);
  await assertEmailFree(data.email, id);
  await query('UPDATE users SET name = ?, email = ?, phone = ?, role_id = ? WHERE id = ?',
    [data.name, data.email, data.phone, await roleIdFor(data.role), id]);
  const after = await getUser(id);
  await writeAudit({
    actorId: req.user.id, actorName: req.user.name, action: 'USER_UPDATED', entityType: 'user', entityId: id,
    previousValue: JSON.stringify({ name: before.name, email: before.email, phone: before.phone, role: before.role }),
    newValue: JSON.stringify({ name: after.name, email: after.email, phone: after.phone, role: after.role }),
  });
  return after;
}

export async function setUserStatus(id, body, req) {
  const { is_active: isActive } = validate(body, { is_active: { type: 'bool', required: true, label: 'Status' } });
  const before = await getUser(id);
  if (!isActive && id === req.user.id) throw new ApiError(409, 'You cannot deactivate your own account');
  if (!isActive && before.role === ROLES.ADMIN) await assertNotLastAdmin(id);
  await query('UPDATE users SET is_active = ? WHERE id = ?', [isActive ? 1 : 0, id]);
  await writeAudit({
    actorId: req.user.id, actorName: req.user.name, action: isActive ? 'USER_ACTIVATED' : 'USER_DEACTIVATED',
    entityType: 'user', entityId: id, previousValue: String(before.is_active), newValue: String(isActive),
  });
  return getUser(id);
}

export async function resetPassword(id, body, req) {
  const { password } = validate(body, { password: PASSWORD_RULE });
  await getUser(id);
  await query('UPDATE users SET password_hash = ? WHERE id = ?', [await bcrypt.hash(password, 10), id]);
  // The password itself is never written to the audit log
  await writeAudit({ actorId: req.user.id, actorName: req.user.name, action: 'USER_PASSWORD_RESET', entityType: 'user', entityId: id });
}
