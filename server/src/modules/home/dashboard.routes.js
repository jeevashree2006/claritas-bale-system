import { Router } from 'express';
import { query } from '../../config/db.js';
import { ROLES } from '../../config/roles.js';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { ok, asyncHandler } from '../../utils/http.js';
import moneyOutRoutes from './money-out-summary.routes.js';

// Home › Dashboard – headline counts. Each module will add its own KPIs here.
const router = Router();

router.get(
  '/summary',
  authenticate,
  authorize(ROLES.ADMIN, ROLES.MD),
  asyncHandler(async (req, res) => {
    const [row] = await query(`
      SELECT
        (SELECT COUNT(*) FROM vendors WHERE status = 'ACTIVE')                 AS vendors,
        (SELECT COUNT(*) FROM purchase_bills)                                  AS purchaseBills,
        (SELECT COUNT(*) FROM payment_exceptions WHERE status IN ('OPEN','ON_HOLD')) AS pendingExceptions,
        (SELECT COUNT(*) FROM machine_downtimes WHERE status = 'ACTIVE')       AS activeDowntime,
        (SELECT COUNT(*) FROM agent_runs)                                      AS agentRuns,
        (SELECT COUNT(*) FROM alerts WHERE acknowledged_at IS NULL)            AS openAlerts`);
    ok(res, row);
  }),
);

router.use('/money-out', moneyOutRoutes);

export default router;
