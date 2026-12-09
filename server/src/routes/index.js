import { Router } from 'express';
import { pingDatabase } from '../config/db.js';
import { ok } from '../utils/http.js';

import authRoutes from '../modules/auth/auth.routes.js';
import dashboardRoutes from '../modules/home/dashboard.routes.js';
import vendorRoutes from '../modules/purchases/vendors.routes.js';
import billRoutes from '../modules/purchases/bills.routes.js';
import assemblyRoutes from '../modules/inventory/assemblies.routes.js';
import warehouseRoutes from '../modules/inventory/warehouses.routes.js';
import machineRoutes from '../modules/inventory/machines.routes.js';
import lookupRoutes from '../modules/inventory/lookups.routes.js';
import downtimeRoutes from '../modules/inventory/downtimes.routes.js';
import fifoRoutes from '../modules/bale-payments/fifo.routes.js';
import approvalRoutes from '../modules/bale-payments/approvals.routes.js';
import paymentRoutes from '../modules/bale-payments/payments.routes.js';
import uploadedReportRoutes from '../modules/documents/uploaded-reports.routes.js';
import userRoutes from '../modules/settings/users.routes.js';
import businessRuleRoutes from '../modules/settings/business-rules.routes.js';
import agentRoutes from '../modules/system/agents.routes.js';
import auditRoutes from '../modules/audit/audit.routes.js';
import conversionCheckRoutes from '../modules/inventory/conversion-monitor.routes.js';
import nettingRoutes from '../modules/bale-payments/netting.routes.js';
import { statementRouter, messagesRouter } from '../modules/purchases/vendor-comm.routes.js';
import analyticsRoutes from '../modules/analytics/analytics.routes.js';

const api = Router();

/* Health – no auth; used by both developers to confirm API + shared DB are up */
api.get('/health', async (req, res) => {
  let database = 'down';
  try { database = (await pingDatabase()) ? 'up' : 'down'; } catch { database = 'down'; }
  ok(res, { api: 'up', database, time: new Date().toISOString() }, database === 'up' ? 'All systems up' : 'API up, database not reachable');
});

/* Module routes – one line per module, mirrors the sidebar */
api.use('/auth', authRoutes);
api.use('/dashboard', dashboardRoutes);           // Home
api.use('/vendors', vendorRoutes);                // Purchases
api.use('/bills', billRoutes);
api.use('/assemblies', assemblyRoutes);           // Inventory
api.use('/conversions', assemblyRoutes);          //   alias of /assemblies
api.use('/warehouses', warehouseRoutes);
api.use('/machines', machineRoutes);
api.use('/lookups', lookupRoutes);                //   dropdown data + grades
api.use('/downtimes', downtimeRoutes);
api.use('/fifo-runs', fifoRoutes);                // Bale Payments
api.use('/approvals', approvalRoutes);
api.use('/payments', paymentRoutes);
api.use('/uploaded-reports', uploadedReportRoutes); // Documents
api.use('/reports', uploadedReportRoutes);          //   alias of /uploaded-reports
api.use('/users', userRoutes);                    // Settings
api.use('/business-rules', businessRuleRoutes);
api.use('/agents', agentRoutes);                  // System
api.use('/audit-logs', auditRoutes);
api.use('/conversion-checks', conversionCheckRoutes); // Inventory › Conversion Monitor
api.use('/netting', nettingRoutes);                 // Bale Payments › Netting + Payment Prep
api.use('/vendor-statements', statementRouter);     // Purchases › Vendor Statement
api.use('/vendor-messages', messagesRouter);        // Purchases › Vendor Messages
api.use('/analytics', analyticsRoutes);             // Reports

export default api;
