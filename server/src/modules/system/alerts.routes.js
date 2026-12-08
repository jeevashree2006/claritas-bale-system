import { Router } from 'express';
import { ROLES } from '../../config/roles.js';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { asyncHandler } from '../../utils/http.js';
import * as controller from './agents.controller.js';

// System › Agents › Alerts (mounted at /api/agents/alerts). Read: ADMIN + MD. Writes: ADMIN.
const router = Router();

router.get('/', authenticate, authorize(ROLES.ADMIN, ROLES.MD), asyncHandler(controller.listAlerts));
router.get('/filters', authenticate, authorize(ROLES.ADMIN, ROLES.MD), asyncHandler(controller.alertFilters));
router.post('/generate', authenticate, authorize(ROLES.ADMIN), asyncHandler(controller.generateAlerts));
router.post('/:id/acknowledge', authenticate, authorize(ROLES.ADMIN), asyncHandler(controller.acknowledgeAlert));

export default router;
