import { Router } from 'express';
import { ROLES } from '../../config/roles.js';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { asyncHandler } from '../../utils/http.js';
import * as controller from './agents.controller.js';
import runsRouter from './agent-runs.routes.js';
import alertsRouter from './alerts.routes.js';
import { ok } from '../../utils/http.js';
import { listJobRuns, runDailyCycle } from './daily-cycle.service.js';
import { runAnomalyAgent } from './anomaly.service.js';
import { runReportIntake } from '../documents/report-intake.service.js';

// System › Agent Monitoring – the six automation agents. MD reads everything and may review runs.
const router = Router();

router.use('/runs', runsRouter);
router.use('/alerts', alertsRouter);

// Daily cycle and the new agents (run on demand; the scheduler runs the cycle at DAILY_RUN_HOUR)
router.post('/daily-cycle', authenticate, authorize(ROLES.ADMIN), asyncHandler(async (req, res) => {
  const r = await runDailyCycle(req.user);
  ok(res, r, `Daily cycle: ${r.summary}`);
}));
router.get('/jobs', authenticate, authorize(ROLES.ADMIN, ROLES.MD), asyncHandler(async (req, res) => ok(res, await listJobRuns())));
router.post('/anomaly/run', authenticate, authorize(ROLES.ADMIN), asyncHandler(async (req, res) => {
  const r = await runAnomalyAgent(req.user);
  ok(res, r, r.summary);
}));
router.post('/intake/run', authenticate, authorize(ROLES.ADMIN), asyncHandler(async (req, res) => {
  const r = await runReportIntake();
  ok(res, r, r.summary);
}));

router.get('/', authenticate, authorize(ROLES.ADMIN, ROLES.MD), asyncHandler(controller.listAgents));
router.patch('/:id', authenticate, authorize(ROLES.ADMIN), asyncHandler(controller.updateAgent));

export default router;
