import { Router } from 'express';
import { ROLES } from '../../config/roles.js';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { ok, asyncHandler } from '../../utils/http.js';
import * as svc from './analytics.service.js';

// Reports (/api/analytics) – FR-21, FR-23
const router = Router();
const read = [authenticate, authorize(ROLES.ADMIN, ROLES.MD)];

router.get('/status-board', ...read, asyncHandler(async (req, res) => ok(res, await svc.statusBoard())));
router.get('/pending-bales', ...read, asyncHandler(async (req, res) => ok(res, await svc.pendingBales())));
router.get('/weekly', ...read, asyncHandler(async (req, res) => ok(res, await svc.weeklySummary(req.query))));
router.get('/vendor-yield', ...read, asyncHandler(async (req, res) => ok(res, await svc.vendorYield(req.query))));
router.get('/generated', ...read, asyncHandler(async (req, res) => ok(res, await svc.listGenerated(req.query))));
router.get('/generated/:id', ...read, asyncHandler(async (req, res) => ok(res, await svc.getGenerated(req.params.id))));
router.post('/generate', ...read, asyncHandler(async (req, res) => {
  const r = await svc.runReportingAgent();
  ok(res, r, r.summary);
}));

export default router;
