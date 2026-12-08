import { Router } from 'express';
import { ROLES } from '../../config/roles.js';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { asyncHandler } from '../../utils/http.js';
import * as controller from './audit.controller.js';

// System › Audit Logs – read-only for both roles. The log is append-only:
// there are deliberately no POST/PUT/PATCH/DELETE routes here.
const router = Router();
const read = [authenticate, authorize(ROLES.ADMIN, ROLES.MD)];

router.get('/', ...read, asyncHandler(controller.list));
router.get('/filters', ...read, asyncHandler(controller.filters));
router.get('/export', ...read, asyncHandler(controller.exportRows));
router.get('/:id', ...read, asyncHandler(controller.getOne));

export default router;
