import { Router } from 'express';
import { ROLES } from '../../config/roles.js';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { asyncHandler } from '../../utils/http.js';
import * as controller from './fifo.controller.js';

// Bale Payments › FIFO Allocation – mounted at /api/fifo-runs
const router = Router();
router.use(authenticate);

router.get('/', authorize(ROLES.ADMIN), asyncHandler(controller.list));
router.get('/preview', authorize(ROLES.ADMIN), asyncHandler(controller.preview));
router.get('/allocations', authorize(ROLES.ADMIN), asyncHandler(controller.allocations));
router.get('/:id', authorize(ROLES.ADMIN), asyncHandler(controller.detail));
router.post('/', authorize(ROLES.ADMIN), asyncHandler(controller.run));

export default router;
