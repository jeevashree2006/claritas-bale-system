import { Router } from 'express';
import { query } from '../config/db.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { ok, asyncHandler } from './http.js';

/**
 * Foundation helper: a read-only list endpoint for a module's main table.
 * It proves the module is wired to the shared database. Each module replaces
 * or extends this with its real business logic as it is developed.
 *
 * @param {object} opts
 * @param {string} opts.table   – table name (fixed string, never user input)
 * @param {string[]} opts.roles – roles allowed to read
 * @param {string} [opts.orderBy] – fixed ORDER BY clause
 */
export function createListRouter({ table, roles, orderBy = 'id DESC' }) {
  const router = Router();
  router.get(
    '/',
    authenticate,
    authorize(...roles),
    asyncHandler(async (req, res) => {
      const limit = Math.min(Number(req.query.limit) || 50, 200);
      const rows = await query(`SELECT * FROM \`${table}\` ORDER BY ${orderBy} LIMIT ${limit}`);
      ok(res, rows);
    }),
  );
  return router;
}
