import { Router } from 'express';
import { query } from '../../config/db.js';
import { ROLES } from '../../config/roles.js';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { ok, asyncHandler } from '../../utils/http.js';
import runsRouter from './agent-runs.routes.js';

// System › Agent Monitoring – the six automation agents. MD has read-only review access.
const router = Router();

router.get(
  '/',
  authenticate,
  authorize(ROLES.ADMIN, ROLES.MD),
  asyncHandler(async (req, res) => {
    const rows = await query(
      `SELECT a.id, a.code, a.name, a.description, a.is_enabled,
              (SELECT MAX(started_at) FROM agent_runs r WHERE r.agent_id = a.id) AS last_run_at
         FROM agents a ORDER BY a.id`,
    );
    ok(res, rows);
  }),
);

router.use('/runs', runsRouter);

export default router;
