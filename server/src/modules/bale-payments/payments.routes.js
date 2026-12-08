import { Router } from 'express';
import { ROLES } from '../../config/roles.js';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { asyncHandler } from '../../utils/http.js';
import * as controller from './payments.controller.js';

// Bale Payments › Payment List  (/api/payments)
// Admin only (reads and writes) – matches client/src/config/modules.js.
const router = Router();
const read = [authenticate, authorize(ROLES.ADMIN)];
const write = [authenticate, authorize(ROLES.ADMIN)];

router.get('/', ...read, asyncHandler(controller.list));
router.get('/export', ...read, asyncHandler(controller.exportCsv));
router.get('/filters', ...read, asyncHandler(controller.filters));
router.post('/release-batch', ...write, asyncHandler(controller.releaseBatch));
router.get('/:id', ...read, asyncHandler(controller.detail));
router.post('/:id/release', ...write, asyncHandler(controller.release));
router.post('/:id/mark-paid', ...write, asyncHandler(controller.markPaid));

export default router;
