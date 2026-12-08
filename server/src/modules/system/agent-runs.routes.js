import { Router } from 'express';
import { ROLES } from '../../config/roles.js';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { asyncHandler } from '../../utils/http.js';
import * as controller from './agents.controller.js';

// System › Agents › Run history (mounted at /api/agents/runs).
// Read: ADMIN + MD. Review: MD (and ADMIN) – the one write the MD is allowed.
const router = Router();

router.get('/', authenticate, authorize(ROLES.ADMIN, ROLES.MD), asyncHandler(controller.listRuns));
router.get('/:id', authenticate, authorize(ROLES.ADMIN, ROLES.MD), asyncHandler(controller.getRun));
router.post('/:id/review', authenticate, authorize(ROLES.ADMIN, ROLES.MD), asyncHandler(controller.reviewRun));

export default router;
