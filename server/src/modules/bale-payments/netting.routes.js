import { Router } from 'express';
import { ROLES } from '../../config/roles.js';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { ok, asyncHandler } from '../../utils/http.js';
import * as svc from './payment-prep.service.js';

// Bale Payments › Netting and Payment Prep (/api/netting) – BR-6, BR-8, BR-9
const router = Router();
const read = [authenticate, authorize(ROLES.ADMIN, ROLES.MD)];
const write = [authenticate, authorize(ROLES.ADMIN, ROLES.MD)];

router.get('/', ...read, asyncHandler(async (req, res) => ok(res, await svc.listNettings(req.query))));
router.post('/prepare', ...write, asyncHandler(async (req, res) => {
  const r = await svc.runPaymentPrep(req.user);
  ok(res, r, r.summary);
}));
router.post('/:id/decision', ...write, asyncHandler(async (req, res) => {
  const r = await svc.decideNetting(req.params.id, req.body, req.user);
  ok(res, r, `${r.netting_no} ${r.status === 'ACTIVE' ? 'accepted – it will be deducted from the vendor\'s next payments' : 'dismissed'}`);
}));

export default router;
