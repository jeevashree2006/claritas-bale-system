import { Router } from 'express';
import { ROLES } from '../../config/roles.js';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { asyncHandler } from '../../utils/http.js';
import * as approvals from './approvals.controller.js';
import * as exceptions from './exceptions.controller.js';

/**
 * Bale Payments › Approvals (+ Exceptions)   mounted at /api/approvals
 * Admin only (reads and decisions) – matches client/src/config/modules.js.
 */
const router = Router();
const read = [authenticate, authorize(ROLES.ADMIN)];
const write = [authenticate, authorize(ROLES.ADMIN)];

// Exceptions – registered before /:paymentId so the paths do not collide
const exc = Router();
exc.post('/detect', ...write, asyncHandler(exceptions.detect));
exc.get('/', ...read, asyncHandler(exceptions.list));
exc.get('/:id', ...read, asyncHandler(exceptions.detail));
exc.post('/:id/decision', ...write, asyncHandler(exceptions.decide));
router.use('/exceptions', exc);

// Payment approvals
router.get('/meta', ...read, asyncHandler(approvals.meta));
router.get('/history', ...read, asyncHandler(approvals.history));
router.get('/', ...read, asyncHandler(approvals.list));
router.get('/:paymentId', ...read, asyncHandler(approvals.detail));
router.post('/:paymentId/decision', ...write, asyncHandler(approvals.decide));

export default router;
