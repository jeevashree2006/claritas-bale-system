import { Router } from 'express';
import { ROLES } from '../../config/roles.js';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { ok, asyncHandler } from '../../utils/http.js';
import * as svc from './conversion-monitor.service.js';

// Inventory › Conversion Monitor (/api/conversion-checks) – BR-10, FR-4/5/6
const router = Router();
const read = [authenticate, authorize(ROLES.ADMIN, ROLES.MD)];
const write = [authenticate, authorize(ROLES.ADMIN)];

router.get('/', ...read, asyncHandler(async (req, res) => ok(res, await svc.listChecks(req.query))));
router.post('/run', ...write, asyncHandler(async (req, res) => {
  const r = await svc.runConversionCheck({ date: req.body?.date || null, actor: req.user });
  ok(res, r, r.summary);
}));
router.post('/escalate', ...write, asyncHandler(async (req, res) => {
  const r = await svc.runEscalations({ actor: req.user });
  ok(res, r, r.note || `${r.escalated.length} escalated to the plant manager`);
}));

export default router;
