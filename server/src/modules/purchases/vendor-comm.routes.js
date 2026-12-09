import { Router } from 'express';
import { ROLES } from '../../config/roles.js';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { ok, asyncHandler } from '../../utils/http.js';
import { getStatement } from './vendor-statement.service.js';
import * as msg from './vendor-messages.service.js';

// Purchases › Vendor Statement (/api/vendor-statements) and Vendor Messages (/api/vendor-messages) – FR-22
export const statementRouter = Router();
statementRouter.get('/:vendorId', authenticate, authorize(ROLES.ADMIN, ROLES.MD),
  asyncHandler(async (req, res) => ok(res, await getStatement(req.params.vendorId, req.query))));

export const messagesRouter = Router();
const read = [authenticate, authorize(ROLES.ADMIN, ROLES.MD)];
const write = [authenticate, authorize(ROLES.ADMIN)];
messagesRouter.get('/', ...read, asyncHandler(async (req, res) => ok(res, await msg.listMessages(req.query))));
messagesRouter.post('/draft', ...write, asyncHandler(async (req, res) => {
  const r = await msg.runVendorCommAgent(req.user);
  ok(res, r, r.summary);
}));
messagesRouter.post('/status/:vendorId', ...write, asyncHandler(async (req, res) => ok(res, await msg.draftStatusAnswer(req.params.vendorId, req.user), 'Status answer drafted')));
messagesRouter.get('/:id', ...read, asyncHandler(async (req, res) => ok(res, await msg.getMessage(req.params.id))));
messagesRouter.patch('/:id', ...write, asyncHandler(async (req, res) => ok(res, await msg.updateMessage(req.params.id, req.body, req.user), 'Message updated')));
