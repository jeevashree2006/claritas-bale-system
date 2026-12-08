import { Router } from 'express';
import { query } from '../../config/db.js';
import { ROLES } from '../../config/roles.js';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { ok, asyncHandler } from '../../utils/http.js';

// Settings › Users – admin only. Never return password_hash.
const router = Router();

router.get(
  '/',
  authenticate,
  authorize(ROLES.ADMIN),
  asyncHandler(async (req, res) => {
    const rows = await query(
      `SELECT u.id, u.name, u.email, r.code AS role, r.name AS role_name, u.is_active, u.last_login_at, u.created_at
         FROM users u JOIN roles r ON r.id = u.role_id ORDER BY u.name`,
    );
    ok(res, rows);
  }),
);

// TODO (Settings module): POST / (create), PATCH /:id (role, status) with audit logging

export default router;
