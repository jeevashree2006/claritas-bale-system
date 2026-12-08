import { Router } from 'express';
import { ROLES } from '../../config/roles.js';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { asyncHandler } from '../../utils/http.js';
import * as controller from './agents.controller.js';
import runsRouter from './agent-runs.routes.js';
import alertsRouter from './alerts.routes.js';

// System › Agent Monitoring – the six automation agents. MD reads everything and may review runs.
const router = Router();

router.use('/runs', runsRouter);
router.use('/alerts', alertsRouter);

router.get('/', authenticate, authorize(ROLES.ADMIN, ROLES.MD), asyncHandler(controller.listAgents));
router.patch('/:id', authenticate, authorize(ROLES.ADMIN), asyncHandler(controller.updateAgent));

export default router;
